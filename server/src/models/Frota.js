import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar } from '../config/banco.js';

/** Model: veículos da frota. */
class VeiculoModel extends ModeloBase {
  constructor() {
    super('veiculos',
      ['placa', 'marca', 'modelo', 'ano', 'cor', 'combustivel', 'categoria', 'tipo_uso',
       'tipo_propriedade', 'capacidade', 'km_atual', 'situacao', 'indisponivel_de',
       'indisponivel_ate', 'motivo_indisponibilidade', 'codigo_fipe', 'garagem_id', 'foto', 'ativo'],
      'placa ASC');
  }

  /**
   * RF015 - impedimentos do veículo para uma viagem.
   *
   * Devolve o motivo pelo qual ele não pode ser reservado no período, ou null
   * quando está livre. Cobre o veículo inativo, a situação que não permite uso
   * (manutenção, por exemplo) e o período de indisponibilidade marcado.
   */
  async impedimento(veiculoId, saida, retorno) {
    const v = await this.buscarPorId(veiculoId);
    if (!v) return 'Veículo não encontrado';

    const inicio = String(saida).slice(0, 10);
    const fim = String(retorno || saida).slice(0, 10);

    /*
     * Dois impedimentos distintos: o registro fora da frota é decisão
     * administrativa e vale sempre; a situação é o estado operacional do
     * momento. Antes os dois devolviam a mesma frase "está inativo".
     */
    if (!v.ativo) return `O veículo ${v.placa} não faz mais parte da frota`;
    if (v.situacao && v.situacao !== 'DISPONIVEL') {
      const situacoes = {
        MANUTENCAO: 'em manutenção',
        RESERVADO: 'reservado',
        EM_USO: 'em uso'
      };
      return `O veículo ${v.placa} está ${situacoes[v.situacao] || v.situacao.toLowerCase()}`;
    }

    if (v.indisponivel_de || v.indisponivel_ate) {
      const de = v.indisponivel_de || '0001-01-01';
      const ate = v.indisponivel_ate || '9999-12-31';
      if (de <= fim && ate >= inicio) {
        const motivo = v.motivo_indisponibilidade ? ` (${v.motivo_indisponibilidade})` : '';
        return `O veículo ${v.placa} está indisponível de ${de} a ${ate}${motivo}`;
      }
    }
    return null;
  }

  /**
   * Troca a situação operacional do veículo (RF057).
   *
   * A troca é condicionada à situação de origem para a rotina automática não
   * atropelar uma mudança feita por uma pessoa entre a leitura e a gravação:
   * se o veículo saiu da manutenção e já foi reservado, a liberação não deve
   * sobrescrever a reserva. Devolve se a mudança aconteceu.
   */
  async definirSituacao(veiculoId, situacao, situacaoEsperada = null) {
    const sql = situacaoEsperada
      ? 'UPDATE veiculos SET situacao = ? WHERE id = ? AND situacao = ?'
      : 'UPDATE veiculos SET situacao = ? WHERE id = ?';
    const parametros = situacaoEsperada
      ? [situacao, veiculoId, situacaoEsperada]
      : [situacao, veiculoId];
    const resultado = await executar(sql, parametros);
    return resultado.affectedRows > 0;
  }

  /** Quantos veículos ativos estão em determinada situação (RF005). */
  async contarPorSituacao(situacao) {
    const linha = await consultarUm(
      'SELECT COUNT(*) AS total FROM veiculos WHERE ativo = 1 AND situacao = ?', [situacao]);
    return Number(linha.total);
  }

  async buscarPorPlaca(placa) {
    return consultarUm('SELECT * FROM veiculos WHERE placa = ?', [String(placa).toUpperCase().trim()]);
  }

  async atualizarQuilometragem(veiculoId, kmAnterior, kmNovo, usuarioId) {
    await executar('UPDATE veiculos SET km_atual = ? WHERE id = ?', [kmNovo, veiculoId]);
    await executar(
      'INSERT INTO km_historico (veiculo_id, km_anterior, km_novo, usuario_id) VALUES (?,?,?,?)',
      [veiculoId, kmAnterior, kmNovo, usuarioId ?? null]);
  }

  async historicoQuilometragem(veiculoId) {
    return consultar(
      `SELECT h.*, u.nome AS usuario
         FROM km_historico h LEFT JOIN usuarios u ON u.id = h.usuario_id
        WHERE h.veiculo_id = ? ORDER BY h.id DESC`, [veiculoId]);
  }

  /** Reune, num único objeto, todo o histórico do veículo (RF023). */
  async ficha(veiculoId) {
    const veiculo = await this.buscarPorId(veiculoId);
    if (!veiculo) return null;
    const [acessorios, manutencoes, abastecimentos, taxas, multas, eventos] = await Promise.all([
      consultar('SELECT * FROM acessorios WHERE veiculo_id = ?', [veiculoId]),
      consultar('SELECT * FROM manutencoes WHERE veiculo_id = ? ORDER BY data DESC', [veiculoId]),
      consultar('SELECT * FROM abastecimentos WHERE veiculo_id = ? ORDER BY data DESC', [veiculoId]),
      consultar('SELECT * FROM taxas WHERE veiculo_id = ? ORDER BY vencimento', [veiculoId]),
      consultar('SELECT * FROM multas WHERE veiculo_id = ? ORDER BY data DESC', [veiculoId]),
      consultar('SELECT * FROM eventos_veiculo WHERE veiculo_id = ? ORDER BY data DESC', [veiculoId])
    ]);
    return { veiculo, acessorios, manutencoes, abastecimentos, taxas, multas, eventos };
  }

  /** Veículos que rodaram muito desde a última manutenção registrada (RF058). */
  async semManutencaoRecente(limiteKm = 10000) {
    return consultar(
      `SELECT * FROM (
         SELECT v.placa, v.km_atual,
                v.km_atual - COALESCE((SELECT MAX(km) FROM manutencoes WHERE veiculo_id = v.id), 0) AS km_desde
           FROM veiculos v
          WHERE v.ativo = 1
       ) AS resumo
        WHERE resumo.km_desde >= ?`, [limiteKm]);
  }
}

/** Model: garagens (RF017). */
class GaragemModel extends ModeloBase {
  constructor() { super('garagens', ['nome', 'endereco', 'tipo', 'ativo'], 'nome ASC'); }
}

/** Model: acessórios do veículo (RF018). */
class AcessorioModel extends ModeloBase {
  constructor() { super('acessorios', ['veiculo_id', 'tipo', 'descricao', 'data_instalacao']); }
}

/** Model: eventos do veículo - acidentes, sinistros, vistorias (RF019). */
class EventoVeiculoModel extends ModeloBase {
  constructor() {
    super('eventos_veiculo', ['veiculo_id', 'tipo', 'data', 'descricao', 'anexo', 'registrado_por'], 'data DESC');
  }
}

export const Veiculo = new VeiculoModel();
export const Garagem = new GaragemModel();
export const Acessorio = new AcessorioModel();
export const EventoVeiculo = new EventoVeiculoModel();
