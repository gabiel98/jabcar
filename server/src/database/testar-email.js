import 'dotenv/config';
import { ambiente } from '../config/ambiente.js';
import { pool, consultar } from '../config/banco.js';
import { enviarEmail, emailConfigurado } from '../services/Mensageiro.js';

/**
 * Confere a configuração de e-mail e envia uma mensagem de teste.
 *
 * A tela de Administração também dispara um teste, e este script existe por
 * cobrir o que ela não alcança: a configuração antes de a API subir, a
 * presença dos modelos de mensagem no banco, e a fila de envio.
 *
 * A ordem das verificações é deliberada — cada uma só faz sentido se a
 * anterior passou, e parar na primeira que falha evita diagnóstico errado.
 * Conectar ao servidor antes de conferir se o endereço do remetente é
 * coerente, por exemplo, levaria a culpar a rede por um problema de
 * configuração.
 *
 * Uso: npm run testar-email -- destino@exemplo.com
 */

const destino = process.argv[2] || ambiente.email.usuario;
const falhas = [];
const avisos = [];

const ok = (t, d) => console.log(`  ok      ${t}${d ? ` — ${d}` : ''}`);
const erro = (t, d) => { falhas.push(t); console.log(`  FALHA   ${t}${d ? ` — ${d}` : ''}`); };
const aviso = (t, d) => { avisos.push(t); console.log(`  atenção ${t}${d ? ` — ${d}` : ''}`); };

/* Mostra só o suficiente para reconhecer o valor, nunca o valor inteiro. */
const disfarcar = (v) => {
  if (!v) return '(vazio)';
  if (v.length <= 4) return '*'.repeat(v.length);
  return `${v.slice(0, 2)}${'*'.repeat(Math.min(v.length - 4, 12))}${v.slice(-2)}`;
};

async function principal() {
  console.log('='.repeat(68));
  console.log('JabCar — teste da configuração de e-mail');
  console.log('='.repeat(68));

  /* ---------- 1. Variáveis ---------- */
  console.log('\n[1] Variáveis de ambiente');
  const e = ambiente.email;

  if (!e.host) erro('SMTP_HOST', 'vazio: o canal fica desligado e nada é despachado');
  else ok('SMTP_HOST', e.host);

  ok('SMTP_PORT', String(e.porta));

  if (!e.usuario) erro('SMTP_USER', 'vazio');
  else ok('SMTP_USER', e.usuario);

  if (!e.senha) {
    erro('SMTP_PASS', 'vazia. Confira o nome da variável no .env: valem SMTP_PASS e SMTP_PASSWORD');
  } else {
    ok('senha', `${e.senha.length} caracteres (${disfarcar(e.senha)})`);
    /*
     * A senha de aplicativo do Google tem 16 caracteres. Quando vem com os
     * espaços que a tela de geração mostra, são 19 e a autenticação falha —
     * é o erro mais comum de quem copia direto da página.
     */
    if (/\s/.test(e.senha)) {
      erro('senha com espaço', 'a senha de aplicativo do Google é copiada com espaços; remova-os');
    } else if (e.host.includes('gmail') && e.senha.length !== 16) {
      aviso('tamanho da senha', `o Gmail usa senha de aplicativo de 16 caracteres, e esta tem ${e.senha.length}`);
    }
  }

  if (!e.remetente) aviso('SMTP_FROM', 'vazio: será usado o SMTP_USER como remetente');
  else {
    ok('SMTP_FROM', e.remetente);
    /*
     * O Gmail recusa remetente que não seja a própria conta autenticada. Com
     * endereço de terceiro, a mensagem é rejeitada ou cai em spam, e o erro
     * não aponta a causa.
     */
    const dentro = e.remetente.match(/<([^>]+)>/);
    const endereco = (dentro ? dentro[1] : e.remetente).trim();
    if (e.host.includes('gmail') && endereco.toLowerCase() !== e.usuario.toLowerCase()) {
      erro('remetente diferente da conta',
        `o Gmail exige que o SMTP_FROM use ${e.usuario}, e está usando ${endereco}`);
    }
  }

  ok('APP_URL', ambiente.urlApp);
  if (/localhost|127\.0\.0\.1/.test(ambiente.urlApp)) {
    aviso('APP_URL local',
      'serve em desenvolvimento; em publicação, o link não abriria no celular do passageiro');
  }

  if (!emailConfigurado()) {
    console.log('\n' + '='.repeat(68));
    console.log('O sistema considera o e-mail DESLIGADO (host ou usuário vazio).');
    console.log('Os avisos continuam entrando na fila, e nada é despachado.');
    return encerrar(1);
  }

  /* ---------- 2. Modelos de mensagem ---------- */
  console.log('\n[2] Modelos de mensagem no banco');
  const esperados = [
    'viagem_agendada_passageiro', 'viagem_alterada_passageiro',
    'viagem_cancelada_passageiro', 'lembrete_viagem'
  ];
  for (const chave of esperados) {
    const linha = await consultar(
      'SELECT chave FROM templates_notificacao WHERE chave = ?', [chave]);
    if (linha.length) ok(chave);
    else erro(chave, 'ausente. Rode "npm run migrar" para cadastrar os modelos novos');
  }

  /* ---------- 3. Fila de envio ---------- */
  console.log('\n[3] Fila de envio');
  const fila = await consultar(
    `SELECT canal, status, COUNT(*) AS total FROM notificacoes
      WHERE canal IS NOT NULL AND canal <> 'SISTEMA'
      GROUP BY canal, status`);
  if (!fila.length) {
    console.log('          fila vazia (nenhum aviso externo registrado ainda)');
  } else {
    for (const f of fila) console.log(`          ${f.canal} ${f.status}: ${f.total}`);
    const presos = fila.find((f) => f.canal === 'EMAIL' && f.status === 'PENDENTE');
    if (presos) {
      aviso('e-mails pendentes na fila',
        `${presos.total} aguardando despacho. A rotina envia a cada 5 min com a API no ar`);
    }
  }

  /* ---------- 4. Envio de verdade ---------- */
  console.log(`\n[4] Envio de teste para ${destino}`);
  if (falhas.length) {
    console.log('          pulado: corrija as falhas acima primeiro');
    return encerrar(1);
  }

  const t0 = Date.now();
  const r = await enviarEmail(destino, 'JabCar — teste de configuração',
    'Esta mensagem confirma que o envio por e-mail está funcionando.\n\n'
    + 'Se você a recebeu, os avisos ao passageiro — agendamento, alteração e '
    + 'cancelamento de viagem — serão entregues.\n\n'
    + `Enviada em ${new Date().toLocaleString('pt-BR')} pelo script de teste.\n\n`
    + 'JabCar — UFRR');

  if (r.ok) {
    ok('envio aceito pelo servidor', `${Date.now() - t0} ms`);
    console.log(`\n          Confira a caixa de entrada de ${destino}.`);
    console.log('          Se não chegar em alguns minutos, olhe o spam: remetente novo');
    console.log('          costuma cair lá nas primeiras mensagens.');
  } else {
    erro('envio', r.erro);
  }

  console.log('\n' + '='.repeat(68));
  if (falhas.length) {
    console.log(`${falhas.length} falha(s): ${falhas.join(', ')}`);
  } else {
    console.log('Configuração de e-mail aprovada.');
    if (avisos.length) console.log(`${avisos.length} ponto(s) de atenção, não impeditivos.`);
    console.log('\nPara exercitar o fluxo completo, crie uma solicitação com um passageiro');
    console.log('usando um e-mail seu, aprove e agende a viagem. O aviso chega em até um');
    console.log('minuto — o despacho é por rotina, não no instante do agendamento.');
  }
  return encerrar(falhas.length ? 1 : 0);
}

async function encerrar(codigo) {
  await pool.end();
  process.exit(codigo);
}

principal().catch(async (e) => {
  console.error('\nFalha inesperada:', e.message);
  await pool.end();
  process.exit(1);
});
