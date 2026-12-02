import { ControllerBase } from './ControllerBase.js';
import {
  ItemManutencao, Manutencao, Estabelecimento, Abastecimento, Taxa, Multa, Providencia
} from '../models/Custos.js';
import { Veiculo } from '../models/Frota.js';
import { Notificacao, Auditoria } from '../models/Sistema.js';
import { validarCNPJ } from '../utils/documentos.js';
import { erroValidacao, erroNaoEncontrado } from '../utils/ErroApp.js';
import { validarAnexos } from '../utils/anexos.js';

/** Controller de itens de manutenção (RF021). */
class ItemManutencaoController extends ControllerBase {
  constructor() { super(ItemManutencao, 'Item de manutenção'); }
}

/** Controller de manutenções (RF022, RF023). */
class ManutencaoController extends ControllerBase {
  constructor() {
    super(Manutencao, 'Manutenção', ['veiculo_id', 'tipo']);
    this.concluir = this.concluir.bind(this);
  }

  async antesDeCriar(dados) {
    if (!dados.veiculo_id || !dados.data) throw erroValidacao('Veículo e data são obrigatórios');
    if (dados.previsao_retorno && dados.previsao_retorno < dados.data) {
      throw erroValidacao('A previsão de retorno não pode ser anterior à data da manutenção');
    }
    return dados;
  }

  async antesDeAtualizar(dados, req, atual) {
    const data = dados.data ?? atual?.data;
    const previsao = 'previsao_retorno' in dados ? dados.previsao_retorno : atual?.previsao_retorno;
    if (previsao && data && String(previsao) < String(data).slice(0, 10)) {
      throw erroValidacao('A previsão de retorno não pode ser anterior à data da manutenção');
    }
    return dados;
  }

  /**
   * A manutenção registrada reflete na frota (RF057).
   *
   * Com previsão de retorno, o veículo entra em manutenção e a rotina do
   * sistema o devolve quando a data chega. Sem previsão, o registro é
   * histórico — uma troca de óleo já feita, por exemplo — e não faz sentido
   * tirar o carro de circulação. A mudança só vale para o veículo disponível:
   * um veículo em viagem não é recolhido por um lançamento de custo.
   */
  async depoisDeGravar(registro, req, acao) {
    if (acao !== 'CRIAR') return;

    const veiculo = await Veiculo.buscarPorId(registro.veiculo_id);
    if (!veiculo) return;

    if (registro.km && registro.km > veiculo.km_atual) {
      await Veiculo.atualizarQuilometragem(veiculo.id, veiculo.km_atual, registro.km, req.usuario.id);
    }

    if (registro.previsao_retorno && !registro.concluida_em) {
      await Veiculo.definirSituacao(veiculo.id, 'MANUTENCAO', 'DISPONIVEL');
    }
  }

  /**
   * RF057 - encerramento manual, sem esperar a previsão.
   *
   * O serviço pode terminar antes ou depois do previsto. A coordenação
   * encerra aqui e o veículo volta na hora, em vez de ficar parado até a
   * data combinada ou até alguém editar a situação na mão.
   */
  async concluir(req, res) {
    const manutencao = await Manutencao.buscarPorId(req.params.id);
    if (!manutencao) throw erroNaoEncontrado('Manutenção não encontrada');
    if (manutencao.concluida_em) {
      throw erroValidacao(`Esta manutenção já foi encerrada em ${manutencao.concluida_em}`);
    }

    const atualizada = await Manutencao.concluir(manutencao.id, req.body?.concluida_em || null);
    const liberado = await Veiculo.definirSituacao(manutencao.veiculo_id, 'DISPONIVEL', 'MANUTENCAO');

    await Auditoria.registrar({
      usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
      acao: 'EDITAR', entidade: 'Manutenção', entidadeId: manutencao.id,
      detalhes: `Manutenção encerrada${liberado ? ' e veículo liberado' : ''}`
    });

    res.json({ ...atualizada, veiculo_liberado: liberado });
  }
}

/** Controller de estabelecimentos de abastecimento (RF025). */
class EstabelecimentoController extends ControllerBase {
  constructor() { super(Estabelecimento, 'Estabelecimento'); }

  /* O CNPJ é opcional: nem todo posto conveniado informa o seu. */
  async antesDeCriar(dados) {
    if (!dados.nome) throw erroValidacao('Informe o nome do estabelecimento');
    const cnpj = validarCNPJ(dados.cnpj, { obrigatorio: false });
    if (!cnpj.ok) throw erroValidacao(cnpj.erro);
    return { ...dados, cnpj: cnpj.valor };
  }

  async antesDeAtualizar(dados) {
    if (dados.cnpj === undefined) return dados;
    const cnpj = validarCNPJ(dados.cnpj, { obrigatorio: false });
    if (!cnpj.ok) throw erroValidacao(cnpj.erro);
    return { ...dados, cnpj: cnpj.valor };
  }
}

/** Controller de abastecimentos (RF026) - o total é sempre calculado pelo sistema. */
class AbastecimentoController extends ControllerBase {
  constructor() { super(Abastecimento, 'Abastecimento', ['veiculo_id']); }

  async antesDeCriar(dados) {
    const litros = Number(dados.litros);
    const preco = Number(dados.preco_litro);
    if (!dados.veiculo_id || !dados.data) throw erroValidacao('Veículo e data são obrigatórios');
    if (!litros || !preco) throw erroValidacao('Litros e preço por litro são obrigatórios');
    return { ...dados, total: Number((litros * preco).toFixed(2)) };
  }
}

/**
 * Só deixa dar baixa no pagamento quando vier o comprovante.
 *
 * A regra vale no servidor, e não apenas na tela, porque a rota de edição
 * aceita qualquer campo e poderia ser chamada direto. Registros quitados antes
 * desta versão não são afetados: a exigência vale para a transição, ou seja,
 * para quem está marcando como pago agora.
 */
function exigirComprovante(dados, atual, estaQuitando) {
  if (!estaQuitando) return;
  const comprovante = 'comprovante' in dados ? dados.comprovante : atual?.comprovante;
  if (!comprovante) {
    throw erroValidacao('Anexe o comprovante de pagamento para dar baixa neste registro');
  }
}

/**
 * Mantém o comprovante enquanto o registro estiver quitado.
 *
 * Exigir o anexo apenas na transição deixava a regra pela metade: bastava
 * quitar com o comprovante e, em uma segunda edição, apagá-lo. O registro
 * continuava pago, agora sem prova. Para desfazer o anexo é preciso primeiro
 * estornar o pagamento, que é a operação que o usuário realmente quer.
 */
function manterComprovante(dados, atual, segueQuitado) {
  if (!segueQuitado) return;
  if (!('comprovante' in dados)) return;
  if (!dados.comprovante && atual?.comprovante) {
    throw erroValidacao(
      'Não é possível remover o comprovante de um registro quitado. '
      + 'Estorne o pagamento antes de retirar o anexo.');
  }
}

/** Controller de taxas e licenciamento (RF028). */
class TaxaController extends ControllerBase {
  constructor() { super(Taxa, 'Taxa', ['veiculo_id']); }

  async antesDeCriar(dados) {
    if (!dados.veiculo_id || !dados.tipo || !dados.valor || !dados.vencimento) {
      throw erroValidacao('Veículo, tipo, valor e vencimento são obrigatórios');
    }
    exigirComprovante(dados, null, Boolean(dados.pago_em));
    return { ...dados, comprovante: validarAnexos(dados.comprovante) };
  }

  async antesDeAtualizar(dados, req, atual) {
    const quitando = Boolean(dados.pago_em) && !atual?.pago_em;
    exigirComprovante(dados, atual, quitando);
    /* 'pago_em' ausente no corpo significa que a baixa atual permanece. */
    const segueQuitado = 'pago_em' in dados ? Boolean(dados.pago_em) : Boolean(atual?.pago_em);
    manterComprovante(dados, atual, segueQuitado);
    return 'comprovante' in dados
      ? { ...dados, comprovante: validarAnexos(dados.comprovante) }
      : dados;
  }
}

/** Controller de multas (RF029) - notifica o condutor identificado. */
class MultaController extends ControllerBase {
  constructor() { super(Multa, 'Multa', ['veiculo_id', 'status']); }

  async antesDeCriar(dados) {
    if (!dados.veiculo_id || !dados.data || !dados.valor) {
      throw erroValidacao('Veículo, data e valor são obrigatórios');
    }
    exigirComprovante(dados, null, dados.status === 'PAGA');
    /* RF029 - a notificação da infração é anexada ao registro da multa. */
    return {
      ...dados,
      anexo: validarAnexos(dados.anexo),
      comprovante: validarAnexos(dados.comprovante)
    };
  }

  async antesDeAtualizar(dados, req, atual) {
    const quitando = dados.status === 'PAGA' && atual?.status !== 'PAGA';
    exigirComprovante(dados, atual, quitando);
    const segueQuitado = 'status' in dados ? dados.status === 'PAGA' : atual?.status === 'PAGA';
    manterComprovante(dados, atual, segueQuitado);
    const saida = { ...dados };
    if ('anexo' in dados) saida.anexo = validarAnexos(dados.anexo);
    if ('comprovante' in dados) saida.comprovante = validarAnexos(dados.comprovante);
    return saida;
  }

  async depoisDeGravar(registro, req, acao) {
    if (acao === 'CRIAR' && registro.condutor_id) {
      await Notificacao.enviar(registro.condutor_id, 'Multa registrada',
        `Foi registrada uma multa de R$ ${registro.valor} em seu nome.`);
    }
  }
}

/** Controller de providências sobre multas (RF030). */
class ProvidenciaController extends ControllerBase {
  constructor() { super(Providencia, 'Providência', ['multa_id']); }
}

/**
 * Importação de planilhas CSV (RF024, RF027 e RNF011).
 * Valida linha a linha e devolve um relatório de erros.
 */
export async function importarPlanilha(req, res) {
  const tipo = req.params.tipo;
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : [];

  if (!['manutencoes', 'abastecimentos'].includes(tipo)) throw erroValidacao('Tipo de importação inválido');
  if (!linhas.length) throw erroValidacao('Nenhuma linha recebida');
  if (linhas.length > 10000) throw erroValidacao('Limite de 10.000 registros por importação');

  const erros = [];
  let importados = 0;

  for (const [indice, linha] of linhas.entries()) {
    const numeroLinha = indice + 2; // +1 do cabeçalho, +1 porque planilhas comecam em 1
    try {
      const veiculo = await Veiculo.buscarPorPlaca(linha.placa || '');
      if (!veiculo) throw new Error(`placa "${linha.placa}" não encontrada`);
      if (!linha.data) throw new Error('data obrigatória');

      if (tipo === 'manutencoes') {
        await Manutencao.criar({
          veiculo_id: veiculo.id,
          tipo: linha.tipo || 'PREVENTIVA',
          data: linha.data,
          descricao: linha.descricao || '',
          custo: Number(linha.custo) || 0,
          responsavel: linha.responsavel || '',
          km: Number(linha.km) || null
        });
      } else {
        const litros = Number(linha.litros);
        const preco = Number(linha.preco_litro);
        if (!litros || !preco) throw new Error('litros e preco_litro são obrigatórios');
        await Abastecimento.criar({
          veiculo_id: veiculo.id,
          data: linha.data,
          litros,
          preco_litro: preco,
          total: Number((litros * preco).toFixed(2)),
          km: Number(linha.km) || 0
        });
      }
      importados++;
    } catch (erro) {
      erros.push({ linha: numeroLinha, erro: erro.message });
    }
  }

  await Auditoria.registrar({
    usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
    acao: 'IMPORTAR', entidade: tipo, detalhes: { importados, erros: erros.length }
  });

  res.json({ importados, total: linhas.length, erros });
}

export const itemManutencaoController = new ItemManutencaoController();
export const manutencaoController = new ManutencaoController();
export const estabelecimentoController = new EstabelecimentoController();
export const abastecimentoController = new AbastecimentoController();
export const taxaController = new TaxaController();
export const multaController = new MultaController();
export const providenciaController = new ProvidenciaController();
