import 'dotenv/config';
import crypto from 'node:crypto';
import { pool, consultarUm } from '../config/banco.js';

/**
 * RF061 - descobre com qual chave os dados foram gravados.
 *
 * Serve a uma situação específica: os dados estão cifrados e íntegros, mas
 * a chave configurada não os abre, e não se sabe qual chave foi usada. Sem
 * isso, a única saída seria recriar a base.
 *
 * O teste é barato porque a decifragem autenticada do AES-GCM só tem dois
 * resultados: ou devolve o texto original, ou falha. Não existe "quase
 * certo", então basta tentar cada candidata em um registro.
 *
 * Isto não quebra a criptografia. Só confere uma lista curta de palavras
 * que a própria pessoa informa, e é útil exatamente porque quem configurou
 * o sistema lembra mais ou menos o que digitou. Uma chave de verdade, longa
 * e aleatória, não seria encontrada aqui — o que é o comportamento desejado.
 *
 * Uso:
 *   node src/database/descobrir-chave.js
 *   node src/database/descobrir-chave.js "uma-candidata" "outra-candidata"
 */

const PREFIXO = 'enc:v1:';
const ALGORITMO = 'aes-256-gcm';

/*
 * Candidatas: a chave configurada agora e os valores de exemplo que a
 * documentação publica.
 *
 * Esta lista já conteve as chaves usadas durante o desenvolvimento, para
 * poupar digitação. Era um erro: um arquivo de código versionado passa a
 * carregar a chave que protege os documentos em repouso, e quem obtivesse o
 * backup do banco obteria junto o que o abre. As chaves de verdade saíram
 * daqui e são informadas por argumento, que não fica gravado em lugar nenhum.
 */
const PADRAO = [
  'troque-esta-chave-antes-do-primeiro-uso',
  process.env.CRYPTO_KEY
].filter(Boolean);

function abreCom(valor, texto) {
  try {
    const chave = crypto.scryptSync(texto, 'jabcar-dados-sensiveis', 32);
    const [iv, tag, dados] = valor.slice(PREFIXO.length).split(':')
      .map((p) => Buffer.from(p, 'base64'));
    const decifra = crypto.createDecipheriv(ALGORITMO, chave, iv);
    decifra.setAuthTag(tag);
    return Buffer.concat([decifra.update(dados), decifra.final()]).toString('utf8');
  } catch {
    return null;
  }
}

try {
  const amostra = await consultarUm(
    "SELECT id, cnh AS valor FROM motoristas WHERE cnh LIKE 'enc:v1:%' ORDER BY id LIMIT 1");

  if (!amostra) {
    console.log('\n  Nenhum dado cifrado encontrado para testar.\n');
  } else {
    const candidatas = [...new Set([...process.argv.slice(2), ...PADRAO])];
    console.log(`\n  Testando ${candidatas.length} candidata(s) no registro motoristas#${amostra.id}.\n`);

    let achou = null;
    for (const texto of candidatas) {
      const aberto = abreCom(amostra.valor, texto);
      const marca = aberto ? '[ABRE] ' : '[não]  ';
      console.log(`    ${marca} ${texto}`);
      if (aberto && !achou) achou = { texto, aberto };
    }

    if (achou) {
      const mascarado = achou.aberto.length > 4
        ? '•'.repeat(achou.aberto.length - 4) + achou.aberto.slice(-4)
        : achou.aberto;
      console.log(`\n  Encontrada: os dados foram gravados com "${achou.texto}".`);
      console.log(`  O registro testado contém: ${mascarado}`);

      const atual = process.env.CRYPTO_KEY;
      if (atual && atual !== achou.texto) {
        console.log('\n  Para levá-los até a chave que está no server/.env:');
        console.log(`    npm run rotacionar-chave -- "${achou.texto}" "${atual}"`);
      } else if (!atual) {
        console.log('\n  Defina CRYPTO_KEY no server/.env com essa mesma chave,');
        console.log('  ou rotacione para uma nova com o comando rotacionar-chave.');
      } else {
        console.log('\n  É a mesma chave do server/.env: está tudo correto.');
      }
      console.log('');
    } else {
      console.log('\n  Nenhuma das candidatas abre os dados.');
      console.log('\n  Acrescente outras tentativas como argumento, por exemplo:');
      console.log('    npm run descobrir-chave -- "uma-chave" "outra-chave"');
      console.log('\n  Se a chave tiver se perdido de vez, os documentos não podem ser');
      console.log('  recuperados. Como esta é uma base de demonstração, o caminho é');
      console.log('  recriá-la: npm run seed\n');
      process.exitCode = 1;
    }
  }
} catch (erro) {
  console.error(`\n  Falha ao consultar: ${erro.message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
