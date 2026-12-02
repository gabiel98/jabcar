import 'dotenv/config';
import crypto from 'node:crypto';
import { pool, consultar, executar } from '../config/banco.js';

/**
 * RF061 - troca a chave de criptografia preservando os dados.
 *
 * Mudar CRYPTO_KEY sem mais nada torna ilegível tudo o que já foi gravado:
 * o que está no banco foi cifrado com a chave anterior e só abre com ela.
 * Este script faz a passagem — lê com a chave antiga, grava com a nova — e
 * é o que permite sair da chave de desenvolvimento sem recriar a base.
 *
 * Também é o procedimento para o caso em que uma chave precisa ser trocada
 * por ter vazado, que é a razão de rotação de chave existir fora de um TCC.
 *
 * A troca acontece dentro de uma transação: ou todos os registros passam a
 * usar a chave nova, ou nenhum muda. Uma interrupção no meio deixaria parte
 * dos dados em cada chave, e aí nenhuma das duas abriria a tabela inteira.
 *
 * Uso:
 *   node src/database/rotacionar-chave.js <chave-antiga> <chave-nova>
 *
 * Depois de rodar, atualize CRYPTO_KEY no server/.env com a chave nova.
 */

const PREFIXO = 'enc:v1:';
const ALGORITMO = 'aes-256-gcm';

/* Mesma derivação do utils/cripto.js: o sal fixo mantém a chave reproduzível. */
const derivar = (texto) => crypto.scryptSync(texto, 'jabcar-dados-sensiveis', 32);

function decifrarCom(valor, chave) {
  if (typeof valor !== 'string' || !valor.startsWith(PREFIXO)) return valor ?? null;
  const [iv, tag, dados] = valor.slice(PREFIXO.length).split(':')
    .map((p) => Buffer.from(p, 'base64'));
  const decifra = crypto.createDecipheriv(ALGORITMO, chave, iv);
  decifra.setAuthTag(tag);
  return Buffer.concat([decifra.update(dados), decifra.final()]).toString('utf8');
}

function cifrarCom(texto, chave) {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv(ALGORITMO, chave, iv);
  const dados = Buffer.concat([cifra.update(String(texto), 'utf8'), cifra.final()]);
  return PREFIXO + [iv, cifra.getAuthTag(), dados].map((b) => b.toString('base64')).join(':');
}

const COLUNAS = [
  { tabela: 'motoristas', coluna: 'cnh' },
  { tabela: 'passageiros', coluna: 'cpf' },
  { tabela: 'passageiros_frequentes', coluna: 'cpf' }
];

async function rotacionar(textoAntigo, textoNovo) {
  const antiga = derivar(textoAntigo);
  const nova = derivar(textoNovo);

  /*
   * Antes de gravar qualquer coisa, confere que a chave antiga abre tudo.
   *
   * Se a chave informada estiver errada, metade dos registros seria
   * regravada a partir de lixo antes do erro aparecer. A leitura completa
   * primeiro custa uma passagem a mais e evita destruir os dados.
   */
  const pendentes = [];
  for (const { tabela, coluna } of COLUNAS) {
    const linhas = await consultar(
      `SELECT id, \`${coluna}\` AS valor FROM \`${tabela}\`
        WHERE \`${coluna}\` IS NOT NULL AND \`${coluna}\` <> ''`);

    for (const linha of linhas) {
      if (!String(linha.valor).startsWith(PREFIXO)) continue;
      let aberto;
      try {
        aberto = decifrarCom(linha.valor, antiga);
      } catch {
        throw new Error(
          `o registro ${tabela}#${linha.id} não abre com a chave antiga informada. `
          + 'Nenhuma alteração foi feita.');
      }
      pendentes.push({ tabela, coluna, id: linha.id, aberto });
    }
  }

  if (!pendentes.length) {
    console.log('\n  Nenhum dado cifrado encontrado. Nada a fazer.\n');
    return;
  }

  console.log(`\n  ${pendentes.length} registro(s) lido(s) com a chave antiga.`);

  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    for (const p of pendentes) {
      await conexao.query(
        `UPDATE \`${p.tabela}\` SET \`${p.coluna}\` = ? WHERE id = ?`,
        [cifrarCom(p.aberto, nova), p.id]);
    }
    await conexao.commit();
    console.log(`  ${pendentes.length} registro(s) regravado(s) com a chave nova.`);
  } catch (erro) {
    await conexao.rollback();
    throw new Error(`a regravação falhou e foi desfeita: ${erro.message}`);
  } finally {
    conexao.release();
  }

  /*
   * A impressão digital do CPF é um HMAC da própria chave, então muda junto.
   * Sem refazê-la, a confirmação de presença pelo CPF pararia de encontrar
   * o passageiro — a busca procuraria por uma digital calculada com a chave
   * antiga em uma coluna que ainda guarda a antiga.
   */
  let digitais = 0;
  for (const p of pendentes.filter((x) => x.tabela === 'passageiros')) {
    const limpo = String(p.aberto).replace(/\D/g, '');
    if (!limpo) continue;
    await executar('UPDATE passageiros SET cpf_hash = ? WHERE id = ?',
      [crypto.createHmac('sha256', nova).update(limpo).digest('hex'), p.id]);
    digitais += 1;
  }
  if (digitais) console.log(`  ${digitais} impressão(ões) digital(is) de CPF recalculada(s).`);

  console.log('\n  Pronto. Agora atualize o server/.env:');
  console.log('    CRYPTO_KEY=<a chave nova>');
  console.log('  e reinicie a API. Confira com: npm run verificar-cripto\n');
}

const [antiga, nova] = process.argv.slice(2);

if (!antiga || !nova) {
  console.log('\n  Troca a chave de criptografia preservando os dados já gravados.');
  console.log('\n  Uso: node src/database/rotacionar-chave.js <chave-antiga> <chave-nova>');
  console.log('\n  A chave de desenvolvimento, usada quando CRYPTO_KEY não está definida,');
  console.log('  é "jabcar-dev-cripto". Para sair dela:');
  console.log('    node src/database/rotacionar-chave.js jabcar-dev-cripto "sua-chave-nova"\n');
  process.exitCode = 1;
} else if (antiga === nova) {
  console.error('\n  As duas chaves são iguais: não há o que rotacionar.\n');
  process.exitCode = 1;
} else if (nova.length < 16) {
  console.error('\n  A chave nova precisa ter ao menos 16 caracteres.\n');
  process.exitCode = 1;
} else {
  try {
    await rotacionar(antiga, nova);
  } catch (erro) {
    console.error(`\n  ${erro.message}\n`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
