import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar } from '../config/banco.js';

/** Model: itens de manutenção cadastráveis (RF021). */
class ItemManutencaoModel extends ModeloBase {
  constructor() {
    super('itens_manutencao', ['descricao', 'periodicidade_km', 'periodicidade_dias', 'custo_medio'], 'descricao ASC');
  }
}

/** Model: manutenções realizadas (RF022, RF023). */
class ManutencaoModel extends ModeloBase {
  constructor() {
    super('manutencoes',
      ['veiculo_id', 'tipo', 'data', 'descricao', 'itens', 'custo', 'responsavel', 'km',
        'previsao_retorno', 'concluida_em'],
      'data DESC');
  }

  /**
   * RF057 - veículos que já deveriam ter voltado da manutenção.
   *
   * A manutenção aberta é a que ainda não tem data de conclusão. Só entra na
   * lista quem tem previsão vencida: manutenção sem prazo não é liberada
   * sozinha, porque ninguém sabe quando o serviço termina, e tirar o veículo
   * da oficina por conta própria colocaria em circulação um carro que pode
   * estar desmontado.
   */
  async aguardandoLiberacao() {
    return consultar(
      `SELECT m.id, m.veiculo_id, m.previsao_retorno, m.descricao, v.placa
         FROM manutencoes m
         JOIN veiculos v ON v.id = m.veiculo_id
        WHERE m.concluida_em IS NULL
          AND m.previsao_retorno IS NOT NULL
          AND m.previsao_retorno < CURDATE()
          AND v.situacao = 'MANUTENCAO'
          AND v.ativo = 1
        ORDER BY m.previsao_retorno ASC`);
  }

  /** Encerra a manutenção na data informada, ou hoje. */
  async concluir(id, data = null) {
    await executar(
      'UPDATE manutencoes SET concluida_em = COALESCE(?, CURDATE()) WHERE id = ? AND concluida_em IS NULL',
      [data, id]);
    return this.buscarPorId(id);
  }

  /** Manutenção em aberto de um veículo, se houver. */
  async abertaDoVeiculo(veiculoId) {
    return consultarUm(
      `SELECT * FROM manutencoes
        WHERE veiculo_id = ? AND concluida_em IS NULL
        ORDER BY data DESC, id DESC LIMIT 1`, [veiculoId]);
  }

  async gastosPorVeiculo(de, ate) {
    return consultar(
      `SELECT v.placa, v.modelo, COUNT(m.id) AS qtd, SUM(m.custo) AS total
         FROM veiculos v JOIN manutencoes m ON m.veiculo_id = v.id
        WHERE m.data BETWEEN ? AND ?
        GROUP BY v.id ORDER BY total DESC`, [de, ate]);
  }

  async gastosPorTipo(de, ate) {
    return consultar(
      `SELECT tipo, COUNT(*) AS qtd, SUM(custo) AS total
         FROM manutencoes WHERE data BETWEEN ? AND ? GROUP BY tipo`, [de, ate]);
  }

  async gastosPorMes(de, ate) {
    return consultar(
      `SELECT DATE_FORMAT(data, '%Y-%m') AS mes, SUM(custo) AS total
         FROM manutencoes WHERE data BETWEEN ? AND ?
        GROUP BY mes ORDER BY mes`, [de, ate]);
  }
}

/** Model: postos e estabelecimentos de abastecimento (RF025). */
class EstabelecimentoModel extends ModeloBase {
  constructor() { super('estabelecimentos', ['nome', 'endereco', 'cnpj', 'ativo'], 'nome ASC'); }
}

/** Model: abastecimentos (RF026, RF038). */
class AbastecimentoModel extends ModeloBase {
  constructor() {
    super('abastecimentos',
      ['veiculo_id', 'estabelecimento_id', 'motorista_id', 'data', 'litros', 'preco_litro', 'total', 'km', 'nota_fiscal'],
      'data DESC');
  }

  /**
   * RF058 - abastecimentos com consumo fora do padrão do próprio veículo.
   *
   * O consumo de um abastecimento é a distância rodada desde o anterior
   * dividida pelos litros colocados agora. A comparação é sempre contra a
   * média histórica do mesmo veículo, nunca contra um número fixo: uma van a
   * diesel e um carro flex têm consumos normais muito diferentes, e um limite
   * único acusaria a van todo mês.
   *
   * Só entram veículos com histórico suficiente, porque com dois ou três
   * registros a média ainda é ruído — o primeiro abastecimento depois de uma
   * viagem longa pareceria anormal sem ser.
   *
   * Uma queda de km/l pode ser vazamento, pneu murcho, problema de injeção ou
   * desvio de combustível. O sistema não distingue: aponta o caso para que
   * alguém olhe.
   *
   * @param {number} desvio percentual de queda que dispara o alerta
   * @param {number} minimo quantos abastecimentos anteriores a média exige
   */
  async consumoAnormal(desvio = 30, minimo = 4) {
    const limite = Math.max(0, Math.min(Number(desvio) || 30, 90)) / 100;

    return consultar(
      `WITH leituras AS (
         SELECT a.id, a.veiculo_id, a.data, a.litros, a.km,
                LAG(a.km) OVER (PARTITION BY a.veiculo_id ORDER BY a.km, a.id) AS km_anterior
           FROM abastecimentos a
          WHERE a.litros > 0
       ),
       consumos AS (
         SELECT id, veiculo_id, data, litros,
                (km - km_anterior) / litros AS km_litro,
                ROW_NUMBER() OVER (PARTITION BY veiculo_id ORDER BY data DESC, id DESC) AS recencia
           FROM leituras
          WHERE km_anterior IS NOT NULL AND km > km_anterior
       ),
       media AS (
         SELECT veiculo_id, AVG(km_litro) AS media_km_litro, COUNT(*) AS base
           FROM consumos WHERE recencia > 1 GROUP BY veiculo_id
       )
       SELECT v.placa, v.modelo, c.data, c.litros,
              ROUND(c.km_litro, 2)      AS km_litro,
              ROUND(m.media_km_litro, 2) AS media_km_litro,
              ROUND((1 - c.km_litro / m.media_km_litro) * 100) AS queda_percentual,
              m.base
         FROM consumos c
         JOIN media m   ON m.veiculo_id = c.veiculo_id
         JOIN veiculos v ON v.id = c.veiculo_id
        WHERE c.recencia = 1
          AND v.ativo = 1
          AND m.base >= ?
          AND m.media_km_litro > 0
          AND c.km_litro < m.media_km_litro * (1 - ?)
        ORDER BY queda_percentual DESC`,
      [minimo, limite]);
  }

  /** Consolidado de consumo por veículo no período (RF038). */
  async consumoPorVeiculo(de, ate) {
    return consultar(
      `SELECT v.id, v.placa, v.modelo, v.combustivel,
              COUNT(a.id) AS abastecimentos, SUM(a.litros) AS litros,
              SUM(a.total) AS gasto, MIN(a.km) AS km_min, MAX(a.km) AS km_max
         FROM veiculos v
         JOIN abastecimentos a ON a.veiculo_id = v.id AND a.data BETWEEN ? AND ?
        GROUP BY v.id ORDER BY v.placa`, [de, ate]);
  }
}

/** Model: taxas e licenciamento (RF028). */
class TaxaModel extends ModeloBase {
  constructor() {
    super('taxas',
      ['veiculo_id', 'tipo', 'descricao', 'valor', 'vencimento', 'pago_em', 'valor_pago', 'comprovante'],
      'vencimento ASC');
  }

  async pendentes(de, ate) {
    return consultar(
      `SELECT t.*, v.placa, DATEDIFF(t.vencimento, CURDATE()) AS dias_restantes
         FROM taxas t JOIN veiculos v ON v.id = t.veiculo_id
        WHERE t.pago_em IS NULL AND t.vencimento BETWEEN ? AND ?
        ORDER BY t.vencimento`, [de, ate]);
  }

  async vencendoEm(dias = 30) {
    return consultar(
      `SELECT t.*, v.placa FROM taxas t JOIN veiculos v ON v.id = t.veiculo_id
        WHERE t.pago_em IS NULL AND t.vencimento <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`, [dias]);
  }
}

/** Model: multas e infrações (RF029). */
class MultaModel extends ModeloBase {
  constructor() {
    super('multas',
      ['veiculo_id', 'condutor_id', 'data', 'valor', 'orgao', 'descricao', 'vencimento', 'status',
       'anexo', 'comprovante'],
      'data DESC');
  }

  async naoQuitadas() {
    return consultar(
      `SELECT m.*, v.placa, u.nome AS condutor
         FROM multas m JOIN veiculos v ON v.id = m.veiculo_id
         LEFT JOIN usuarios u ON u.id = m.condutor_id
        WHERE m.status <> 'PAGA' ORDER BY m.vencimento`);
  }

  async vencendoEm(dias = 15) {
    return consultar(
      `SELECT m.*, v.placa FROM multas m JOIN veiculos v ON v.id = m.veiculo_id
        WHERE m.status = 'PENDENTE' AND m.vencimento IS NOT NULL
          AND m.vencimento <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`, [dias]);
  }
}

/** Model: providências tomadas sobre uma multa (RF030). */
class ProvidenciaModel extends ModeloBase {
  constructor() {
    super('providencias', ['multa_id', 'descricao', 'data', 'responsavel', 'resultado'], 'data DESC');
  }
}

export const ItemManutencao = new ItemManutencaoModel();
export const Manutencao = new ManutencaoModel();
export const Estabelecimento = new EstabelecimentoModel();
export const Abastecimento = new AbastecimentoModel();
export const Taxa = new TaxaModel();
export const Multa = new MultaModel();
export const Providencia = new ProvidenciaModel();
