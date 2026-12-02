import { Viagem } from '../models/Viagem.js';
import { Usuario } from '../models/Usuario.js';
import { Veiculo } from '../models/Frota.js';
import { Manutencao } from '../models/Custos.js';
import { Solicitacao } from '../models/Solicitacao.js';
import { Auditoria, Notificacao, Regra, TemplateNotificacao } from '../models/Sistema.js';
import { PERFIS_GESTAO } from '../middlewares/autenticacao.js';
import { gerarAlertas } from '../controllers/DashboardController.js';
import {
  enviarTelegram, enviarEmail, telegramConfigurado, emailConfigurado, aplicarTemplate
} from './Mensageiro.js';
import { avisarVarios } from './Avisos.js';

/* RF060 - quantas vezes insistir antes de marcar o envio como falho. */
const LIMITE_TENTATIVAS = 3;

/**
 * RF054 - antecedências dos lembretes, lidas da configuração.
 *
 * O texto gravado na regra é uma lista de horas ("24,2"). Valores inválidos
 * são descartados em vez de derrubar a rotina inteira: um lembrete a menos é
 * um defeito pequeno perto de parar a atualização de status das viagens, que
 * roda no mesmo ciclo.
 */
async function antecedenciasDeLembrete() {
  const bruto = await Regra.valor('lembrete_horas', '24,2');
  const horas = String(bruto)
    .split(',')
    .map((h) => Number(String(h).trim()))
    .filter((h) => Number.isFinite(h) && h > 0);

  const unicas = [...new Set(horas)].sort((a, b) => b - a);
  return unicas.length ? unicas : [24, 2];
}

/**
 * Ator Sistema (RF056 a RF059).
 *
 * Serviço executado periodicamente pelo servidor, sem interação humana:
 * atualiza status por regra temporal, dispara lembretes de viagem
 * e gera alertas proativos para a Coordenação.
 */
export async function executarRotinas() {
  let acoes = 0;

  // RF057 - reservas não iniciadas expiram após o retorno previsto
  acoes += await Viagem.expirarReservas();

  // RF058 - veículo que não retornou no horário previsto
  const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
  for (const viagem of await Viagem.atrasadasSemRegistro()) {
    await Viagem.marcarNaoRecolhido(viagem.id);
    const avisoRecolhimento =
      `O veículo ${viagem.placa} (viagem #${viagem.id}) não retornou no horário previsto.`;
    await Notificacao.enviarVarios(gestores, 'ALERTA: veículo não recolhido', avisoRecolhimento);

    /*
     * RF060 - este alerta sai também pelo celular.
     *
     * Veículo que não voltou é o caso em que a demora da resposta custa
     * caro: quanto mais tarde a Coordenação souber, menos pode fazer. Os
     * demais avisos esperam alguém abrir o sistema; este, não.
     */
    await avisarVarios(gestores, 'alerta_gestao', {
      titulo: 'veículo não recolhido', mensagem: avisoRecolhimento
    });
    acoes++;
  }

  /*
   * RF054 / RF056 - lembretes nas antecedências configuradas.
   *
   * A janela de cada lembrete vai de uma hora antes até a antecedência
   * pedida, porque a rotina roda a cada poucos minutos e precisa de folga
   * para não pular a viagem que passou do ponto entre duas execuções. O
   * controle de repetição é o título já enviado no dia.
   */
  for (const horas of await antecedenciasDeLembrete()) {
    for (const viagem of await Viagem.proximasEm(horas - 1, horas)) {
      const titulo = `Lembrete: viagem em ${horas}h`;
      if (await Notificacao.jaEnviadaHoje(titulo, `#${viagem.id}`)) continue;

      const mensagem = `Viagem #${viagem.id} para ${viagem.destino} em ${viagem.data_saida} - veículo ${viagem.placa}.`;
      /*
       * RF031 - a viagem pode estar sem motorista definido, e nesse caso não
       * há a quem lembrar. A cobrança da pendência é outra, logo abaixo, e
       * vai para a gestão: é ela que precisa agir, não o motorista que ainda
       * não existe.
       */
      if (viagem.motorista_id) await Notificacao.enviar(viagem.motorista_id, titulo, mensagem);
      if (viagem.solicitante_id) await Notificacao.enviar(viagem.solicitante_id, titulo, mensagem);

      /*
       * RF060 - o mesmo lembrete sai também pelo canal externo.
       *
       * O texto vem do modelo editável, não daqui: a frase acima continua
       * servindo à caixa de entrada do sistema, enquanto o que chega ao
       * Telegram ou ao e-mail é o que a Administração escreveu na tela.
       */
      const modelo = await TemplateNotificacao.porChave('lembrete_viagem');
      const valores = {
        destino: viagem.destino, horas, data_saida: viagem.data_saida,
        ponto_embarque: viagem.ponto_embarque || 'a combinar',
        placa: viagem.placa, motorista: viagem.motorista_nome || ''
      };

      /*
       * Motorista e solicitante recebem pelo Telegram, quando houver
       * vínculo, e por e-mail quando não houver.
       *
       * A versão anterior desistia sem enviar nada para quem não tivesse
       * vinculado o Telegram — o mesmo defeito que avisarUsuario tinha e
       * que foi corrigido lá. Este ponto escapou porque é outra função: a
       * rotina monta a mensagem por conta própria em vez de chamar o
       * serviço de avisos, de modo que a correção de um não alcançou o
       * outro.
       *
       * O resultado era o lembrete de 24 h e 2 h nunca chegando a quem não
       * usa o bot, que é quase todo mundo — justamente o aviso mais útil,
       * porque é o que lembra a pessoa da viagem do dia seguinte.
       */
      /*
       * Um destino por viagem, não um por papel.
       *
       * A mesma pessoa pode ocupar dois papéis: quem pede o veículo
       * frequentemente viaja nele, e se cadastra como passageiro da própria
       * solicitação. Sem controle, recebe o mesmo lembrete duas vezes — uma
       * como solicitante e outra como passageiro — e a repetição faz o
       * aviso parecer defeito justamente no dia da viagem.
       */
      const jaAvisados = new Set();

      for (const usuarioId of [viagem.motorista_id, viagem.solicitante_id]) {
        if (!usuarioId) continue;
        const pessoa = await Usuario.buscarPorId(usuarioId);
        if (!pessoa) continue;

        const assunto = aplicarTemplate(modelo?.assunto ?? titulo, { ...valores, nome: pessoa.nome });
        const corpo = aplicarTemplate(modelo?.corpo ?? mensagem, { ...valores, nome: pessoa.nome });

        if (pessoa.telegram_chat_id) {
          await Notificacao.enfileirar(usuarioId, assunto, corpo,
            'TELEGRAM', pessoa.telegram_chat_id);
          /*
           * O e-mail também entra na lista de já avisados: quem recebeu
           * pelo Telegram não deve receber de novo como passageiro.
           */
          const dele = (pessoa.email_notificacao?.trim() || pessoa.email || '').toLowerCase();
          if (dele) jaAvisados.add(dele);
          continue;
        }

        const destino = pessoa.email_notificacao?.trim() || pessoa.email;
        if (destino) {
          await Notificacao.enfileirar(usuarioId, assunto, corpo, 'EMAIL', destino);
          jaAvisados.add(destino.toLowerCase());
        }
      }

      /*
       * O passageiro não tem conta no sistema: entra pelo link da viagem e
       * não pode receber pelo Telegram, porque o bot só conversa com quem o
       * iniciou. Por isso o canal dele é o e-mail.
       */
      if (viagem.solicitacao_id) {
        for (const pax of await Solicitacao.listarPassageiros(viagem.solicitacao_id)) {
          if (!pax.email) continue;
          /*
           * Quem já foi avisado como motorista ou solicitante não recebe de
           * novo como passageiro. A comparação ignora a caixa das letras,
           * porque o endereço digitado no cadastro do passageiro raramente
           * coincide em maiúsculas com o da conta.
           */
          if (jaAvisados.has(pax.email.trim().toLowerCase())) continue;
          jaAvisados.add(pax.email.trim().toLowerCase());
          await Notificacao.registrarParaContato(
            aplicarTemplate(modelo?.assunto ?? titulo, { ...valores, nome: pax.nome }),
            aplicarTemplate(modelo?.corpo ?? mensagem, { ...valores, nome: pax.nome }),
            'EMAIL', pax.email);
        }
      }
      acoes++;
    }
  }

  /*
   * RF031 - cobrança das viagens que se aproximam sem motorista definido.
   *
   * A pendência é da gestão, e não do motorista: quem precisa agir é quem
   * escala. Por isso o aviso vai para a Coordenação e a Administração, e não
   * segue a lista de destinatários do lembrete comum.
   *
   * A janela é a maior das antecedências configuradas, e não um valor fixo de
   * 24 h. Fixar o número aqui faria a cobrança ignorar a configuração da
   * Administração: quem define o lembrete da viagem com 48 h de antecedência
   * espera ser cobrado da escala no mesmo prazo, e não no dia anterior.
   *
   * O controle de repetição é o mesmo dos lembretes — o título já enviado no
   * dia —, de modo que a cobrança sai uma vez por dia por viagem, e não a
   * cada passagem da rotina.
   */
  const antecedencias = await antecedenciasDeLembrete();
  const janelaEscala = Math.max(...antecedencias, 24);

  for (const viagem of await Viagem.semMotorista(janelaEscala)) {
    const titulo = 'Viagem sem motorista definido';
    if (await Notificacao.jaEnviadaHoje(titulo, `#${viagem.id}`)) continue;

    const quando = String(viagem.data_saida).replace('T', ' ').slice(0, 16);
    const mensagem = `Viagem #${viagem.id} para ${viagem.destino}, em ${quando}, `
      + `com o veículo ${viagem.placa} e ainda sem motorista definido`
      + `${viagem.solicitacao ? ` (solicitação ${viagem.solicitacao})` : ''}. `
      + 'Enquanto a escala não for feita, a viagem não pode ser iniciada.';

    const gestao = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestao, titulo, mensagem);

    /*
     * Sai também pelo canal externo, pela mesma razão do veículo não
     * recolhido: é aviso cuja utilidade acaba na data da viagem. Esperar que
     * alguém abra o sistema é esperar demais.
     */
    await avisarVarios(gestao, 'viagem_sem_motorista', {
      viagem: `#${viagem.id}`,
      destino: viagem.destino,
      data_saida: quando,
      placa: viagem.placa,
      solicitacao: viagem.solicitacao || 'sem solicitação vinculada'
    });
    acoes++;
  }

  /*
   * RF057 - devolução do veículo ao fim da manutenção.
   *
   * A liberação só acontece se o veículo ainda estiver como MANUTENCAO: se
   * alguém já o reservou ou o tirou da frota nesse meio-tempo, a decisão da
   * pessoa prevalece sobre a da rotina.
   */
  for (const manutencao of await Manutencao.aguardandoLiberacao()) {
    const liberou = await Veiculo.definirSituacao(manutencao.veiculo_id, 'DISPONIVEL', 'MANUTENCAO');
    if (!liberou) continue;

    await Manutencao.concluir(manutencao.id);
    await Notificacao.enviarVarios(gestores, 'Veículo liberado da manutenção',
      `O veículo ${manutencao.placa} voltou a ficar disponível: a previsão de retorno `
      + `(${manutencao.previsao_retorno}) foi atingida.`);
    acoes++;
  }

  // RF058 - resumo diário dos alertas de nível alto
  const tituloResumo = 'Resumo de alertas do sistema';
  if (!(await Notificacao.jaEnviadaHoje(tituloResumo, 'alerta'))) {
    const criticos = (await gerarAlertas()).filter((a) => a.nivel === 'ALTO');
    if (criticos.length) {
      const hoje = new Date().toISOString().slice(0, 10);
      const resumo = `${criticos.length} alerta(s) de nível alto em ${hoje}: `
        + criticos.slice(0, 5).map((a) => a.mensagem).join(' | ');
      await Notificacao.enviarVarios(gestores, tituloResumo, resumo);
      await avisarVarios(gestores, 'alerta_gestao', {
        titulo: 'resumo de alertas', mensagem: resumo
      });
      acoes++;
    }
  }

  /* RF060 - entrega o que está na fila dos canais externos. */
  acoes += await despacharExternos(gestores);

  if (acoes) {
    await Auditoria.registrar({
      usuarioNome: 'Sistema', perfil: 'SISTEMA',
      acao: 'ROTINA_AUTOMATICA', entidade: 'Sistema', detalhes: `${acoes} acao(oes)`
    });
  }
  return acoes;
}

/**
 * RF060 - tenta entregar as mensagens pendentes nos canais externos.
 *
 * O envio não acontece no momento em que a notificação é criada, e sim aqui,
 * por dois motivos. O primeiro é que a entrega depende de rede: uma viagem
 * não pode deixar de ser agendada porque o servidor de e-mail está fora do
 * ar. O segundo é a retentativa — uma falha momentânea some sozinha no ciclo
 * seguinte, sem ninguém precisar refazer a operação.
 *
 * A falha definitiva vira aviso para a Coordenação, que é o que o critério
 * pede ao dizer que falhas geram alertas. O aviso vai pelo canal interno, de
 * propósito: anunciar que o e-mail falhou mandando um e-mail não resolveria.
 */
async function despacharExternos(gestores) {
  if (!telegramConfigurado() && !emailConfigurado()) return 0;

  const pendentes = await Notificacao.pendentesDeEnvio(LIMITE_TENTATIVAS);
  if (!pendentes.length) return 0;

  let entregues = 0;
  const falharam = [];

  for (const item of pendentes) {
    const resultado = item.canal === 'TELEGRAM'
      ? await enviarTelegram(item.destino, `${item.titulo}\n\n${item.mensagem}`)
      : await enviarEmail(item.destino, item.titulo, item.mensagem);

    const status = await Notificacao.registrarTentativa(item.id, {
      ok: resultado.ok, erro: resultado.erro, limiteTentativas: LIMITE_TENTATIVAS
    });

    if (resultado.ok) entregues += 1;
    else if (status === 'FALHA') falharam.push({ ...item, erro: resultado.erro });
  }

  if (falharam.length) {
    const detalhe = falharam.slice(0, 3)
      .map((f) => `${f.canal} para ${f.destino || 'destino não informado'}: ${f.erro}`)
      .join(' | ');
    await Notificacao.enviarVarios(gestores, 'ALERTA: falha no envio de notificações',
      `${falharam.length} mensagem(ns) não puderam ser entregues após `
      + `${LIMITE_TENTATIVAS} tentativas. ${detalhe}`);
  }

  return entregues + falharam.length;
}

/** Agenda a execução periódica das rotinas. */
export function agendarRotinas(intervaloMinutos = 5) {
  const executar = () =>
    executarRotinas().catch((erro) => console.error('[sistema] rotina falhou:', erro.message));
  executar();
  setInterval(executar, intervaloMinutos * 60 * 1000);
}
