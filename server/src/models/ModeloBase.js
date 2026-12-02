import { consultar, consultarUm, executar } from '../config/banco.js';

/**
 * Classe base da camada Model (MVC).
 *
 * Concentra as operações de persistência comuns a todas as entidades,
 * evitando repetição de SQL nos modelos específicos. Nenhuma regra de
 * negocio vive aqui - apenas leitura e gravação de dados.
 */
export class ModeloBase {
  /**
   * @param {string} tabela  nome da tabela no banco
   * @param {string[]} campos campos que podem ser gravados
   * @param {string} ordem   ordenação padrão das listagens
   */
  constructor(tabela, campos, ordem = 'id DESC') {
    this.tabela = tabela;
    this.campos = campos;
    this.ordem = ordem;
  }

  /** Mantem apenas os campos permitidos, convertendo string vazia em NULL. */
  filtrarCampos(dados = {}) {
    const saida = {};
    for (const campo of this.campos) {
      if (dados[campo] !== undefined) saida[campo] = dados[campo] === '' ? null : dados[campo];
    }
    return saida;
  }

  async listar(filtros = {}, ordem = this.ordem) {
    const condicoes = [];
    const valores = [];
    for (const [campo, valor] of Object.entries(filtros)) {
      if (valor === undefined || valor === '' || valor === null) continue;
      condicoes.push(`\`${campo}\` = ?`);
      valores.push(valor);
    }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    return consultar(`SELECT * FROM \`${this.tabela}\` ${onde} ORDER BY ${ordem}`, valores);
  }

  async buscarPorId(id) {
    return consultarUm(`SELECT * FROM \`${this.tabela}\` WHERE id = ?`, [id]);
  }

  async buscarPor(campo, valor) {
    return consultarUm(`SELECT * FROM \`${this.tabela}\` WHERE \`${campo}\` = ?`, [valor]);
  }

  async criar(dados) {
    const registro = this.filtrarCampos(dados);
    const colunas = Object.keys(registro);
    if (!colunas.length) throw new Error('Nenhum campo válido informado');
    const sql = `INSERT INTO \`${this.tabela}\` (${colunas.map((c) => `\`${c}\``).join(',')})
                 VALUES (${colunas.map(() => '?').join(',')})`;
    const { insertId } = await executar(sql, colunas.map((c) => registro[c]));
    return insertId;
  }

  async atualizar(id, dados) {
    const registro = this.filtrarCampos(dados);
    const colunas = Object.keys(registro);
    if (!colunas.length) return 0;
    const sql = `UPDATE \`${this.tabela}\` SET ${colunas.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`;
    const { affectedRows } = await executar(sql, [...colunas.map((c) => registro[c]), id]);
    return affectedRows;
  }

  async remover(id) {
    const { affectedRows } = await executar(`DELETE FROM \`${this.tabela}\` WHERE id = ?`, [id]);
    return affectedRows;
  }

  async contar(condicao = '1=1', valores = []) {
    const linha = await consultarUm(`SELECT COUNT(*) AS total FROM \`${this.tabela}\` WHERE ${condicao}`, valores);
    return Number(linha?.total ?? 0);
  }
}
