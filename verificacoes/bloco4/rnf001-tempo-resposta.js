import { group, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import { autenticar, ler } from './comum.js';

/**
 * RNF001 - Tempo de Resposta, sob carga nominal.
 *
 * Métrica do requisito: rotas críticas (calendário e criação de
 * solicitação) em até 3 segundos; consultas e operações gerais em até 5
 * segundos, em condições normais.
 *
 * "Condições normais" precisa de um número, e o requisito não dá. O adotado
 * aqui são 40 usuários simultâneos, derivado do próprio sistema: a frota
 * atende uma instituição cujo quadro de pessoas que solicitam veículo é da
 * ordem de algumas centenas, e a proporção que está com a tela aberta ao
 * mesmo tempo, num dia de trabalho, é uma fração disso. Quarenta é uma
 * estimativa folgada de uso cotidiano — o cenário de pico, com os 500 do
 * RNF012, é medido no script ao lado, e é outra pergunta.
 *
 * A medição usa o percentil 95 e não a média. A média esconde justamente o
 * caso que incomoda: noventa respostas instantâneas e dez de oito segundos
 * dão média de um segundo e meio, dentro do alvo, enquanto uma pessoa em
 * cada dez espera oito. O percentil 95 responde "qual é a espera que quase
 * ninguém ultrapassa", que é o que o requisito quer dizer.
 */

const criticas = new Trend('tempo_rotas_criticas', true);
const gerais = new Trend('tempo_rotas_gerais', true);

export const options = {
  scenarios: {
    carga_nominal: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 40 },  // subida suave, para não medir aquecimento
        { duration: '2m',  target: 40 },  // patamar: é daqui que sai o número
        { duration: '20s', target: 0 }
      ],
      gracefulRampDown: '20s'
    }
  },

  /*
   * Os limites do requisito viram condição de aprovação do próprio teste: o
   * k6 devolve código de saída diferente de zero se qualquer um for
   * estourado, o que torna o resultado binário e citável na monografia sem
   * depender de quem lê o gráfico.
   */
  thresholds: {
    'tempo_rotas_criticas': ['p(95)<3000'],
    'tempo_rotas_gerais':   ['p(95)<5000'],
    'http_req_failed':      ['rate<0.01'],
    /* Por rota, para que a tabela do relatório aponte a responsável. */
    'http_req_duration{rota:calendario}':   ['p(95)<3000'],
    'http_req_duration{rota:solicitacoes}': ['p(95)<3000'],
    'http_req_duration{rota:painel}':       ['p(95)<5000'],
    'http_req_duration{rota:frota}':        ['p(95)<5000'],
    'http_req_duration{rota:relatorio}':    ['p(95)<5000']
  },

  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max']
};

export function setup() {
  return {
    coordenacao: autenticar('COORDENACAO'),
    solicitante: autenticar('SOLICITANTE')
  };
}

export default function (dados) {
  /*
   * Mistura de perfis na mesma execução. Medir só com ADMIN daria um número
   * otimista: o painel do solicitante faz quatro contagens e o da
   * coordenação faz sete mais a geração de alertas, que varre cinco tabelas.
   * Sob carga real os dois disputam o mesmo pool de conexões.
   */
  const coord = dados.coordenacao;
  const sol = dados.solicitante;

  group('rotas críticas (alvo 3s)', () => {
    /* O calendário carrega até 200 viagens de uma vez — é a leitura mais pesada da tela. */
    criticas.add(ler('calendario', '/viagens?por_pagina=200', coord).timings.duration);
    criticas.add(ler('solicitacoes', '/solicitacoes', sol).timings.duration);
    /* As opções alimentam o formulário de nova solicitação; sem elas o fluxo trava. */
    criticas.add(ler('solicitacoes', '/solicitacoes/opcoes', sol).timings.duration);
  });

  group('consultas gerais (alvo 5s)', () => {
    gerais.add(ler('painel', '/dashboard', coord).timings.duration);
    gerais.add(ler('frota', '/veiculos', coord).timings.duration);
    gerais.add(ler('relatorio', '/relatorios/movimentacao', coord).timings.duration);
  });

  /*
   * Pausa entre as rodadas. Sem ela os usuários virtuais disparariam em laço
   * fechado e o teste mediria a vazão máxima da máquina, não o tempo de
   * resposta com gente usando a tela: uma pessoa lê o que apareceu antes de
   * clicar de novo.
   */
  sleep(1 + Math.random() * 2);
}

/*
 * Nome de arquivo com marca de tempo, para que uma execução não apague a
 * anterior.
 *
 * A primeira versão gravava sempre no mesmo nome, e isso produziu uma
 * divergência real: a planilha registrou os números de uma execução e o
 * arquivo guardava os de outra, feita depois. Para a monografia isso é pior
 * que não ter arquivo — é ter arquivo que contradiz o texto, sem que
 * nenhuma das duas medições esteja errada.
 *
 * O arquivo "-ultimo" é escrito junto, com conteúdo idêntico, para que
 * exista um caminho estável a que o texto possa se referir.
 */
function marca() {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

export function handleSummary(dados) {
  const conteudo = JSON.stringify(dados, null, 2);
  return {
    [`verificacoes/bloco4/evidencias/rnf001-${marca()}.json`]: conteudo,
    'verificacoes/bloco4/evidencias/rnf001-ultimo.json': conteudo,
    stdout: resumir(dados)
  };
}

function resumir(d) {
  const linha = (nome, m, alvo) => {
    if (!m) return '';
    const p95 = m.values['p(95)'];
    return `  ${nome.padEnd(22)} p95 ${String(Math.round(p95)).padStart(6)} ms  `
      + `alvo ${alvo} ms  ${p95 < alvo ? 'dentro' : 'ACIMA'}\n`;
  };
  return '\n=== RNF001, tempo de resposta sob carga nominal (40 usuários) ===\n'
    + linha('rotas críticas', d.metrics.tempo_rotas_criticas, 3000)
    + linha('consultas gerais', d.metrics.tempo_rotas_gerais, 5000)
    + `\n  requisições: ${d.metrics.http_reqs?.values.count ?? 0}`
    + `   falhas: ${((d.metrics.http_req_failed?.values.rate ?? 0) * 100).toFixed(2)}%\n`
    + '\n  Detalhe por rota em verificacoes/bloco4/evidencias/rnf001-resultado.json\n';
}
