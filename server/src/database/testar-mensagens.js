import 'dotenv/config';
import { pool, consultar } from '../config/banco.js';
import { aplicarTemplate, emailConfigurado, enviarEmail } from '../services/Mensageiro.js';

/**
 * Envia todos os modelos de mensagem para um único usuário, de uma vez.
 *
 * Existe porque conferir os modelos pelo sistema exige provocar cada evento:
 * criar uma solicitação, decidi-la, agendar a viagem, alterá-la, cancelá-la e
 * esperar a janela do lembrete. São seis fluxos para ver seis textos, e o
 * último não cabe numa sessão de trabalho — o lembrete dispara 24 h antes da
 * viagem.
 *
 * Este script percorre o mesmo caminho do envio real: lê o modelo gravado,
 * troca os marcadores pelos valores de exemplo e entrega pelo servidor de
 * e-mail configurado. O que chega à caixa é o que o usuário receberia, com a
 * mesma formatação e o mesmo remetente. A diferença é que nada é enfileirado
 * nem registrado como aviso do sistema: é teste, e não deve aparecer no
 * histórico de notificações da pessoa.
 *
 * O destino é o endereço de avisos do usuário, e não o de acesso — que é a
 * regra do envio real. Assim o teste confere também essa escolha.
 *
 * Uso:
 *   npm run testar-mensagens -- "Marta"            por parte do nome
 *   npm run testar-mensagens -- coordenacao@...    pelo e-mail de acesso
 *   npm run testar-mensagens -- "Marta" --listar   só mostra os textos, sem enviar
 */

/*
 * Valores de exemplo para os marcadores.
 *
 * São plausíveis de propósito: data real, protocolo no formato que o sistema
 * gera, placa com o padrão vigente. Texto de exemplo genérico esconde erro de
 * formatação — "{{data_saida}}" trocado por "data_saida" passa despercebido,
 * e "12/11/2026 às 07h30" não passa.
 */
const EXEMPLO = {
  protocolo: '0007/2026',
  numero: '0007/2026',
  destino: 'Campus Murupu — Boa Vista/RR',
  origem: 'Campus Paricarana — Boa Vista/RR',
  data_saida: '12/11/2026 às 07h30',
  data_retorno: '12/11/2026 às 18h00',
  previsao_retorno: '12/11/2026 às 18h00',
  veiculo: 'Fiat Ducato Minibus',
  placa: 'NAQ-7B12',
  motorista: 'Joaquim Serra de Andrade',
  solicitante: 'Ana Paula Ribeiro',
  passageiros: '9',
  status: 'Aprovada',
  decisao: 'Aprovada',
  justificativa: 'Aprovado conforme disponibilidade de frota no período.',
  observacao: 'Saída pelo portão da Reitoria. Levar a lista de presença.',
  horas: '24',
  motivo: 'Veículo recolhido para manutenção preventiva não programada.',
  link: `${process.env.APP_URL || 'http://localhost:5173'}/viagens/7`
};

const linha = () => console.log('-'.repeat(70));

/*
 * Os marcadores que o modelo usa e para os quais não há valor de exemplo.
 *
 * Sem esta conferência, um marcador desconhecido chega ao destinatário como
 * chave crua no meio da frase, e o teste passa — porque o envio funcionou.
 * O defeito está no texto, não no envio, e é esta a única chance de vê-lo.
 */
function marcadoresSemValor(texto) {
  const usados = [...String(texto || '').matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]);
  return [...new Set(usados)].filter((k) => !(k in EXEMPLO) && k !== 'nome');
}

async function principal() {
  const alvo = process.argv[2];
  const soListar = process.argv.includes('--listar');

  if (!alvo) {
    console.error('Informe o nome ou o e-mail do usuário.');
    console.error('  npm run testar-mensagens -- "Marta"');
    process.exit(1);
  }

  const encontrados = await consultar(
    `SELECT id, nome, perfil, email, email_notificacao, telegram_chat_id
       FROM usuarios
      WHERE ativo = 1 AND (nome LIKE ? OR email LIKE ?)
      ORDER BY nome`,
    [`%${alvo}%`, `%${alvo}%`]);

  if (!encontrados.length) {
    console.error(`Nenhum usuário ativo corresponde a "${alvo}".`);
    process.exit(1);
  }
  if (encontrados.length > 1) {
    console.error(`"${alvo}" corresponde a mais de um usuário. Seja mais específico:`);
    for (const u of encontrados) console.error(`  ${u.nome} — ${u.email}`);
    process.exit(1);
  }

  const pessoa = encontrados[0];
  const destino = pessoa.email_notificacao?.trim() || pessoa.email;

  console.log('='.repeat(70));
  console.log('JabCar — conferência dos modelos de mensagem');
  console.log('='.repeat(70));
  console.log(`  Usuário:        ${pessoa.nome} (${pessoa.perfil})`);
  console.log(`  E-mail acesso:  ${pessoa.email}`);
  console.log(`  E-mail avisos:  ${pessoa.email_notificacao || '(vazio — usa o de acesso)'}`);
  console.log(`  Entrega em:     ${destino}`);

  /*
   * O Telegram vinculado muda o canal do envio real, e este script envia
   * sempre por e-mail. Dizer isso aqui evita a conclusão errada de que o
   * usuário receberia por e-mail quando na verdade receberia pelo Telegram.
   */
  if (pessoa.telegram_chat_id) {
    console.log('\n  Atenção: esta pessoa tem Telegram vinculado. No envio real ela');
    console.log('  receberia pelo Telegram, e não neste endereço. O teste segue por');
    console.log('  e-mail para conferir o texto, que é o mesmo nos dois canais quando');
    console.log('  o modelo não tem corpo próprio de Telegram.');
  }

  /*
   * Os desligados entram na listagem e não são enviados.
   *
   * O envio real só considera modelo ativo, e omiti-los aqui esconderia a
   * causa mais provável de "esse aviso parou de chegar": alguém desligou o
   * modelo na tela de Administração, e o sistema não reclama disso.
   */
  const modelos = await consultar(
    'SELECT chave, assunto, corpo, corpo_telegram, ativo FROM templates_notificacao ORDER BY chave');

  if (!modelos.length) {
    console.error('\nNenhum modelo de mensagem cadastrado. Rode "npm run seed".');
    return encerrar(1);
  }

  console.log(`\n  ${modelos.length} modelo(s) cadastrado(s).`);

  if (!soListar && !emailConfigurado()) {
    console.error('\nO e-mail está desligado: SMTP_HOST ou SMTP_USER estão vazios no .env.');
    console.error('Use --listar para ver os textos sem enviar.');
    return encerrar(1);
  }

  let enviados = 0;
  const avisos = [];

  for (const m of modelos) {
    const dados = { ...EXEMPLO, nome: pessoa.nome };
    const assunto = aplicarTemplate(m.assunto, dados);
    const corpo = aplicarTemplate(m.corpo, dados);

    console.log();
    linha();
    console.log(`  ${m.chave}${m.ativo ? '' : '   [DESLIGADO — não é enviado pelo sistema]'}`);
    linha();
    console.log(`  Assunto: ${assunto}`);
    console.log();
    for (const l of String(corpo).split('\n')) console.log(`    ${l}`);

    const faltando = [...new Set([
      ...marcadoresSemValor(m.assunto),
      ...marcadoresSemValor(m.corpo),
      ...marcadoresSemValor(m.corpo_telegram)
    ])];
    if (faltando.length) {
      avisos.push(`${m.chave}: ${faltando.join(', ')}`);
      console.log(`\n  ATENÇÃO — marcador sem valor de exemplo: ${faltando.join(', ')}`);
      console.log('  Confira se o sistema fornece esse valor no envio real; se não');
      console.log('  fornecer, a chave chega crua ao destinatário.');
    }

    if (soListar) continue;
    if (!m.ativo) { console.log('\n  não enviado: o modelo está desligado.'); continue; }

    try {
      /*
       * O assunto leva a marca de teste, e o corpo não.
       *
       * Quem recebe precisa distinguir estas seis mensagens das de verdade na
       * própria caixa — e, ao mesmo tempo, ver o corpo exatamente como o
       * usuário o receberia. Marcar o assunto resolve as duas coisas.
       */
      await enviarEmail(destino, `[TESTE] ${assunto}`, corpo);
      enviados += 1;
      console.log('\n  enviado.');
    } catch (e) {
      console.log(`\n  FALHA no envio: ${e.message}`);
    }
  }

  console.log();
  console.log('='.repeat(70));
  if (soListar) {
    console.log(`${modelos.length} modelo(s) exibido(s). Nada foi enviado.`);
  } else {
    console.log(`${enviados} de ${modelos.length} mensagem(ns) entregues ao servidor, para ${destino}.`);
    console.log('\nO assunto de cada uma começa com [TESTE]. Entregue ao servidor não');
    console.log('é o mesmo que entregue na caixa: confira a caixa de entrada e também');
    console.log('o spam, e use "npm run diagnostico" se alguma não chegar.');
  }
  if (avisos.length) {
    console.log(`\n${avisos.length} modelo(s) com marcador sem valor de exemplo:`);
    for (const a of avisos) console.log(`  ${a}`);
  }
  return encerrar(0);
}

async function encerrar(codigo) {
  await pool.end();
  process.exit(codigo);
}

principal().catch(async (e) => {
  console.error('\nFalha:', e.message);
  await pool.end();
  process.exit(1);
});
