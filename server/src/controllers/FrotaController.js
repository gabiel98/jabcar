import { ControllerBase } from './ControllerBase.js';
import { Veiculo, Garagem, Acessorio, EventoVeiculo } from '../models/Frota.js';
import { Usuario } from '../models/Usuario.js';
import { Notificacao } from '../models/Sistema.js';
import { PERFIS_GESTAO } from '../middlewares/autenticacao.js';
import { erroNaoEncontrado, erroValidacao } from '../utils/ErroApp.js';
import { Fipe } from '../services/Fipe.js';
import { validarAnexos } from '../utils/anexos.js';
import { validarPlaca } from '../utils/documentos.js';

/** Controller da gestão de frota (RF015 a RF020). */
class VeiculoController extends ControllerBase {
  constructor() {
    super(Veiculo, 'Veículo', ['situacao', 'ativo', 'garagem_id']);
    this.atualizarKm = this.atualizarKm.bind(this);
    this.historicoKm = this.historicoKm.bind(this);
    this.ficha = this.ficha.bind(this);
  }

  async antesDeCriar(dados) {
    if (!dados.placa || !dados.marca || !dados.modelo) {
      throw erroValidacao('Placa, marca e modelo são obrigatórios');
    }

    /*
     * RNF003 - a placa é conferida no formato, não só na presença.
     *
     * Os dois padrões convivem na frota: o Mercosul desde 2018 e o antigo
     * nos veículos que não foram transferidos. Aceitar só um impediria
     * cadastrar parte dos carros.
     */
    const placa = validarPlaca(dados.placa);
    if (!placa.ok) throw erroValidacao(placa.erro);
    dados.placa = placa.valor;

    return dados;
  }

  async antesDeAtualizar(dados) {
    if (dados.placa !== undefined) {
      const placa = validarPlaca(dados.placa);
      if (!placa.ok) throw erroValidacao(placa.erro);
      dados.placa = placa.valor;
    }
    return dados;
  }

  /** RF020 - a quilometragem só pode crescer, e a alteração fica registrada. */
  async atualizarKm(req, res) {
    const veiculo = await Veiculo.buscarPorId(req.params.id);
    if (!veiculo) throw erroNaoEncontrado('Veículo não encontrado');

    const km = Number(req.body?.km_atual);
    if (!Number.isFinite(km)) throw erroValidacao('Quilometragem inválida');
    if (km <= veiculo.km_atual) {
      throw erroValidacao(`A nova quilometragem deve ser maior que ${veiculo.km_atual} km`);
    }

    await Veiculo.atualizarQuilometragem(veiculo.id, veiculo.km_atual, km, req.usuario.id);
    await this.auditar(req, 'ATUALIZAR_KM', veiculo.id, { de: veiculo.km_atual, para: km });
    res.json(await Veiculo.buscarPorId(veiculo.id));
  }

  async historicoKm(req, res) {
    res.json(await Veiculo.historicoQuilometragem(req.params.id));
  }

  /** RF023 - ficha consolidada do veículo. */
  async ficha(req, res) {
    const ficha = await Veiculo.ficha(req.params.id);
    if (!ficha) throw erroNaoEncontrado('Veículo não encontrado');
    res.json(ficha);
  }
}

/** Controller de garagens (RF017). */
class GaragemController extends ControllerBase {
  constructor() { super(Garagem, 'Garagem'); }
}

/** Controller de acessórios do veículo (RF018). */
class AcessorioController extends ControllerBase {
  constructor() { super(Acessorio, 'Acessório', ['veiculo_id']); }
}

/** Controller de eventos do veículo (RF019) - gera notificação a gestão. */
class EventoVeiculoController extends ControllerBase {
  constructor() { super(EventoVeiculo, 'Evento do veículo', ['veiculo_id']); }

  async antesDeCriar(dados, req) {
    if (!dados.tipo || !dados.data) throw erroValidacao('Tipo e data do evento são obrigatórios');
    /* RF019 - fotos e documentos do evento, validados antes de ir ao banco. */
    return { ...dados, anexo: validarAnexos(dados.anexo), registrado_por: req.usuario.id };
  }

  async antesDeAtualizar(dados) {
    return 'anexo' in dados ? { ...dados, anexo: validarAnexos(dados.anexo) } : dados;
  }

  async depoisDeGravar(registro, req, acao) {
    if (acao !== 'CRIAR') return;
    const veiculo = await Veiculo.buscarPorId(registro.veiculo_id);
    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, `Evento registrado: ${registro.tipo}`,
      `Veículo ${veiculo?.placa}: ${registro.descricao || ''}`);
  }
}

export const veiculoController = new VeiculoController();
export const garagemController = new GaragemController();
export const acessorioController = new AcessorioController();
export const eventoVeiculoController = new EventoVeiculoController();

/**
 * RF016 - consulta encadeada à tabela FIPE.
 *
 * A interface chama uma etapa por vez: marcas, modelos da marca, anos do
 * modelo e por fim o detalhe, que devolve marca, modelo, ano, combustível e o
 * código FIPE já prontos para preencher o formulário.
 */
export const fipeController = {
  async marcas(req, res) {
    res.json(await Fipe.marcas(req.query.tipo));
  },
  async modelos(req, res) {
    res.json(await Fipe.modelos(req.query.tipo, req.params.marca));
  },
  async anos(req, res) {
    res.json(await Fipe.anos(req.query.tipo, req.params.marca, req.params.modelo));
  },
  async detalhe(req, res) {
    res.json(await Fipe.detalhe(req.query.tipo, req.params.marca, req.params.modelo, req.params.ano));
  }
};
