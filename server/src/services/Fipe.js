import { ErroApp } from '../utils/ErroApp.js';

/**
 * RF016 - consulta à tabela FIPE.
 *
 * Usa a API pública mantida em parallelum.com.br, que espelha a tabela da
 * Fundação Instituto de Pesquisas Econômicas. A consulta é encadeada: marcas,
 * depois modelos da marca, depois anos do modelo, e por fim o valor.
 *
 * O resultado é guardado em memória por algumas horas porque a lista de marcas
 * e modelos praticamente não muda dentro de um mesmo dia, e isso evita bater na
 * API a cada abertura do formulário.
 *
 * Quando não há internet, o erro é traduzido para uma mensagem que a interface
 * exibe sem quebrar: os campos continuam preenchíveis à mão.
 */

const BASE = 'https://parallelum.com.br/fipe/api/v1';
const TEMPO_CACHE = 6 * 60 * 60 * 1000;   // 6 horas
const TEMPO_LIMITE = 8000;                // 8 segundos por requisição

const cache = new Map();

async function buscar(caminho) {
  const guardado = cache.get(caminho);
  if (guardado && Date.now() - guardado.em < TEMPO_CACHE) return guardado.dados;

  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE);
  try {
    const resposta = await fetch(`${BASE}${caminho}`, { signal: controle.signal });
    if (!resposta.ok) {
      throw new ErroApp('A tabela FIPE não respondeu como esperado. Preencha os campos manualmente.', 502);
    }
    const dados = await resposta.json();
    cache.set(caminho, { em: Date.now(), dados });
    return dados;
  } catch (erro) {
    if (erro instanceof ErroApp) throw erro;
    throw new ErroApp(
      'Não foi possível consultar a tabela FIPE agora. Verifique a conexão ou preencha os campos manualmente.',
      503);
  } finally {
    clearTimeout(relogio);
  }
}

/** A API separa por tipo: 1 carros, 2 motos, 3 caminhões. */
const TIPOS = { carros: 'carros', motos: 'motos', caminhoes: 'caminhoes' };
const tipoValido = (t) => TIPOS[t] || 'carros';

export const Fipe = {
  async marcas(tipo) {
    const lista = await buscar(`/${tipoValido(tipo)}/marcas`);
    return lista.map((m) => ({ codigo: m.codigo, nome: m.nome }));
  },

  async modelos(tipo, marca) {
    const dados = await buscar(`/${tipoValido(tipo)}/marcas/${marca}/modelos`);
    return (dados.modelos || []).map((m) => ({ codigo: m.codigo, nome: m.nome }));
  },

  async anos(tipo, marca, modelo) {
    const lista = await buscar(`/${tipoValido(tipo)}/marcas/${marca}/modelos/${modelo}/anos`);
    return lista.map((a) => ({ codigo: a.codigo, nome: a.nome }));
  },

  /**
   * Traz o registro completo, já no formato que o cadastro de veículo usa.
   *
   * A FIPE marca o veículo zero quilômetro com o ano 32000, que não é um ano
   * de verdade. Nesse caso o campo volta vazio e o sinalizador zero_km avisa a
   * interface, para não gravar "32000" no cadastro.
   */
  async detalhe(tipo, marca, modelo, ano) {
    const d = await buscar(`/${tipoValido(tipo)}/marcas/${marca}/modelos/${modelo}/anos/${ano}`);
    const anoModelo = Number(d.AnoModelo) || null;
    const zeroKm = anoModelo === 32000;
    return {
      marca: d.Marca,
      modelo: d.Modelo,
      ano: zeroKm ? null : anoModelo,
      zero_km: zeroKm,
      combustivel: d.Combustivel,
      codigo_fipe: d.CodigoFipe,
      valor: d.Valor,
      referencia: d.MesReferencia
    };
  }
};
