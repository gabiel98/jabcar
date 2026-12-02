import 'dotenv/config';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pool, consultar, executar } from '../config/banco.js';

/**
 * Aponta os e-mails dos usuários de demonstração para uma caixa real.
 *
 * A carga de demonstração usa endereços em jabcar.ufrr.br, que é um domínio
 * fictício. Isso é correto para dados de exemplo — ninguém quer um sistema
 * de teste enviando mensagem para endereço de pessoa de verdade — e torna
 * impossível demonstrar a entrega ao vivo: o servidor aceita a mensagem, o
 * Gmail não encontra o domínio, e o aviso volta como falha de entrega.
 *
 * Este script aponta o endereço de avisos de todos eles para a mesma caixa.
 *
 * A coluna não exige valor único, então o mesmo endereço serve a vários
 * usuários. Saber a quem cada mensagem se destinava não depende de marcar o
 * endereço: o texto começa com o nome da pessoa, e o assunto descreve o
 * evento. Uma variação por usuário, com o sufixo de sinal de mais que o
 * Gmail aceita, foi tentada antes e só acrescentou ruído à leitura.
 *
 * Uso:
 *   npm run email-demo -- seu.email@gmail.com    aponta para a sua caixa
 *   npm run email-demo -- --restaurar            devolve os endereços fictícios
 */

const DOMINIO_FICTICIO = 'jabcar.ufrr.br';



async function apontar(destino) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destino)) {
    console.error(`"${destino}" não parece um endereço de e-mail.`);
    process.exit(1);
  }


  const usuarios = await consultar(
    'SELECT id, nome, perfil, email FROM usuarios ORDER BY perfil, nome');

  console.log(`Apontando os avisos dos usuários de demonstração para ${destino}\n`);
  let trocados = 0;

  for (const u of usuarios) {
    /*
     * Só os endereços do domínio fictício são trocados. Um usuário que já
     * tenha e-mail real foi cadastrado de propósito, e sobrescrevê-lo
     * mandaria avisos de teste para a caixa de outra pessoa.
     */
    /*
     * Só os usuários da carga de demonstração são apontados.
     *
     * Quem tem e-mail de acesso fora do domínio fictício foi cadastrado de
     * propósito, e redirecionar os avisos dele mandaria mensagem de teste
     * para a caixa de outra pessoa.
     */
    if (!String(u.email || '').endsWith(DOMINIO_FICTICIO)) {
      console.log(`  mantido  ${u.nome} (${u.email}) — fora do domínio de demonstração`);
      continue;
    }

    await executar('UPDATE usuarios SET email_notificacao = ? WHERE id = ?', [destino, u.id]);
    console.log(`  ok       ${String(u.perfil).padEnd(13)} ${String(u.nome).slice(0, 34).padEnd(36)} ${destino}`);
    trocados += 1;
  }

  /*
   * Os passageiros também são apontados, e não só os usuários do sistema.
   *
   * Eles são o único ator sem conta, e o e-mail deles vem digitado no
   * cadastro da solicitação — a carga de demonstração usa endereços em
   * domínios que não existem. O lembrete de 24 h e 2 h é enviado a eles, de
   * modo que, sem esta troca, o servidor aceita a mensagem e o provedor a
   * devolve: a caixa recebe uma falha de entrega em vez do aviso, e parece
   * defeito do sistema.
   *
   * Só os endereços dos domínios de demonstração são trocados, pela mesma
   * razão de antes: um passageiro cadastrado com e-mail real foi informado
   * de propósito.
   */
  const DOMINIOS_DEMO = [DOMINIO_FICTICIO, 'ufrr.br'];
  const passageiros = await consultar('SELECT id, nome, email FROM passageiros WHERE email IS NOT NULL');
  let pax = 0;
  for (const p of passageiros) {
    if (!DOMINIOS_DEMO.some((d) => String(p.email).endsWith(d))) continue;
    await executar('UPDATE passageiros SET email = ? WHERE id = ?', [destino, p.id]);
    pax += 1;
  }
  if (pax) console.log(`\n  ${pax} passageiro(s) de demonstração também apontados.`);

  console.log(`\n${trocados} endereço(s) de usuário apontado(s) para a sua caixa.`);
  console.log('\nTodos os avisos chegam nesta caixa. Para saber a quem cada mensagem');
  console.log('se destinava, leia a primeira linha: ela traz o nome da pessoa.');
  console.log('\n  O login NÃO muda: continua sendo o e-mail de acesso de cada conta,');
  console.log('  com a senha jabcar123. O que foi apontado para a sua caixa é apenas o');
  console.log('  endereço de entrega dos avisos, que é um campo à parte no perfil.');
  console.log('\n  Para desfazer: npm run email-demo -- --restaurar');
}

async function restaurar() {
  /*
   * Restaurar é esvaziar a coluna, e não reescrever endereço nenhum.
   *
   * Vazia, ela significa "usar o e-mail de acesso", que é o padrão. Esta é
   * a vantagem de o endereço de aviso ser um campo próprio: desfazer não
   * exige adivinhar qual era o valor anterior, porque não havia valor
   * anterior — havia ausência de valor, e é a ela que se volta.
   */
  const { affectedRows } = await executar(
    'UPDATE usuarios SET email_notificacao = NULL WHERE email_notificacao IS NOT NULL');

  /*
   * O e-mail do passageiro não volta sozinho: ele não tem valor padrão para
   * o qual retornar, como a coluna de notificação tem. Recarregar a base
   * com "npm run seed" devolve os endereços originais da demonstração.
   */
  const pax = await consultar(
    'SELECT COUNT(*) AS total FROM passageiros WHERE email = ?', [process.argv[3] || '']);
  if (Number(pax[0]?.total || 0)) {
    console.log(`  ${pax[0].total} passageiro(s) continuam com o e-mail apontado.`);
    console.log('  Para devolvê-los aos endereços de demonstração: npm run seed');
  }

  const arq = fileURLToPath(new URL('../../../verificacoes/bloco3/contas.json', import.meta.url));
  if (fs.existsSync(arq)) { fs.rmSync(arq); console.log('  contas.json removido.'); }

  if (!affectedRows) {
    console.log('Nenhum endereço de aviso estava apontado para caixa real.');
    return;
  }
  console.log(`${affectedRows} usuário(s) voltaram a receber no próprio e-mail de acesso.`);
}

const arg = process.argv[2];
const acao = !arg
  ? Promise.reject(new Error('Informe o e-mail de destino, ou --restaurar'))
  : arg === '--restaurar' ? restaurar() : apontar(arg);

acao
  .catch((e) => {
    console.error(`\n${e.message}`);
    console.error('\n  npm run email-demo -- seu.email@gmail.com');
    console.error('  npm run email-demo -- --restaurar');
    process.exitCode = 1;
  })
  .finally(() => pool.end());
