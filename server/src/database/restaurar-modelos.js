import 'dotenv/config';
import { pool, consultar, executar } from '../config/banco.js';
import { MODELOS } from './modelos-mensagem.js';

/**
 * RF060 - devolve os modelos de mensagem ao texto padrão.
 *
 * A migração só insere o que falta, de propósito: rodá-la não pode apagar
 * uma frase que a Administração ajustou. Mas isso deixa um caso sem saída —
 * o texto foi editado e ficou pior, ou o padrão melhorou e o banco continua
 * com a versão antiga. Este comando resolve esse caso, e só ele.
 *
 * Mostra o que vai mudar antes de mudar, e exige confirmação explícita por
 * argumento: sobrescrever texto que alguém escreveu não é coisa para
 * acontecer por engano ao apertar seta para cima no terminal.
 *
 * Uso:
 *   node src/database/restaurar-modelos.js              (mostra as diferenças)
 *   node src/database/restaurar-modelos.js --aplicar    (grava)
 */

const APLICAR = process.argv.includes('--aplicar');

const resumir = (texto) => String(texto ?? '')
  .replace(/\n+/g, ' ')
  .slice(0, 88);

try {
  const atuais = await consultar('SELECT chave, assunto, corpo FROM templates_notificacao');
  const porChave = new Map(atuais.map((m) => [m.chave, m]));

  const novos = [];
  const diferentes = [];
  const iguais = [];

  for (const modelo of MODELOS) {
    const atual = porChave.get(modelo.chave);
    if (!atual) novos.push(modelo);
    else if (atual.assunto !== modelo.assunto || atual.corpo !== modelo.corpo) {
      diferentes.push({ modelo, atual });
    } else iguais.push(modelo);
  }

  console.log('\n  Modelos de mensagem');
  console.log('  ' + '-'.repeat(72));

  for (const m of iguais) console.log(`    [igual]     ${m.chave}`);
  for (const m of novos) console.log(`    [faltando]  ${m.chave} — ${m.descricao}`);

  for (const { modelo, atual } of diferentes) {
    console.log(`\n    [diferente] ${modelo.chave}`);
    if (atual.assunto !== modelo.assunto) {
      console.log(`       assunto no banco : ${resumir(atual.assunto)}`);
      console.log(`       assunto padrão   : ${resumir(modelo.assunto)}`);
    }
    if (atual.corpo !== modelo.corpo) {
      console.log(`       texto no banco   : ${resumir(atual.corpo)}...`);
      console.log(`       texto padrão     : ${resumir(modelo.corpo)}...`);
    }
  }

  const aMudar = novos.length + diferentes.length;
  console.log('\n  ' + '-'.repeat(72));

  if (!aMudar) {
    console.log('  Todos os modelos já estão no texto padrão. Nada a fazer.\n');
  } else if (!APLICAR) {
    console.log(`  ${novos.length} modelo(s) a cadastrar e ${diferentes.length} a substituir.`);
    console.log('\n  Nada foi alterado. Para gravar:');
    console.log('    npm run restaurar-modelos -- --aplicar\n');
  } else {
    for (const m of novos) {
      await executar(
        `INSERT INTO templates_notificacao (chave, descricao, assunto, corpo, variaveis)
         VALUES (?,?,?,?,?)`, [m.chave, m.descricao, m.assunto, m.corpo, m.variaveis]);
    }
    for (const { modelo } of diferentes) {
      await executar(
        `UPDATE templates_notificacao
            SET descricao = ?, assunto = ?, corpo = ?, variaveis = ?
          WHERE chave = ?`,
        [modelo.descricao, modelo.assunto, modelo.corpo, modelo.variaveis, modelo.chave]);
    }
    console.log(`  ${novos.length} cadastrado(s) e ${diferentes.length} atualizado(s).`);
    console.log('  Confira em Administração → Notificações → Modelos de mensagem.\n');
  }
} catch (erro) {
  console.error(`\n  Falha ao restaurar os modelos: ${erro.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
