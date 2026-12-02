import { Auditoria } from '../models/Sistema.js';
import { erroNaoEncontrado, erroValidacao } from '../utils/ErroApp.js';

/**
 * Classe base da camada Controller (MVC).
 *
 * Recebe a requisição da View (React), aplica as regras de negocio
 * e delega a persistência ao Model correspondente. Oferece as ações
 * CRUD padrão, que os controllers específicos podem sobrescrever.
 */
export class ControllerBase {
  /**
   * @param {object} modelo   instância do Model
   * @param {string} entidade nome usado nos registros de auditoria
   * @param {string[]} filtros campos aceitos como filtro na listagem
   */
  constructor(modelo, entidade, filtros = []) {
    this.modelo = modelo;
    this.entidade = entidade;
    this.filtros = filtros;

    this.listar = this.listar.bind(this);
    this.mostrar = this.mostrar.bind(this);
    this.criar = this.criar.bind(this);
    this.atualizar = this.atualizar.bind(this);
    this.remover = this.remover.bind(this);
  }

  /** Registra a ação na trilha de auditoria (RF007). */
  async auditar(req, acao, entidadeId, detalhes) {
    const u = req.usuario || {};
    await Auditoria.registrar({
      usuarioId: u.id, usuarioNome: u.nome, perfil: u.perfil,
      acao, entidade: this.entidade, entidadeId, detalhes
    });
  }

  filtrosDaRequisicao(req) {
    const saida = {};
    for (const campo of this.filtros) {
      if (req.query[campo] !== undefined && req.query[campo] !== '') saida[campo] = req.query[campo];
    }
    return saida;
  }

  async listar(req, res) {
    res.json(await this.modelo.listar(this.filtrosDaRequisicao(req)));
  }

  async mostrar(req, res) {
    const registro = await this.modelo.buscarPorId(req.params.id);
    if (!registro) throw erroNaoEncontrado();
    res.json(registro);
  }

  /** Gancho para validações específicas antes de gravar. */
  async antesDeCriar(dados) { return dados; }

  /** Gancho equivalente para a edição; por padrão não muda nada. */
  async antesDeAtualizar(dados) { return dados; }

  /** Gancho executado após criar/editar (notificações, efeitos colaterais). */
  async depoisDeGravar() {}

  async criar(req, res) {
    const dados = await this.antesDeCriar({ ...req.body }, req);
    const id = await this.modelo.criar(dados);
    if (!id) throw erroValidacao('Nenhum campo válido enviado');
    await this.auditar(req, 'CRIAR', id, dados);
    const registro = await this.modelo.buscarPorId(id);
    await this.depoisDeGravar(registro, req, 'CRIAR');
    res.status(201).json(registro);
  }

  async atualizar(req, res) {
    const antes = await this.modelo.buscarPorId(req.params.id);
    if (!antes) throw erroNaoEncontrado();
    const dados = await this.antesDeAtualizar({ ...req.body }, req, antes);
    await this.modelo.atualizar(req.params.id, dados);
    await this.auditar(req, 'EDITAR', Number(req.params.id), { antes, depois: dados });
    const registro = await this.modelo.buscarPorId(req.params.id);
    await this.depoisDeGravar(registro, req, 'EDITAR');
    res.json(registro);
  }

  async remover(req, res) {
    const antes = await this.modelo.buscarPorId(req.params.id);
    if (!antes) throw erroNaoEncontrado();
    await this.modelo.remover(req.params.id);
    await this.auditar(req, 'EXCLUIR', Number(req.params.id), antes);
    res.json({ ok: true });
  }
}
