import { Usuario } from '../models/Usuario.js';
import { Notificacao, TemplateNotificacao } from '../models/Sistema.js';
import { aplicarTemplate } from './Mensageiro.js';

/**
 * RF060 - põe na fila o aviso por canal externo.
 *
 * Existe para não repetir, em cada ponto do sistema que avisa alguém, a
 * mesma sequência: buscar o usuário, ver se ele vinculou o Telegram, pegar
 * o modelo de mensagem, trocar os marcadores e enfileirar. Repetida em
 * cinco lugares, essa sequência diverge: um esquece o modelo, outro manda
 * sem conferir o vínculo.
 *
 * Nada aqui envia de fato — só enfileira. A entrega é da rotina do sistema,
 * que tenta, repete em caso de falha e avisa a Coordenação quando desiste.
 * A separação importa: uma viagem não pode deixar de ser agendada porque o
 * Telegram está fora do ar.
 *
 * O aviso dentro do sistema continua sendo responsabilidade de quem chama.
 * São coisas diferentes: o sininho registra tudo, e o canal externo leva ao
 * celular o que justifica interromper alguém.
 */

/**
 * Enfileira para um usuário, se ele tiver Telegram vinculado.
 *
 * Quem não vinculou simplesmente não entra na fila — não é erro nem
 * pendência, é a escolha da pessoa de receber apenas dentro do sistema.
 */
export async function avisarUsuario(usuarioId, chaveModelo, valores = {}) {
  if (!usuarioId) return false;

  const pessoa = await Usuario.buscarPorId(usuarioId);
  if (!pessoa) return false;

  const modelo = await TemplateNotificacao.porChave(chaveModelo);
  if (!modelo) return false;

  /*
   * Telegram quando houver vínculo; e-mail quando não houver.
   *
   * A versão anterior desistia sem enviar nada se a pessoa não tivesse
   * vinculado o Telegram, e era o caso da maioria: vincular exige procurar
   * o bot, mandar /start e colar o identificador em Meu perfil. Quem não
   * fez isso — que é quase todo mundo — deixava de receber qualquer aviso,
   * inclusive a decisão da própria solicitação, mesmo com e-mail cadastrado
   * e o servidor de e-mail configurado e funcionando.
   *
   * O defeito não aparecia em teste: a conta usada para verificar tinha o
   * Telegram vinculado, e o aviso chegava. Só apareceu quando uma
   * solicitação foi decidida para alguém que não tinha.
   *
   * A ordem é deliberada. O Telegram chega na hora e é lido na hora; o
   * e-mail pode demorar e disputa espaço com o resto da caixa de entrada.
   * Quem se deu ao trabalho de vincular escolheu o canal mais rápido, e
   * mandar os dois seria avisar a mesma pessoa duas vezes do mesmo fato.
   */
  const dados = { ...valores, nome: pessoa.nome };
  const assunto = aplicarTemplate(modelo.assunto, dados);

  if (pessoa.telegram_chat_id) {
    /*
     * O Telegram usa o texto próprio quando houver, e o do e-mail quando
     * não. A coluna vazia significa "não personalizei este canal", e nesse
     * caso repetir o texto do e-mail é melhor do que não enviar nada.
     */
    const texto = modelo.corpo_telegram?.trim() ? modelo.corpo_telegram : modelo.corpo;
    await Notificacao.enfileirar(
      usuarioId, assunto, aplicarTemplate(texto, dados), 'TELEGRAM', pessoa.telegram_chat_id);
    return true;
  }

  /*
   * O endereço de entrega é o de notificação, quando houver.
   *
   * O e-mail de acesso serve para entrar no sistema; o de notificação, para
   * receber. Normalmente são o mesmo, e a coluna vazia significa isso. Mas
   * alguém pode entrar com o endereço institucional e preferir receber aviso
   * de viagem no pessoal, que consulta no celular — e deve poder fazer isso
   * sem trocar a própria credencial de acesso.
   */
  const paraOndeEnviar = pessoa.email_notificacao?.trim() || pessoa.email;
  if (paraOndeEnviar) {
    await Notificacao.enfileirar(
      usuarioId, assunto, aplicarTemplate(modelo.corpo, dados), 'EMAIL', paraOndeEnviar);
    return true;
  }

  /*
   * Sem Telegram e sem e-mail não há canal externo, e o aviso fica apenas
   * no sininho dentro do sistema — que o Controller já registrou antes de
   * chamar esta função. Devolver false permite a quem chama saber que o
   * aviso não saiu, sem que isso interrompa a operação.
   */
  return false;
}

/** Mesmo aviso para várias pessoas, uma a uma. */
export async function avisarVarios(usuarioIds, chaveModelo, valores = {}) {
  let enfileirados = 0;
  for (const id of usuarioIds || []) {
    if (await avisarUsuario(id, chaveModelo, valores)) enfileirados += 1;
  }
  return enfileirados;
}

/**
 * Enfileira para quem não tem conta no sistema, por e-mail.
 *
 * O passageiro acessa a viagem por link e nunca passou pelo bot, então o
 * Telegram não o alcança: o bot só conversa com quem falou com ele antes.
 * Sobra o e-mail, que veio no cadastro da solicitação.
 */
export async function avisarContato(email, nome, chaveModelo, valores = {}) {
  if (!email) return false;

  const modelo = await TemplateNotificacao.porChave(chaveModelo);
  if (!modelo) return false;

  const dados = { ...valores, nome };
  await Notificacao.registrarParaContato(
    aplicarTemplate(modelo.assunto, dados),
    aplicarTemplate(modelo.corpo, dados),
    'EMAIL',
    email);

  return true;
}
