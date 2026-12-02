import { Abastecimento, Taxa, Multa, Manutencao } from '../models/Custos.js';
import { Viagem } from '../models/Viagem.js';
import { Relatorio } from '../models/Relatorio.js';
import { periodo } from '../utils/apoio.js';

/** Controller dos relatórios gerenciais (RF010, RF038 a RF042). */
export const RelatorioController = {
  /** RF038 - consumo de combustível com desvio em relação a média da frota. */
  async consumo(req, res) {
    const [de, ate] = periodo(req);
    const linhas = await Abastecimento.consumoPorVeiculo(de, ate);

    const veiculos = linhas.map((linha) => {
      const rodado = Number(linha.km_max || 0) - Number(linha.km_min || 0);
      const litros = Number(linha.litros || 0);
      const gasto = Number(linha.gasto || 0);
      const consumo = litros ? rodado / litros : 0;
      return {
        ...linha,
        litros,
        gasto,
        km_rodados: rodado,
        consumo_km_l: Number(consumo.toFixed(2)),
        custo_por_km: rodado ? Number((gasto / rodado).toFixed(2)) : 0
      };
    });

    const validos = veiculos.filter((v) => v.consumo_km_l > 0);
    const media = validos.length
      ? validos.reduce((soma, v) => soma + v.consumo_km_l, 0) / validos.length
      : 0;

    res.json({
      periodo: { de, ate },
      media_frota: Number(media.toFixed(2)),
      veiculos: veiculos.map((v) => ({
        ...v,
        desvio_percentual: media ? Number((((v.consumo_km_l - media) / media) * 100).toFixed(1)) : 0
      })),
      total_gasto: Number(veiculos.reduce((soma, v) => soma + v.gasto, 0).toFixed(2))
    });
  },

  /** RF039 - taxas e multas em aberto. */
  async pendencias(req, res) {
    const [de, ate] = periodo(req);
    const [taxas, multas] = await Promise.all([Taxa.pendentes(de, ate), Multa.naoQuitadas()]);
    res.json({ taxas, multas });
  },

  /** RF040 - situação atual da frota. */
  async frota(req, res) {
    res.json(await Relatorio.estadoDaFrota());
  },

  /** RF041 - gastos com manutenção. */
  async manutencao(req, res) {
    const [de, ate] = periodo(req);
    const [porVeiculo, porTipo, porMes] = await Promise.all([
      Manutencao.gastosPorVeiculo(de, ate),
      Manutencao.gastosPorTipo(de, ate),
      Manutencao.gastosPorMes(de, ate)
    ]);
    res.json({
      periodo: { de, ate },
      por_veiculo: porVeiculo,
      por_tipo: porTipo,
      por_mes: porMes,
      total: Number(porVeiculo.reduce((soma, v) => soma + Number(v.total || 0), 0).toFixed(2))
    });
  },

  /** RF042 - movimentação de veículos no período. */
  async movimentacao(req, res) {
    const [de, ate] = periodo(req);
    const viagens = await Viagem.movimentacao(de, ate, req.query.veiculo_id);
    res.json({
      periodo: { de, ate },
      viagens,
      total_viagens: viagens.length,
      km_total: viagens.reduce((soma, v) => soma + (v.km_percorrido > 0 ? Number(v.km_percorrido) : 0), 0)
    });
  },

  /** RF010 - dashboard de supervisão do Administrador. */
  async supervisao(req, res) {
    res.json(await Relatorio.supervisao());
  }
};
