/**
 * Controller da viagem: o que acontece depois que a solicitação é aprovada.
 *
 * Concentra o ciclo de vida completo — agendar com veículo e motorista,
 * registrar as três etapas de execução (chegada, início e fim), anotar
 * ocorrências e trechos percorridos, cancelar, reemitir o token de
 * confirmação e tratar o não recolhimento.
 *
 * Duas regras moram aqui porque atravessam mais de um model e não cabem em
 * nenhum isoladamente: a coerência da janela de tempo, que impede retorno
 * anterior à saída e sobreposição de agenda para o mesmo veículo ou
 * motorista (RF031), e a transição entre etapas, que só admite a ordem
 * chegada, início e fim — sem ela, uma viagem poderia ser encerrada antes
 * de começar e a quilometragem sairia negativa.
 *
 * A confirmação de presença do passageiro não está aqui: ela é pública, por
 * token, e vive no PublicoController, porque quem a usa não tem conta no
 * sistema e não passa pelo middleware de autenticação.
 */
import { Viagem, Ocorrencia, TrechoViagem } from '../models/Viagem.js';
import { Solicitacao } from '../models/Solicitacao.js';
import { Veiculo } from '../models/Frota.js';
import { Usuario } from '../models/Usuario.js';
import { Auditoria, Notificacao } from '../models/Sistema.js';
import { PERFIS_GESTAO, PERFIS_TOTAIS } from '../middlewares/autenticacao.js';
import { gerarToken, paraDataHora } from '../utils/apoio.js';
import { erroValidacao, erroProibido, erroNaoEncontrado, erroConflito } from '../utils/ErroApp.js';
import { avisarUsuario } from '../services/Avisos.js';

const ehGestao = (usuario) => PERFIS_GESTAO.includes(usuario.perfil);

async function auditar(req, acao, id, detalhes) {
  await Auditoria.registrar({
    usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
    acao, entidade: 'Viagem', entidadeId: id, detalhes
  });
}

/**
 * Coerência da janela da viagem (RF031).
 *
 * A checagem de conflito compara intervalos e, com o retorno anterior à saída,
 * o intervalo fica vazio: nenhuma sobreposição é encontrada e a reserva passa.
 * Por isso a ordem das datas é conferida antes, e não depois.
 */
function validarJanela(saida, retorno) {
  if (!saida || !retorno) return;
  /* O formulário envia texto; o banco devolve Date. Os dois chegam aqui. */
  const comoData = (valor) => (valor instanceof Date
    ? valor
    : new Date(String(valor).replace(' ', 'T')));
  const inicio = comoData(saida);
  const fim = comoData(retorno);
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime())) {
    throw erroValidacao('Data de saída ou de retorno inválida');
  }
  if (fim <= inicio) {
    throw erroValidacao('A data de retorno deve ser posterior à data de saída');
  }
}

/**
 * RF049 - normaliza a posição enviada pelo navegador.
 *
 * Chega como { latitude, longitude, precisao } ou como o motivo de não ter
 * vindo. A posição não é obrigatória de propósito: a garagem pode estar sem
 * sinal e o motorista não pode ficar impedido de iniciar a viagem por causa
 * disso. Quando falta, o motivo é gravado no lugar das coordenadas, de modo
 * que a ausência fique explicada no registro em vez de virar um campo vazio
 * que ninguém sabe interpretar.
 */
function normalizarLocal(bruto) {
  if (!bruto) return null;

  if (typeof bruto === 'string') return bruto.slice(0, 120);

  const lat = Number(bruto.latitude);
  const lon = Number(bruto.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  const precisao = Number(bruto.precisao);
  const sufixo = Number.isFinite(precisao) ? `,${Math.round(precisao)}` : '';
  return `${lat.toFixed(6)},${lon.toFixed(6)}${sufixo}`;
}

/** Etapas do ciclo operacional da viagem (RF049). */
const CICLO = {
  chegada: { campo: 'chegada_em', origens: ['AGENDADA'], destino: 'AGENDADA', rotulo: 'Chegada ao embarque' },
  inicio: { campo: 'inicio_em', origens: ['AGENDADA'], destino: 'EM_ANDAMENTO', rotulo: 'Início da viagem' },
  fim: { campo: 'fim_em', origens: ['EM_ANDAMENTO'], destino: 'CONCLUIDA', rotulo: 'Fim da viagem' }
};

/** Controller das viagens e reservas (RF011, RF012, RF031 a RF035, RF049 a RF051). */
export const ViagemController = {
  /**
   * RF011 - agenda de viagens.
   *
   * O Motorista só enxerga as próprias viagens e o Solicitante só as que
   * nasceram das suas solicitações; para eles os filtros de pessoa são
   * ignorados. A Coordenação e a Administração filtram por qualquer um.
   */
  async listar(req, res) {
    const filtros = {
      status: req.query.status,
      veiculoId: req.query.veiculo_id,
      de: req.query.de,
      ate: req.query.ate,
      busca: req.query.busca,
      pagina: req.query.pagina,
      porPagina: req.query.por_pagina
    };
    if (req.usuario.perfil === 'MOTORISTA') filtros.motoristaId = req.usuario.id;
    else if (req.usuario.perfil === 'SOLICITANTE') filtros.solicitanteId = req.usuario.id;
    else {
      if (req.query.motorista_id) filtros.motoristaId = req.query.motorista_id;
      if (req.query.solicitante_id) filtros.solicitanteId = req.query.solicitante_id;
    }

    res.json(await Viagem.listarDetalhado(filtros));
  },

  /** Veículos, motoristas e solicitantes que aparecem na agenda (RF011). */
  async opcoes(req, res) {
    res.json(await Viagem.opcoesDeFiltro());
  },

  async mostrar(req, res) {
    const viagem = await Viagem.buscarCompleta(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    res.json(viagem);
  },

  /** RF031 / RF033 - reserva de veículo, com checagem de conflito e lotação. */
  async criar(req, res) {
    const corpo = req.body || {};
    if (!corpo.veiculo_id || !corpo.data_saida || !corpo.destino) {
      throw erroValidacao('Veículo, data de saída e destino são obrigatórios');
    }

    /*
     * RF031 - o motorista é opcional no agendamento.
     *
     * Vazio significa "a definir", e a escala fica para a Coordenação ou a
     * Administração. O campo deixou de ser obrigatório porque exigi-lo na
     * hora do agendamento, quando ninguém está livre no período, levava ao
     * contorno de escalar um motorista qualquer e trocar depois — o que avisa
     * a pessoa errada, ocupa a agenda dela e deixa no histórico uma troca que
     * não aconteceu.
     *
     * A normalização para null é necessária: a tela envia string vazia, e o
     * banco a converteria em 0, que não existe como usuário e quebraria a
     * chave estrangeira com erro de banco em vez de mensagem de tela.
     */
    const motoristaId = Number(corpo.motorista_id) || null;

    const saida = paraDataHora(corpo.data_saida);
    const retorno = paraDataHora(corpo.data_retorno);
    validarJanela(saida, retorno);

    /*
     * RF014 / RF015 - indisponibilidade do motorista e do veículo impede a
     * reserva. Sem motorista definido, só o veículo é conferido; a
     * disponibilidade de quem ainda não foi escalado será verificada no
     * momento da escala.
     *
     * Estas conferências vêm antes da reserva, e não dentro da transação,
     * porque tratam de dados que não mudam entre uma requisição e outra:
     * validade de CNH, afastamento declarado, situação do veículo. Mantê-las
     * fora deixa a transação curta, e transação curta prende menos gente na
     * fila do mesmo veículo.
     */
    if (motoristaId) {
      const impedidoMotorista = await Usuario.impedimento(motoristaId, saida, retorno);
      if (impedidoMotorista) throw erroConflito(impedidoMotorista);
    }
    const impedidoVeiculo = await Veiculo.impedimento(corpo.veiculo_id, saida, retorno);
    if (impedidoVeiculo) throw erroConflito(impedidoVeiculo);

    if (corpo.solicitacao_id) {
      const solicitacao = await Solicitacao.buscarPorId(corpo.solicitacao_id);
      const veiculo = await Veiculo.buscarPorId(corpo.veiculo_id);
      if (solicitacao && veiculo && solicitacao.qtd_passageiros > veiculo.capacidade) {
        throw erroValidacao(
          `Lotação excedida: ${solicitacao.qtd_passageiros} passageiros para capacidade de ${veiculo.capacidade}`);
      }
    }

    /*
     * RF031 - a conferência de conflito e a gravação acontecem juntas.
     *
     * A checagem não fica mais aqui: ela foi para dentro da transação, em
     * Viagem.criarSemConflito, porque conferir num passo e gravar no
     * seguinte permitia que duas reservas simultâneas passassem as duas. A
     * verificação mediu 114 reservas indevidas em 18 rodadas antes desta
     * mudança; o teste está em verificacoes/rf031-concorrencia.js.
     */
    const token = gerarToken(20);
    const reserva = await Viagem.criarSemConflito({
      veiculoId: corpo.veiculo_id,
      motoristaId,
      inicio: saida,
      fim: retorno,
      dados: {
        solicitacao_id: corpo.solicitacao_id || null,
        veiculo_id: corpo.veiculo_id,
        motorista_id: motoristaId,
        data_saida: saida,
        data_retorno: retorno,
        destino: corpo.destino,
        itinerario: corpo.itinerario,
        ponto_embarque: corpo.ponto_embarque,
        token,
        nao_previsto: corpo.nao_previsto ? 1 : 0,
        justificativa: corpo.justificativa,
        /* RF033 - o deslocamento sem reserva nasce aguardando aprovação posterior. */
        aprovacao: corpo.nao_previsto ? 'PENDENTE' : null
      }
    });

    if (reserva.conflito) {
      throw erroConflito(
        `Conflito de horário com a viagem #${reserva.conflito.id} (${reserva.conflito.destino})`);
    }
    const id = reserva.id;

    if (corpo.nao_previsto) {
      const administradores = await Usuario.idsPorPerfis(PERFIS_TOTAIS);
      await Notificacao.enviarVarios(administradores, 'Deslocamento não previsto registrado',
        `Viagem #${id} para ${corpo.destino} aguarda aprovação.`);
    }

    if (corpo.solicitacao_id) {
      await Solicitacao.alterarStatus(corpo.solicitacao_id, 'AGENDADA');
      const solicitacao = await Solicitacao.buscarPorId(corpo.solicitacao_id);
      await Solicitacao.registrarHistorico(corpo.solicitacao_id, req.usuario.id, 'AGENDADA', `Viagem #${id} agendada`);
      await Notificacao.enviar(solicitacao.solicitante_id, 'Viagem agendada',
        `${solicitacao.numero} foi agendada para ${corpo.data_saida}.`);
    }

    /*
     * RF031 / RF060 - o motorista só é avisado se existir.
     *
     * Sem escala não há quem avisar, e a pendência é cobrada da gestão pela
     * rotina do sistema, não aqui: avisar no agendamento seria cobrar antes
     * de haver atraso, já que definir depois é uso previsto e não falha.
     */
    if (motoristaId) {
      await Notificacao.enviar(motoristaId, 'Nova viagem atribuída',
        `Destino: ${corpo.destino} - Saída: ${corpo.data_saida}`);

      /*
       * RF060 - o motorista é avisado no celular de que foi escalado.
       *
       * A escala costuma mudar perto da data, e o motorista nem sempre está
       * diante do sistema. A placa vai no aviso porque é o que ele precisa
       * saber antes de chegar à garagem.
       */
      const veiculoEscalado = await Veiculo.buscarPorId(corpo.veiculo_id);
      await avisarUsuario(motoristaId, 'viagem_agendada', {
        destino: corpo.destino,
        data_saida: corpo.data_saida,
        ponto_embarque: corpo.ponto_embarque || 'a combinar',
        placa: veiculoEscalado?.placa || ''
      });
    } else {
      /*
       * A gestão fica sabendo na hora de que há escala a fazer. A cobrança da
       * rotina só começa dentro da janela de antecedência, e uma viagem
       * marcada com semanas de folga ficaria invisível até lá.
       */
      await Notificacao.enviarVarios(await Usuario.idsPorPerfis(PERFIS_GESTAO),
        'Viagem agendada sem motorista',
        `Viagem #${id} para ${corpo.destino}, em ${corpo.data_saida}, aguarda definição de motorista.`);
    }


    await auditar(req, 'CRIAR', id, corpo);

    res.status(201).json({ id, token });
  },

  /**
   * RF012 - edição da viagem preservando o histórico.
   *
   * Só a viagem agendada pode ser editada: depois que o motorista confirma a
   * chegada, os dados passam a fazer parte do registro operacional. As mesmas
   * checagens da criação valem aqui — conflito de agenda e lotação.
   */
  async atualizar(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');

    if (viagem.status !== 'AGENDADA') {
      throw erroConflito(
        `Só é possível editar uma viagem agendada. Esta está como ${viagem.status}.`);
    }

    const corpo = req.body || {};
    const veiculoId = corpo.veiculo_id || viagem.veiculo_id;
    const saida = paraDataHora(corpo.data_saida) || viagem.data_saida;
    const retorno = 'data_retorno' in corpo
      ? paraDataHora(corpo.data_retorno)
      : viagem.data_retorno;
    validarJanela(saida, retorno);

    /*
     * RF031 - o motorista pode ser definido, trocado ou retirado nesta edição.
     *
     * A distinção entre "o campo não veio" e "o campo veio vazio" é o que
     * permite as três coisas. A forma anterior, `corpo.motorista_id ||
     * viagem.motorista_id`, trata as duas como a mesma: vazio cai no valor
     * antigo, e devolver a viagem ao estado "a definir" se tornaria
     * impossível — justamente a operação que a Coordenação precisa quando o
     * motorista escalado fica indisponível e não há substituto imediato.
     */
    const motoristaId = 'motorista_id' in corpo
      ? (Number(corpo.motorista_id) || null)
      : viagem.motorista_id;

    /* RF014 / RF015 - vale também ao remanejar: motorista e veículo precisam estar livres. */
    const retornoNovo = paraDataHora(corpo.data_retorno) ?? viagem.data_retorno;
    if (motoristaId) {
      const impedidoMotorista = await Usuario.impedimento(motoristaId, saida, retornoNovo);
      if (impedidoMotorista) throw erroConflito(impedidoMotorista);
    }
    const impedidoVeiculo = await Veiculo.impedimento(veiculoId, saida, retornoNovo);
    if (impedidoVeiculo) throw erroConflito(impedidoVeiculo);

    if (viagem.solicitacao_id) {
      const solicitacao = await Solicitacao.buscarPorId(viagem.solicitacao_id);
      const veiculo = await Veiculo.buscarPorId(veiculoId);
      if (solicitacao && veiculo && solicitacao.qtd_passageiros > veiculo.capacidade) {
        throw erroValidacao(
          `Lotação excedida: ${solicitacao.qtd_passageiros} passageiros para capacidade de ${veiculo.capacidade}`);
      }
    }

    const dados = { ...corpo };
    if ('data_saida' in corpo) dados.data_saida = paraDataHora(corpo.data_saida);
    if ('data_retorno' in corpo) dados.data_retorno = paraDataHora(corpo.data_retorno);
    /* O valor normalizado acima é o que vai ao banco: a tela manda string vazia. */
    if ('motorista_id' in corpo) dados.motorista_id = motoristaId;

    /* RF031 - conferir o conflito e gravar na mesma transação, como na criação. */
    const alteracao = await Viagem.atualizarSemConflito({
      id: viagem.id, veiculoId, motoristaId, inicio: saida, fim: retorno, dados
    });
    if (alteracao.conflito) {
      throw erroConflito(
        `Conflito de horário com a viagem #${alteracao.conflito.id} (${alteracao.conflito.destino})`);
    }
    await auditar(req, 'EDITAR', viagem.id, { antes: viagem, depois: corpo });

    if (viagem.solicitacao_id) {
      await Solicitacao.registrarHistorico(viagem.solicitacao_id, req.usuario.id,
        'VIAGEM_ALTERADA', 'Dados da viagem alterados');
    }

    /*
     * RF060 - a mudança também vai ao celular de quem ela afeta.
     *
     * O remanejamento atinge dois motoristas, e cada um precisa de uma
     * informação diferente: quem saiu tem de parar de contar com a viagem,
     * e quem entrou tem de saber os dados dela. Mandar o mesmo texto para
     * os dois deixaria um deles com a mensagem errada.
     */
    const veiculoAtual = await Veiculo.buscarPorId(veiculoId);
    const dadosViagem = {
      destino: corpo.destino || viagem.destino,
      data_saida: saida,
      ponto_embarque: corpo.ponto_embarque || viagem.ponto_embarque || 'a combinar',
      placa: veiculoAtual?.placa || ''
    };

    /*
     * RF031 - cada lado do remanejamento só é avisado se existir.
     *
     * São quatro situações, e não duas: trocou de motorista, ganhou motorista
     * que não tinha, perdeu o que tinha, ou só mudaram outros dados. Os dois
     * casos do meio são os novos, e tratá-los como troca enviaria aviso a um
     * identificador nulo.
     */
    if (motoristaId !== viagem.motorista_id) {
      if (viagem.motorista_id) {
        await Notificacao.enviar(viagem.motorista_id, 'Viagem remanejada',
          `A viagem #${viagem.id} passou para outro motorista.`);
        await avisarUsuario(viagem.motorista_id, 'viagem_alterada', {
          ...dadosViagem,
          resumo: motoristaId
            ? 'Esta viagem passou para outro motorista. Você não precisa mais comparecer.'
            : 'Você saiu da escala desta viagem. Um motorista ainda será definido.'
        });
      }

      if (motoristaId) {
        await Notificacao.enviar(motoristaId, 'Nova viagem atribuída',
          `Destino: ${corpo.destino || viagem.destino}`);
        await avisarUsuario(motoristaId, 'viagem_agendada', dadosViagem);
      } else {
        /* Voltou a ficar sem escala: a pendência é da gestão de novo. */
        await Notificacao.enviarVarios(await Usuario.idsPorPerfis(PERFIS_GESTAO),
          'Viagem sem motorista definido',
          `A viagem #${viagem.id} voltou a ficar sem motorista e aguarda nova escala.`);
      }
    } else if (motoristaId) {
      await Notificacao.enviar(motoristaId, 'Viagem alterada',
        `A viagem #${viagem.id} foi atualizada.`);
      await avisarUsuario(motoristaId, 'viagem_alterada', {
        ...dadosViagem,
        resumo: 'Os dados desta viagem foram alterados.'
      });
    }


    res.json({ ok: true });
  },

  /**
   * RF031 - define o motorista de uma viagem agendada sem ele.
   *
   * É a outra metade do agendamento com motorista a definir: a Coordenação
   * marca a viagem primeiro, com o veículo e a data, e escala quando souber
   * quem estará livre.
   *
   * As mesmas checagens do agendamento valem aqui, e por um motivo prático: o
   * tempo entre marcar e escalar é justamente quando a agenda do motorista
   * muda. Verificar só no agendamento deixaria passar a férias pedida na
   * semana seguinte.
   */
  async definirMotorista(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');

    if (viagem.status !== 'AGENDADA') {
      throw erroConflito(
        `Só é possível escalar motorista em viagem agendada. Esta está como ${viagem.status}.`);
    }

    const motoristaId = Number(req.body?.motorista_id) || null;
    if (!motoristaId) throw erroValidacao('Informe o motorista.');

    const motorista = await Usuario.buscarPorId(motoristaId);
    if (!motorista || !motorista.ativo) throw erroValidacao('Motorista não encontrado ou inativo.');
    if (motorista.perfil !== 'MOTORISTA') {
      throw erroValidacao(`${motorista.nome} não tem perfil de motorista.`);
    }

    const impedido = await Usuario.impedimento(motoristaId, viagem.data_saida, viagem.data_retorno);
    if (impedido) throw erroConflito(impedido);

    /*
     * RF031 - a escala tem a mesma corrida da criação, e a mesma correção.
     *
     * Duas pessoas escalando o mesmo motorista ao mesmo tempo, para viagens
     * diferentes no mesmo horário, liam a agenda dele vazia e gravavam as
     * duas. Na verificação, seis de seis rodadas deixaram o motorista em duas
     * viagens simultâneas.
     */
    const anterior = viagem.motorista_id;
    const escala = await Viagem.atualizarSemConflito({
      id: viagem.id,
      veiculoId: viagem.veiculo_id,
      motoristaId,
      inicio: viagem.data_saida,
      fim: viagem.data_retorno,
      dados: { motorista_id: motoristaId }
    });
    if (escala.conflito) {
      throw erroConflito(
        `${motorista.nome} já tem a viagem #${escala.conflito.id} `
        + `(${escala.conflito.destino}) nesse horário.`);
    }

    await auditar(req, 'ESCALAR', viagem.id, { de: anterior, para: motoristaId });

    const veiculo = await Veiculo.buscarPorId(viagem.veiculo_id);
    const dadosViagem = {
      destino: viagem.destino,
      data_saida: viagem.data_saida,
      ponto_embarque: viagem.ponto_embarque || 'a combinar',
      placa: veiculo?.placa || ''
    };

    /*
     * Quem saiu da escala é avisado antes de quem entrou.
     *
     * Esta rota também serve para trocar o motorista de uma viagem que já
     * tinha um, e nesse caso a ordem importa: a pessoa que perdeu a viagem
     * precisa saber disso o quanto antes, porque pode ter reservado o dia.
     */
    if (anterior && anterior !== motoristaId) {
      await Notificacao.enviar(anterior, 'Viagem remanejada',
        `A viagem #${viagem.id} passou para outro motorista.`);
      await avisarUsuario(anterior, 'viagem_alterada', {
        ...dadosViagem,
        resumo: 'Esta viagem passou para outro motorista. Você não precisa mais comparecer.'
      });
    }

    await Notificacao.enviar(motoristaId, 'Nova viagem atribuída',
      `Destino: ${viagem.destino} - Saída: ${viagem.data_saida}`);
    await avisarUsuario(motoristaId, 'viagem_agendada', dadosViagem);

    if (viagem.solicitacao_id) {
      await Solicitacao.registrarHistorico(viagem.solicitacao_id, req.usuario.id,
        'VIAGEM_ALTERADA', `Motorista definido: ${motorista.nome}`);
    }

    res.json({ ok: true, motorista: motorista.nome });
  },

  /**
   * RF031 - as viagens agendadas que ainda não têm motorista.
   *
   * Alimenta o aviso de pendência na tela da gestão. Sem ela, a escala
   * pendente só apareceria a quem percorresse a agenda procurando, e a
   * cobrança dependeria inteiramente do e-mail chegar.
   */
  async pendentesDeMotorista(req, res) {
    res.json(await Viagem.semMotorista());
  },

  /** RF012 - cancelamento com justificativa obrigatória. */
  async cancelar(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');

    const justificativa = (req.body?.justificativa || '').trim();
    if (!justificativa) throw erroValidacao('Justificativa é obrigatória');

    await Viagem.cancelar(viagem.id, justificativa);

    /*
     * RF060 - cancelamento é o aviso que mais precisa chegar ao celular.
     *
     * Os outros avisos podem esperar alguém abrir o sistema; este não. Sem
     * ele, o motorista sai de casa e vai até a garagem para uma viagem que
     * não existe mais, e o solicitante espera por um carro que não vem.
     */
    const dadosCancelamento = {
      destino: viagem.destino,
      data_saida: viagem.data_saida,
      justificativa
    };

    if (viagem.solicitacao_id) {
      await Solicitacao.alterarStatus(viagem.solicitacao_id, 'APROVADA');
      const solicitacao = await Solicitacao.buscarPorId(viagem.solicitacao_id);
      await Solicitacao.registrarHistorico(viagem.solicitacao_id, req.usuario.id, 'VIAGEM_CANCELADA', justificativa);
      await Notificacao.enviar(solicitacao.solicitante_id, 'Viagem cancelada',
        `${solicitacao.numero}: ${justificativa}`);
      await avisarUsuario(solicitacao.solicitante_id, 'viagem_cancelada', dadosCancelamento);
    }
    /* RF031 - só há motorista a avisar se a escala tiver sido feita. */
    if (viagem.motorista_id) {
      await Notificacao.enviar(viagem.motorista_id, 'Viagem cancelada',
        `A viagem #${viagem.id} foi cancelada: ${justificativa}`);
      await avisarUsuario(viagem.motorista_id, 'viagem_cancelada', dadosCancelamento);
    }


    await auditar(req, 'CANCELAR', viagem.id, justificativa);

    res.json({ ok: true });
  },

  /**
   * RF049 / RF050 - confirmação das etapas pelo motorista.
   * A sequência é obrigatória e a quilometragem exige foto do odômetro.
   */
  async confirmarEtapa(req, res) {
    const etapa = req.params.etapa;
    const configuracao = CICLO[etapa];
    if (!configuracao) throw erroValidacao('Etapa inválida');

    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');

    /*
     * RF031 - sem motorista definido, nenhuma etapa pode ser confirmada.
     *
     * A checagem vem antes da de permissão de propósito. A gestão passa no
     * teste seguinte — ela pode confirmar etapa em nome do motorista — e, sem
     * esta barreira, registraria chegada e início numa viagem que ninguém foi
     * escalado para fazer. O ciclo operacional atribui quilometragem e
     * responsabilidade a uma pessoa, e aqui não há pessoa.
     */
    if (!viagem.motorista_id) {
      throw erroConflito(
        'Esta viagem ainda não tem motorista definido. Defina a escala antes de iniciar o ciclo.');
    }

    if (viagem.motorista_id !== req.usuario.id && !ehGestao(req.usuario)) throw erroProibido();
    if (!configuracao.origens.includes(viagem.status)) {
      throw erroConflito(`Ação inválida para viagem em status ${viagem.status}`);
    }
    if (etapa === 'inicio' && !viagem.chegada_em) {
      throw erroConflito('Confirme a chegada ao local de embarque primeiro');
    }

    const km = req.body?.km !== undefined ? Number(req.body.km) : null;
    const foto = req.body?.foto || null;

    if (etapa === 'inicio') {
      if (!Number.isFinite(km)) throw erroValidacao('Informe a quilometragem inicial');
      if (!foto) throw erroValidacao('Anexe a foto do odômetro');
      await Viagem.registrarKmInicial(viagem.id, km, foto);
    }

    if (etapa === 'fim') {
      if (!Number.isFinite(km)) throw erroValidacao('Informe a quilometragem final');
      if (km < viagem.km_inicial) {
        throw erroValidacao(`A KM final deve ser maior ou igual a ${viagem.km_inicial}`);
      }
      if (!foto) throw erroValidacao('Anexe a foto do odômetro');
      await Viagem.registrarKmFinal(viagem.id, km, foto);

      /*
       * RF032 - o retorno fecha o roteiro percorrido.
       *
       * O motorista registra as paradas durante a viagem; o encerramento
       * acrescenta o trecho de retorno com a leitura final do odômetro. Assim
       * toda viagem encerrada tem ao menos um trecho, mesmo quando foi direta,
       * sem obrigar o motorista a digitar o óbvio antes de encerrar.
       */
      const ultimo = await TrechoViagem.ultimo(viagem.id);
      if (!ultimo || ultimo.km !== km) {
        await TrechoViagem.registrar(viagem.id, {
          destino: ultimo ? 'Retorno à garagem' : viagem.destino,
          km,
          observacao: 'Registrado no encerramento da viagem',
          automatico: 1
        });
      }

      const veiculo = await Veiculo.buscarPorId(viagem.veiculo_id);
      if (km > veiculo.km_atual) {
        await Veiculo.atualizarQuilometragem(veiculo.id, veiculo.km_atual, km, req.usuario.id);
      }
    }

    const local = normalizarLocal(req.body?.local);
    await Viagem.registrarEtapa(viagem.id, configuracao.campo, configuracao.destino, local);
    await auditar(req, `CONFIRMAR_${etapa.toUpperCase()}`, viagem.id,
      `${configuracao.rotulo} — ${local || 'sem localização'}`);

    if (viagem.solicitacao_id) {
      await Solicitacao.registrarHistorico(viagem.solicitacao_id, req.usuario.id,
        configuracao.rotulo.toUpperCase());
      const solicitacao = await Solicitacao.buscarPorId(viagem.solicitacao_id);
      await Notificacao.enviar(solicitacao.solicitante_id, configuracao.rotulo,
        `Viagem ${solicitacao.numero}: ${configuracao.rotulo.toLowerCase()} confirmado.`);
      if (etapa === 'fim') await Solicitacao.alterarStatus(viagem.solicitacao_id, 'CONCLUIDA');
    }

    res.json({ ok: true });
  },

  /** RF034 - registro manual de não recolhimento do veículo. */
  async registrarNaoRecolhimento(req, res) {
    const justificativa = (req.body?.justificativa || '').trim();
    if (!justificativa) throw erroValidacao('Justificativa é obrigatória');

    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');

    await Viagem.marcarNaoRecolhido(viagem.id, justificativa);
    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, 'ALERTA: veículo não recolhido',
      `Viagem #${viagem.id}: ${justificativa}`);
    await auditar(req, 'NAO_RECOLHIMENTO', viagem.id, justificativa);

    res.json({ ok: true });
  },

  /** RF035 - reemissão do link/QR Code de confirmação. */
  async reemitirToken(req, res) {
    const token = gerarToken(20);
    await Viagem.trocarToken(req.params.id, token);
    await auditar(req, 'REEMITIR_TOKEN', Number(req.params.id));
    res.json({ token });
  },

  /** RF051 - registro de ocorrências durante a viagem. */
  async registrarOcorrencia(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    if (viagem.motorista_id !== req.usuario.id && !ehGestao(req.usuario)) throw erroProibido();

    const { descricao, severidade, anexo } = req.body || {};
    if (!descricao) throw erroValidacao('Descrição é obrigatória');

    const id = await Ocorrencia.criar({
      viagem_id: viagem.id, usuario_id: req.usuario.id,
      descricao, severidade: severidade || 'BAIXA', anexo: anexo || null
    });

    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, `Ocorrência (${severidade || 'BAIXA'})`,
      `Viagem #${viagem.id}: ${descricao}`);
    await auditar(req, 'REGISTRAR_OCORRENCIA', viagem.id, descricao);

    res.status(201).json({ id });
  },

  async listarOcorrencias(req, res) {
    res.json(await Ocorrencia.listarDetalhado());
  },

  /**
   * RF033 - aprovação posterior do deslocamento não previsto.
   *
   * Quem registra o deslocamento é a coordenação; quem aprova é o perfil
   * administrativo, que no documento de requisitos é o responsável pela
   * supervisão da própria coordenação (item 5.2.5). Por isso a aprovação não
   * cabe a quem registrou.
   *
   * A decisão é posterior e independe do andamento da viagem: um deslocamento
   * de emergência acontece primeiro e é justificado depois, que é exatamente o
   * caso previsto no requisito.
   */
  async decidirDeslocamento(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    if (!viagem.nao_previsto) {
      throw erroConflito('Esta viagem nasceu de uma solicitação já aprovada e não passa por esta etapa');
    }
    if (viagem.aprovacao && viagem.aprovacao !== 'PENDENTE') {
      throw erroConflito(`O deslocamento já foi ${viagem.aprovacao.toLowerCase()}`);
    }

    const aprovar = req.body?.aprovar === true;
    const parecer = (req.body?.parecer || '').trim();
    if (!aprovar && !parecer) throw erroValidacao('Informe o motivo da recusa');

    await Viagem.decidirDeslocamento(viagem.id, {
      aprovacao: aprovar ? 'APROVADO' : 'RECUSADO',
      usuarioId: req.usuario.id,
      parecer
    });

    const rotulo = aprovar ? 'aprovado' : 'recusado';
    await auditar(req, aprovar ? 'APROVAR_DESLOCAMENTO' : 'RECUSAR_DESLOCAMENTO', viagem.id, parecer);

    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios([...gestores, viagem.motorista_id],
      `Deslocamento não previsto ${rotulo}`,
      `Viagem #${viagem.id} para ${viagem.destino}: deslocamento ${rotulo}.${parecer ? ` ${parecer}` : ''}`);

    res.json({ ok: true, aprovacao: aprovar ? 'APROVADO' : 'RECUSADO' });
  },

  /** Deslocamentos não previstos que ainda aguardam decisão. */
  async deslocamentosPendentes(req, res) {
    res.json(await Viagem.deslocamentosPendentes());
  },

  /* ---------- RF032: trechos percorridos ---------- */

  async listarTrechos(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    res.json(await TrechoViagem.listarDaViagem(viagem.id));
  },

  async registrarTrecho(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    if (viagem.motorista_id !== req.usuario.id && !ehGestao(req.usuario)) throw erroProibido();
    if (viagem.status !== 'EM_ANDAMENTO') {
      throw erroConflito('Só é possível registrar trechos enquanto a viagem está em andamento');
    }

    const { destino, observacao } = req.body || {};
    if (!destino || !String(destino).trim()) throw erroValidacao('Informe o destino do trecho');

    let km = null;
    if (req.body?.km !== undefined && req.body.km !== null && req.body.km !== '') {
      km = Number(req.body.km);
      if (!Number.isFinite(km)) throw erroValidacao('Quilometragem inválida');
      /* O odômetro não anda para trás: cada trecho parte da última leitura. */
      const ultimo = await TrechoViagem.ultimo(viagem.id);
      const minimo = ultimo?.km ?? viagem.km_inicial;
      if (minimo != null && km < minimo) {
        throw erroValidacao(`A quilometragem deve ser maior ou igual a ${minimo}`);
      }
    }

    const id = await TrechoViagem.registrar(viagem.id, { destino: String(destino).trim(), km, observacao });
    await auditar(req, 'REGISTRAR_TRECHO', viagem.id, `${destino}${km != null ? ` (${km} km)` : ''}`);
    res.status(201).json({ id });
  },

  async removerTrecho(req, res) {
    const viagem = await Viagem.buscarPorId(req.params.id);
    if (!viagem) throw erroNaoEncontrado('Viagem não encontrada');
    if (viagem.motorista_id !== req.usuario.id && !ehGestao(req.usuario)) throw erroProibido();
    if (viagem.status !== 'EM_ANDAMENTO') {
      throw erroConflito('A viagem já foi encerrada: os trechos não podem mais ser alterados');
    }

    const trecho = await TrechoViagem.buscarPorId(req.params.trechoId);
    if (!trecho || trecho.viagem_id !== viagem.id) throw erroNaoEncontrado('Trecho não encontrado');

    await TrechoViagem.remover(trecho.id);
    await TrechoViagem.reordenar(viagem.id);
    await auditar(req, 'REMOVER_TRECHO', viagem.id, trecho.destino);
    res.json({ ok: true });
  }
};
