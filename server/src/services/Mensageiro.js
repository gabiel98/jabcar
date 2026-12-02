import { ambiente } from '../config/ambiente.js';

/**
 * RF060 - entrega das mensagens pelos canais externos.
 *
 * O documento de requisitos pede e-mail e WhatsApp. O WhatsApp foi trocado
 * pelo Telegram: a API do WhatsApp exige verificacao de empresa na Meta, com
 * CNPJ e dominio proprio, templates aprovados um a um e cobranca por conversa
 * iniciada — nada disso esta ao alcance de um prototipo academico. A API de
 * bots do Telegram atende a mesma necessidade com token gratuito e sem
 * aprovacao previa. A justificativa esta registrada no relatorio de
 * requisitos, na aba de divergencias.
 *
 * A diferenca que importa para o projeto: o bot do Telegram nao pode iniciar
 * conversa. So envia para quem ja falou com ele, porque e dessa conversa que
 * nasce o identificador do chat. Por isso o Telegram serve aos perfis
 * internos, que usam o sistema com frequencia e vinculam a conta uma vez, e
 * o passageiro eventual recebe por e-mail.
 *
 * Nenhuma funcao daqui lanca excecao: todas devolvem { ok, erro }. Uma falha
 * de entrega nao pode derrubar a rotina que atualiza o status das viagens, e
 * o que interessa ao requisito e justamente registrar a tentativa.
 */

const TEMPO_LIMITE = 10000;

/** Troca os marcadores {{campo}} pelos valores informados. */
export function aplicarTemplate(texto, valores = {}) {
  return String(texto || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (achado, campo) => {
    const valor = valores[campo];
    return valor === undefined || valor === null || valor === '' ? '' : String(valor);
  });
}

export const telegramConfigurado = () => Boolean(ambiente.telegram.token);
export const emailConfigurado = () =>
  Boolean(ambiente.email.host && ambiente.email.usuario);

/**
 * Envia pelo bot do Telegram.
 *
 * O erro da API vem no corpo da resposta, com status 200 em alguns casos, e
 * por isso o `ok` do proprio Telegram e conferido alem do status HTTP. As
 * mensagens mais comuns — chat nao encontrado, bot bloqueado pelo usuario —
 * sao traduzidas, porque "Forbidden: bot was blocked by the user" no log nao
 * ajuda quem administra o sistema.
 */
export async function enviarTelegram(chatId, texto) {
  if (!telegramConfigurado()) return { ok: false, erro: 'Telegram não configurado' };
  if (!chatId) return { ok: false, erro: 'Usuário sem Telegram vinculado' };

  const controlador = new AbortController();
  const limite = setTimeout(() => controlador.abort(), TEMPO_LIMITE);

  try {
    const resposta = await fetch(
      `https://api.telegram.org/bot${ambiente.telegram.token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: texto }),
        signal: controlador.signal
      });

    const corpo = await resposta.json().catch(() => ({}));
    if (resposta.ok && corpo.ok) return { ok: true };

    const bruto = corpo.description || `HTTP ${resposta.status}`;
    return { ok: false, erro: traduzirErroTelegram(bruto) };
  } catch (erro) {
    return {
      ok: false,
      erro: erro.name === 'AbortError'
        ? 'O Telegram não respondeu a tempo'
        : `Falha de rede: ${erro.message}`
    };
  } finally {
    clearTimeout(limite);
  }
}

function traduzirErroTelegram(mensagem) {
  const texto = String(mensagem);
  if (/chat not found/i.test(texto)) {
    return 'Conversa não encontrada: o usuário precisa enviar /start ao bot';
  }
  if (/blocked by the user/i.test(texto)) {
    return 'O usuário bloqueou o bot no Telegram';
  }
  if (/unauthorized/i.test(texto)) {
    return 'Token do bot inválido: confira TELEGRAM_BOT_TOKEN';
  }
  if (/too many requests/i.test(texto)) {
    return 'Limite de envios do Telegram atingido; tente novamente em instantes';
  }
  return texto.slice(0, 200);
}

/**
 * Envia por e-mail.
 *
 * O nodemailer e carregado sob demanda para o sistema continuar subindo em
 * instalacoes que nao o tenham: quem nao for usar e-mail nao precisa da
 * dependencia, e a falta dela vira uma mensagem clara em vez de um erro na
 * inicializacao.
 */
let transporte = null;
async function obterTransporte() {
  if (transporte) return transporte;

  const { default: nodemailer } = await import('nodemailer');
  transporte = nodemailer.createTransport({
    host: ambiente.email.host,
    port: ambiente.email.porta,
    secure: ambiente.email.porta === 465,
    auth: { user: ambiente.email.usuario, pass: ambiente.email.senha }
  });
  return transporte;
}

export async function enviarEmail(destino, assunto, texto) {
  if (!emailConfigurado()) return { ok: false, erro: 'E-mail não configurado' };
  if (!destino) return { ok: false, erro: 'Destinatário sem e-mail' };

  try {
    const correio = await obterTransporte();
    await correio.sendMail({
      from: ambiente.email.remetente || ambiente.email.usuario,
      to: destino,
      subject: assunto,
      text: texto
    });
    return { ok: true };
  } catch (erro) {
    if (erro.code === 'ERR_MODULE_NOT_FOUND') {
      return { ok: false, erro: 'nodemailer não instalado: rode npm install nodemailer' };
    }
    return { ok: false, erro: traduzirErroEmail(erro) };
  }
}

function traduzirErroEmail(erro) {
  const texto = String(erro.message || erro);
  if (erro.code === 'EAUTH' || /invalid login|authentication/i.test(texto)) {
    return 'Autenticação recusada pelo servidor de e-mail: confira usuário e senha';
  }
  if (erro.code === 'ECONNECTION' || erro.code === 'ETIMEDOUT') {
    return 'Não foi possível conectar ao servidor de e-mail';
  }
  if (/no recipients/i.test(texto)) return 'Endereço de destino inválido';
  return texto.slice(0, 200);
}

/**
 * RF060 - descobre quem falou com o bot recentemente.
 *
 * O bot criado pelo BotFather responde ao /start com uma saudação padrão, não
 * com o número do chat — e é o número que o sistema precisa guardar. Pedir
 * que a pessoa o descubra sozinha exigiria explicar a API do Telegram.
 *
 * Esta consulta lê as mensagens recentes recebidas pelo bot e devolve quem as
 * enviou, para a tela oferecer a escolha em vez de um campo numérico em
 * branco. O Telegram guarda essas mensagens por cerca de 24 horas, o que
 * basta: a pessoa manda /start e volta à tela em seguida.
 *
 * Só funciona enquanto o bot não usa webhook. Como o JabCar roda na rede
 * interna e não recebe chamadas da internet, é o modo esperado aqui.
 */
export async function conversasRecentes() {
  if (!telegramConfigurado()) return { ok: false, erro: 'Telegram não configurado' };

  const controlador = new AbortController();
  const limite = setTimeout(() => controlador.abort(), TEMPO_LIMITE);

  try {
    const resposta = await fetch(
      `https://api.telegram.org/bot${ambiente.telegram.token}/getUpdates?limit=100`,
      { signal: controlador.signal });
    const corpo = await resposta.json().catch(() => ({}));

    if (!corpo.ok) {
      return { ok: false, erro: traduzirErroTelegram(corpo.description || `HTTP ${resposta.status}`) };
    }

    /* Várias mensagens da mesma pessoa viram uma entrada só. */
    const porChat = new Map();
    for (const item of corpo.result || []) {
      const chat = item.message?.chat || item.edited_message?.chat;
      if (!chat || chat.type !== 'private') continue;
      porChat.set(String(chat.id), {
        chat_id: String(chat.id),
        nome: [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || '',
        usuario: chat.username ? `@${chat.username}` : null
      });
    }

    return { ok: true, conversas: [...porChat.values()] };
  } catch (erro) {
    return {
      ok: false,
      erro: erro.name === 'AbortError'
        ? 'O Telegram não respondeu a tempo'
        : `Falha de rede: ${erro.message}`
    };
  } finally {
    clearTimeout(limite);
  }
}

/** Estado dos provedores, para a tela de configuração mostrar. */
export const estadoProvedores = () => ({
  telegram: {
    configurado: telegramConfigurado(),
    detalhe: telegramConfigurado()
      ? 'Token do bot presente. O usuário precisa iniciar a conversa com o bot para receber.'
      : 'Defina TELEGRAM_BOT_TOKEN no arquivo .env do servidor.'
  },
  email: {
    configurado: emailConfigurado(),
    detalhe: emailConfigurado()
      ? `Enviando por ${ambiente.email.host}:${ambiente.email.porta} como ${ambiente.email.usuario}.`
      : 'Defina SMTP_HOST, SMTP_USER e SMTP_PASS no arquivo .env do servidor.'
  }
});
