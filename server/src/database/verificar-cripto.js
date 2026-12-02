import 'dotenv/config';
import { pool, consultar } from '../config/banco.js';
import { decifrar, estaCifrado } from '../utils/cripto.js';

/**
 * RF061 - mostra como os dados sensíveis estão guardados no banco.
 *
 * A tela exibe CPF e CNH legíveis, porque a aplicação decifra ao ler. Isso
 * não prova nada sobre o que está gravado: a prova é ler a coluna crua, sem
 * passar pela camada que decifra, que é o que este script faz. É também o
 * que alguém veria em um dump ou em um backup.
 *
 * O resumo ao final aponta registros ainda em claro, que podem existir se a
 * migração não foi executada depois de uma carga manual de dados.
 *
 * Uso: npm run verificar-cripto
 */

const ALVOS = [
  { tabela: 'motoristas', coluna: 'cnh', rotulo: 'CNH dos motoristas' },
  { tabela: 'passageiros', coluna: 'cpf', rotulo: 'CPF dos passageiros' },
  { tabela: 'passageiros_frequentes', coluna: 'cpf', rotulo: 'CPF da lista de frequentes' }
];

const encurtar = (texto, tamanho = 52) =>
  (String(texto).length > tamanho ? `${String(texto).slice(0, tamanho)}...` : String(texto));

/* Mostra só os quatro últimos dígitos: o relatório não precisa do documento. */
const mascarar = (valor) => {
  if (!valor) return '(vazio)';
  const texto = String(valor);
  return texto.length <= 4 ? texto : `${'•'.repeat(texto.length - 4)}${texto.slice(-4)}`;
};

async function principal() {
  let emClaro = 0;
  let protegidos = 0;
  /* Cifrado que não abre com a chave atual: dado íntegro, chave errada. */
  let ilegiveis = 0;

  for (const { tabela, coluna, rotulo } of ALVOS) {
    const linhas = await consultar(
      `SELECT id, \`${coluna}\` AS valor FROM \`${tabela}\`
        WHERE \`${coluna}\` IS NOT NULL AND \`${coluna}\` <> '' ORDER BY id`);

    console.log(`\n  ${rotulo}  —  ${tabela}.${coluna}  (${linhas.length} registro(s))`);
    if (!linhas.length) {
      console.log('    nenhum registro.');
      continue;
    }

    for (const linha of linhas) {
      const cifrado = estaCifrado(linha.valor);
      if (cifrado) protegidos += 1; else emClaro += 1;

      const aberto = decifrar(linha.valor);
      if (cifrado && aberto === null) ilegiveis += 1;

      console.log(`    #${String(linha.id).padEnd(3)} ${cifrado ? '[cifrado]  ' : '[EM CLARO] '}`
        + `${encurtar(linha.valor).padEnd(56)} -> `
        + (cifrado && aberto === null ? 'não abre com a chave atual' : mascarar(aberto)));
    }
  }

  console.log(`\n  Resumo: ${protegidos} cifrado(s), ${emClaro} em claro.`);

  /*
   * Cifrado mas ilegível é o sintoma de chave trocada.
   *
   * Sem este aviso, a saída mostra "(vazio)" em toda linha e parece defeito
   * da criptografia, quando o dado está íntegro e apenas não abre com a
   * chave configurada. A diferença importa: no primeiro caso não há o que
   * recuperar, no segundo basta acertar a chave.
   */
  if (protegidos && ilegiveis === protegidos) {
    console.log('\n  ATENÇÃO: todos os registros estão cifrados, mas nenhum abre com a');
    console.log('  CRYPTO_KEY configurada em server/.env.');
    console.log('\n  Os dados não foram perdidos: a chave é que não corresponde. Isso');
    console.log('  acontece quando a chave do .env difere da usada para gravar — por');
    console.log('  exemplo, depois de uma rotação em que o .env não foi atualizado com');
    console.log('  a mesma chave informada no comando.');
    console.log('\n  Para resolver, use a chave com que os dados foram gravados:');
    console.log('    npm run rotacionar-chave -- "<chave-que-gravou>" "<chave-do-env>"');
    console.log('\n  Se a chave anterior tiver se perdido, os documentos não podem ser');
    console.log('  recuperados e a base precisa ser recriada com: npm run seed\n');
    process.exitCode = 1;
  } else if (ilegiveis) {
    console.log(`\n  ${ilegiveis} registro(s) cifrado(s) não abriram com a chave configurada.`);
    console.log('  Pode indicar dados gravados com outra chave ou conteúdo corrompido.\n');
    process.exitCode = 1;
  } else if (emClaro) {
    console.log('  Rode "npm run migrar" para cifrar os que faltam.\n');
    process.exitCode = 1;
  } else {
    console.log('  O que a coluna guarda não permite ler o documento sem a chave.\n');
  }
}

try {
  await principal();
} catch (erro) {
  console.error(`\n  Falha ao verificar: ${erro.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
