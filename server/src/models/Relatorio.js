import { consultar, consultarUm } from '../config/banco.js';

/**
 * Model de leitura para os relatórios gerenciais (RF038 a RF042 e RF010).
 * Concentra as consultas analíticas, mantendo os controllers livres de SQL.
 */
export const Relatorio = {
  async estadoDaFrota() {
    const [porSituacao, porCategoria, porCombustivel, totais, veiculos] = await Promise.all([
      consultar('SELECT situacao, COUNT(*) AS total FROM veiculos WHERE ativo = 1 GROUP BY situacao'),
      consultar(`SELECT COALESCE(categoria,'Nao informado') AS categoria, COUNT(*) AS total
                   FROM veiculos WHERE ativo = 1 GROUP BY categoria`),
      consultar(`SELECT COALESCE(combustivel,'Nao informado') AS combustivel, COUNT(*) AS total
                   FROM veiculos WHERE ativo = 1 GROUP BY combustivel`),
      consultarUm(`SELECT COUNT(*) AS total,
                          AVG(YEAR(CURDATE()) - ano) AS idade_media,
                          SUM(km_atual) AS km_total
                     FROM veiculos WHERE ativo = 1`),
      consultar(`SELECT id, placa, marca, modelo, ano, situacao, km_atual, capacidade
                   FROM veiculos WHERE ativo = 1 ORDER BY placa`)
    ]);
    return {
      por_situacao: porSituacao,
      por_categoria: porCategoria,
      por_combustivel: porCombustivel,
      total: Number(totais.total || 0),
      idade_media: Number(Number(totais.idade_media || 0).toFixed(1)),
      km_total: Number(totais.km_total || 0),
      veiculos
    };
  },

  async supervisao() {
    const [decisoes, tempo, porMes, acoes, ocorrencias] = await Promise.all([
      consultar(
        `SELECT u.nome, COUNT(*) AS total,
                SUM(CASE WHEN s.status IN ('APROVADA','AGENDADA','CONCLUIDA') THEN 1 ELSE 0 END) AS aprovadas,
                SUM(CASE WHEN s.status = 'RECUSADA' THEN 1 ELSE 0 END) AS recusadas
           FROM solicitacoes s JOIN usuarios u ON u.id = s.decidido_por
          GROUP BY u.id`),
      consultarUm(
        `SELECT AVG(TIMESTAMPDIFF(MINUTE, criado_em, decidido_em)) / 60 AS media
           FROM solicitacoes WHERE decidido_em IS NOT NULL`),
      consultar(
        `SELECT DATE_FORMAT(criado_em, '%Y-%m') AS mes, COUNT(*) AS total
           FROM solicitacoes GROUP BY mes ORDER BY mes`),
      consultar('SELECT acao, COUNT(*) AS total FROM auditoria GROUP BY acao ORDER BY total DESC LIMIT 12'),
      consultar('SELECT severidade, COUNT(*) AS total FROM ocorrencias GROUP BY severidade')
    ]);
    return {
      decisoes_por_usuario: decisoes,
      tempo_medio_decisao_horas: Number(Number(tempo?.media || 0).toFixed(1)),
      solicitacoes_por_mes: porMes,
      acoes_por_tipo: acoes,
      ocorrencias_por_severidade: ocorrencias
    };
  }
};
