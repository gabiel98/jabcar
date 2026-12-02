import { Solicitacao, PassageiroFrequente } from '../models/Solicitacao.js';
import { Viagem } from '../models/Viagem.js';
import { Usuario } from '../models/Usuario.js';
import { Auditoria, Notificacao, Regra } from '../models/Sistema.js';
import { PERFIS_GESTAO } from '../middlewares/autenticacao.js';
import { paraDataHora } from '../utils/apoio.js';
import { validarAnexos } from '../utils/anexos.js';
import { validarCPF, validarTelefone } from '../utils/documentos.js';
import { Lugares } from '../services/Lugares.js';
import { avisarUsuario } from '../services/Avisos.js';
import { erroValidacao, erroProibido, erroNaoEncontrado, erroConflito } from '../utils/ErroApp.js';

const ehGestao = (usuario) => PERFIS_GESTAO.includes(usuario.perfil);

async function auditar(req, acao, id, detalhes) {
  await Auditoria.registrar({
    usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
    acao, entidade: 'Solicitacao', entidadeId: id, detalhes
  });
}

/**
 * Aplica automaticamente as regras configuradas pelo Administrador (RF059).
 * Lanca erro de validação quando a solicitação viola alguma delas.
 */
async function validarRegras({ dataSaida, quantidadePassageiros }) {
  const antecedencia = Number(await Regra.valor('antecedencia_minima_horas', '24'));
  const horasAteSaida = (new Date(dataSaida) - new Date()) / 3600000;
  if (horasAteSaida < antecedencia) {
    throw erroValidacao(`A solicitação deve ser feita com no mínimo ${antecedencia}h de antecedência`);
  }

  const inicio = await Regra.valor('horario_inicio', '05:00');
  const fim = await Regra.valor('horario_fim', '23:00');
  const hora = String(dataSaida).slice(11, 16);
  if (hora && (hora < inicio || hora > fim)) {
    throw erroValidacao(`Horário de saída permitido apenas entre ${inicio} e ${fim}`);
  }

  const lotacaoMaxima = Number(await Regra.valor('lotacao_maxima', '30'));
  if (quantidadePassageiros > lotacaoMaxima) {
    throw erroValidacao(`Lotação máxima permitida: ${lotacaoMaxima} passageiros`);
  }
}

/**
 * RNF003 - confere os documentos do passageiro antes de gravar.
 *
 * O CPF é opcional no cadastro, porque nem sempre se tem o documento de
 * todo mundo na hora de abrir a solicitação. Mas quando vem, precisa ser
 * um CPF de verdade: é por ele que o passageiro se identifica ao confirmar
 * presença pelo QR Code, e um número digitado errado só aparece no dia da
 * viagem, quando a confirmação não encontra ninguém.
 */
function conferirPassageiro(bruto) {
  const nome = String(bruto?.nome ?? '').trim();
  if (!nome) throw erroValidacao('Informe o nome do passageiro');

  const cpf = validarCPF(bruto?.cpf, { obrigatorio: false });
  if (!cpf.ok) throw erroValidacao(`${nome}: ${cpf.erro.toLowerCase()}`);

  const telefone = validarTelefone(bruto?.telefone);
  if (!telefone.ok) throw erroValidacao(`${nome}: ${telefone.erro.toLowerCase()}`);

  return { ...bruto, nome, cpf: cpf.valor, telefone: telefone.valor };
}

/** Controller das solicitações de veículo (RF013, RF044 a RF047). */
export const SolicitacaoController = {
  /**
   * RF030 - busca de endereços para preencher os campos de local.
   *
   * Devolve lista vazia quando o serviço externo não responde, e nunca erro:
   * o campo continua aceitando texto à mão, e um alerta sobre recurso
   * acessório só atrapalharia quem está no meio do preenchimento.
   */
  async buscarLugares(req, res) {
    res.json(await Lugares.buscar(req.query.q, 6));
  },

  async listar(req, res) {
    const filtros = {
      status: req.query.status,
      de: req.query.de,
      ate: req.query.ate,
      busca: req.query.busca,
      ordem: req.query.ordem,
      pagina: req.query.pagina,
      porPagina: req.query.por_pagina,
      /* O solicitante só enxerga os próprios pedidos; a gestão escolhe de quem ver. */
      solicitanteId: ehGestao(req.usuario) ? req.query.solicitante_id : req.usuario.id
    };
    res.json(await Solicitacao.listarDetalhado(filtros));
  },

  /** Solicitantes e situações que aparecem na lista, para montar os filtros. */
  async opcoes(req, res) {
    res.json(await Solicitacao.opcoesDeFiltro(
      ehGestao(req.usuario) ? null : req.usuario.id));
  },

  async mostrar(req, res) {
    const solicitacao = await Solicitacao.buscarCompleta(req.params.id);
    if (!solicitacao) throw erroNaoEncontrado('Solicitação não encontrada');
    if (!ehGestao(req.usuario) && solicitacao.solicitante_id !== req.usuario.id) throw erroProibido();
    res.json(solicitacao);
  },

  /** RF044 - cadastro da solicitação, com validação das regras vigentes. */
  async criar(req, res) {
    const corpo = req.body || {};
    if (!corpo.data_saida || !corpo.destino) throw erroValidacao('Data de saída e destino são obrigatórios');

    const passageiros = Array.isArray(corpo.passageiros) ? corpo.passageiros : [];

    /*
     * RF044 - a solicitação precisa de ao menos um passageiro.
     *
     * A tela já exigia, mas o servidor aceitava a lista vazia, e a diferença
     * aparecia em quem chamasse a API direto. Não é formalidade: sem
     * passageiro não há lista de embarque, ninguém tem o que confirmar pelo
     * QR Code (RF053) e a lotação deixa de ser verificável contra a
     * capacidade do veículo. Quem solicita para si mesmo entra como o
     * primeiro passageiro.
     */
    if (!passageiros.length) {
      throw erroValidacao(
        'Informe ao menos um passageiro. Se a viagem é para você, cadastre-se como passageiro.');
    }

    const quantidade = passageiros.length;
    await validarRegras({ dataSaida: corpo.data_saida, quantidadePassageiros: quantidade });

    /*
     * RF044 - o mesmo pedido, repetido em segundos, é recusado.
     *
     * A tela já desabilita o botão durante o envio, mas isso só cobre o
     * clique duplo: quem recarrega a página e reenvia, ou quem acha que
     * nada aconteceu e preenche tudo de novo, passa pela proteção da
     * interface. A verificação aqui é a que vale, e devolve o número da
     * solicitação que já existe, para a pessoa ver que o pedido foi
     * registrado em vez de só receber uma recusa.
     */
    const repetida = await Solicitacao.duplicataRecente(
      req.usuario.id, corpo.destino, paraDataHora(corpo.data_saida));
    if (repetida) {
      throw erroConflito(
        `Você acabou de registrar esta mesma solicitação: ${repetida.numero}, `
        + 'para o mesmo destino e horário. Consulte a lista antes de enviar de novo.');
    }

    const numero = await Solicitacao.proximoNumero();
    const id = await Solicitacao.criar({
      numero,
      solicitante_id: req.usuario.id,
      data_saida: paraDataHora(corpo.data_saida),
      data_retorno: paraDataHora(corpo.data_retorno),
      origem: corpo.origem,
      destino: corpo.destino,
      finalidade: corpo.finalidade,
      justificativa: corpo.justificativa,
      qtd_passageiros: quantidade,
      /* RF044 - tipo e tamanho dos anexos conferidos no servidor. */
      anexo: validarAnexos(corpo.anexo)
    });

    for (const passageiro of passageiros) {
      await Solicitacao.adicionarPassageiro(id, conferirPassageiro(passageiro));
    }

    await Solicitacao.registrarHistorico(id, req.usuario.id, 'CRIADA', `Solicitação ${numero} registrada`);
    await auditar(req, 'CRIAR', id, { numero, destino: corpo.destino });

    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, 'Nova solicitação de veículo', `${numero} - ${corpo.destino}`);
    await Notificacao.enviar(req.usuario.id, 'Solicitação registrada',
      `Sua solicitação ${numero} foi registrada e está pendente de análise.`);

    res.status(201).json({ id, numero });
  },

  /** RF046 - edição permitida apenas enquanto pendente (exceto para a gestão). */
  async atualizar(req, res) {
    const solicitacao = await Solicitacao.buscarPorId(req.params.id);
    if (!solicitacao) throw erroNaoEncontrado('Solicitação não encontrada');
    if (!ehGestao(req.usuario) && solicitacao.solicitante_id !== req.usuario.id) throw erroProibido();
    if (solicitacao.status !== 'PENDENTE' && !ehGestao(req.usuario)) {
      throw erroConflito(`Solicitação em status ${solicitacao.status} não pode ser editada`);
    }

    const corpo = req.body || {};
    await Solicitacao.atualizarDados(solicitacao.id, {
      ...corpo,
      data_saida: paraDataHora(corpo.data_saida),
      data_retorno: paraDataHora(corpo.data_retorno),
      ...('anexo' in corpo ? { anexo: validarAnexos(corpo.anexo) } : {})
    });

    if (Array.isArray(corpo.passageiros)) {
      await Solicitacao.removerPassageirosNaoConfirmados(solicitacao.id);
      for (const p of corpo.passageiros.filter((x) => !x.id)) {
        await Solicitacao.adicionarPassageiro(solicitacao.id, conferirPassageiro(p));
      }
    }

    await Solicitacao.registrarHistorico(solicitacao.id, req.usuario.id, 'EDITADA', 'Dados da solicitação alterados');
    await auditar(req, 'EDITAR', solicitacao.id, { antes: solicitacao, depois: corpo });
    res.json({ ok: true });
  },

  /** RF046 - cancelamento exige justificativa e notifica a coordenação. */
  async cancelar(req, res) {
    const solicitacao = await Solicitacao.buscarPorId(req.params.id);
    if (!solicitacao) throw erroNaoEncontrado('Solicitação não encontrada');
    if (!ehGestao(req.usuario) && solicitacao.solicitante_id !== req.usuario.id) throw erroProibido();

    const justificativa = (req.body?.justificativa || '').trim();
    if (!justificativa) throw erroValidacao('Justificativa é obrigatória para cancelar');
    if (['CANCELADA', 'CONCLUIDA'].includes(solicitacao.status)) throw erroConflito('Solicitação já encerrada');

    await Solicitacao.registrarDecisao(solicitacao.id, 'CANCELADA', req.usuario.id, justificativa);
    await Viagem.cancelarPorSolicitacao(solicitacao.id);
    await Solicitacao.registrarHistorico(solicitacao.id, req.usuario.id, 'CANCELADA', justificativa);
    await auditar(req, 'CANCELAR', solicitacao.id, justificativa);

    await Notificacao.enviar(solicitacao.solicitante_id, 'Solicitação cancelada',
      `${solicitacao.numero}: ${justificativa}`);
    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, 'Solicitação cancelada', `${solicitacao.numero}: ${justificativa}`);

    res.json({ ok: true });
  },

  /** RF013 - aprovação ou recusa pela Coordenação. */
  async decidir(req, res) {
    const solicitacao = await Solicitacao.buscarPorId(req.params.id);
    if (!solicitacao) throw erroNaoEncontrado('Solicitação não encontrada');

    const { decisao, justificativa } = req.body || {};
    if (!['APROVADA', 'RECUSADA'].includes(decisao)) throw erroValidacao('Decisão inválida');
    if (decisao === 'RECUSADA' && !(justificativa || '').trim()) {
      throw erroValidacao('Justificativa obrigatória para recusar');
    }
    if (solicitacao.status !== 'PENDENTE') throw erroConflito(`Solicitação já está ${solicitacao.status}`);

    await Solicitacao.registrarDecisao(solicitacao.id, decisao, req.usuario.id, justificativa);
    await Solicitacao.registrarHistorico(solicitacao.id, req.usuario.id, decisao, justificativa || '');
    await auditar(req, decisao === 'APROVADA' ? 'APROVAR' : 'RECUSAR', solicitacao.id, justificativa);
    await Notificacao.enviar(solicitacao.solicitante_id, `Solicitação ${decisao.toLowerCase()}`,
      `${solicitacao.numero} foi ${decisao.toLowerCase()}. ${justificativa || ''}`);

    /*
     * RF060 - a decisão também sai pelo canal externo.
     *
     * É o aviso que mais justifica chegar ao celular: quem pediu o veículo
     * fica esperando a resposta e, sem isso, precisa abrir o sistema de
     * tempos em tempos para descobrir se foi aprovado.
     */
    await avisarUsuario(solicitacao.solicitante_id, 'solicitacao_decidida', {
      numero: solicitacao.numero,
      destino: solicitacao.destino,
      status: decisao.toLowerCase(),
      justificativa: justificativa || ''
    });

    res.json({ ok: true });
  },

  /** RF008 - o Administrador pode reverter uma decisão da Coordenação. */
  async reverter(req, res) {
    if (req.params.tipo !== 'solicitacao') throw erroValidacao('Tipo não suportado');
    const justificativa = (req.body?.justificativa || '').trim();
    if (!justificativa) throw erroValidacao('Justificativa obrigatória para reverter');

    const solicitacao = await Solicitacao.buscarPorId(req.params.id);
    if (!solicitacao) throw erroNaoEncontrado('Solicitação não encontrada');
    if (solicitacao.status === 'PENDENTE') throw erroConflito('Solicitação ainda está pendente');

    const statusAnterior = solicitacao.status;
    await Solicitacao.reverterDecisao(solicitacao.id, `Revertida pelo Administrador: ${justificativa}`);
    await Solicitacao.registrarHistorico(solicitacao.id, req.usuario.id, 'REVERTIDA',
      `${statusAnterior} -> PENDENTE. ${justificativa}`);

    if (solicitacao.decidido_por) {
      await Notificacao.enviar(solicitacao.decidido_por, 'Decisão revertida',
        `A decisão sobre ${solicitacao.numero} foi revertida: ${justificativa}`);
    }
    await Notificacao.enviar(solicitacao.solicitante_id, 'Solicitação reaberta',
      `${solicitacao.numero} voltou para análise.`);
    await auditar(req, 'REVERTER', solicitacao.id, { de: statusAnterior, motivo: justificativa });

    res.json({ ok: true });
  }
};

/** Controller da lista de passageiros frequentes (RF047). */
export const PassageiroFrequenteController = {
  async listar(req, res) {
    res.json(await PassageiroFrequente.listar({ solicitante_id: req.usuario.id }));
  },

  async criar(req, res) {
    if (!req.body?.nome) throw erroValidacao('Nome é obrigatório');
    const id = await PassageiroFrequente.criar({
      ...conferirPassageiro(req.body), solicitante_id: req.usuario.id
    });
    res.status(201).json({ id });
  },

  async remover(req, res) {
    await PassageiroFrequente.removerDoSolicitante(req.params.id, req.usuario.id);
    res.json({ ok: true });
  }
};
