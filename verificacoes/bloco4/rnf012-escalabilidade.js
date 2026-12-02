import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import { BASE, autenticar, cabecalhos, dataFutura, MARCA } from './comum.js';

/**
 * RNF012 - Escalabilidade.
 *
 * Métrica do requisito: pelo menos 500 usuários concorrentes e capacidade de
 * processar 1000 solicitações de veículos por dia, comprovados por teste de
 * carga com cenários de pico.
 *
 * As duas metades do requisito são perguntas diferentes e por isso viram
 * dois cenários.
 *
 * A primeira, de concorrência, é a que aperta: 500 sessões lendo ao mesmo
 * tempo contra um pool de conexões que o projeto configura em 10.
 * O resultado esperado não é "passou folgado" — é encontrar o ponto em que
 * a fila do pool começa a dominar o tempo de resposta. Esse achado vale mais
 * para a monografia do que um gráfico plano, porque é o que sustenta o plano
 * de escalabilidade que o critério também exige: se o gargalo está no pool,
 * a expansão é de configuração e de réplica de leitura, não de reescrita.
 *
 * A segunda, de vazão diária, é folgada por natureza e convém dizer por quê:
 * 1000 solicitações distribuídas em um dia são pouco mais de 11 por minuto
 * em média. Medir isso em ritmo real levaria 24 horas e não provaria nada.
 * O cenário comprime: cria as 1000 o mais rápido que a API aceita e mede
 * quanto tempo levou. Se cabem em minutos, a capacidade diária está
 * demonstrada com margem — e o número de minutos é a margem.
 */

const criadas = new Counter('solicitacoes_criadas');
const tempoCriacao = new Trend('tempo_criacao_solicitacao', true);

/* Quantas solicitações o cenário de vazão cria. Reduza para não encher a base de desenvolvimento. */
const TOTAL_ESCRITA = Number(__ENV.TOTAL || 1000);

export const options = {
  scenarios: {
    /* Cenário 1: concorrência de leitura, até os 500 do requisito. */
    pico_concorrencia: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 100 },
        { duration: '30s', target: 250 },
        { duration: '30s', target: 500 },
        { duration: '2m',  target: 500 },  // patamar de pico: é daqui que sai o número
        { duration: '30s', target: 0 }
      ],
      gracefulRampDown: '30s',
      exec: 'lerSobCarga'
    },

    /*
     * Cenário 2: vazão de escrita, começando depois que o de leitura termina.
     * Simultâneos, um contaminaria o outro — a lentidão da escrita apareceria
     * como lentidão de leitura e não se saberia de onde veio.
     *
     * O início é 4m40s, e não 4m: as etapas de leitura somam 4 minutos, mas o
     * gracefulRampDown dá até 30 segundos a mais para as requisições em curso
     * terminarem. Começando em 4m exato, os dois cenários se sobreporiam
     * justamente na cauda, que é onde estão as respostas mais lentas.
     */
    vazao_diaria: {
      executor: 'shared-iterations',
      vus: 20,
      iterations: TOTAL_ESCRITA,
      maxDuration: '30m',
      startTime: '4m40s',
      exec: 'criarSolicitacao'
    }
  },

  /*
   * Os limites do pico são deliberadamente mais largos que os do RNF001.
   * Pico não é condição normal: o requisito de 3 segundos vale para o uso
   * cotidiano, e exigir o mesmo com 500 sessões simultâneas seria somar uma
   * condição que nenhum dos dois requisitos escreve. O que o pico tem de
   * cumprir é não derrubar o sistema — por isso a taxa de erro é o limite
   * mais apertado aqui.
   */
  thresholds: {
    'http_req_failed{cenario:leitura}': ['rate<0.05'],
    'http_req_duration{cenario:leitura}': ['p(95)<10000'],
    'solicitacoes_criadas': [`count>=${Math.floor(TOTAL_ESCRITA * 0.99)}`],
    'tempo_criacao_solicitacao': ['p(95)<5000']
  },

  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max']
};

export function setup() {
  return {
    coordenacao: autenticar('COORDENACAO'),
    solicitante: autenticar('SOLICITANTE')
  };
}

/** Cenário de concorrência: o que 500 sessões fazem de fato é ler. */
export function lerSobCarga(dados) {
  const t = { cenario: 'leitura' };
  http.get(`${BASE}/dashboard`, { ...cabecalhos(dados.coordenacao), tags: { ...t, rota: 'painel' } });
  http.get(`${BASE}/viagens?por_pagina=200`, { ...cabecalhos(dados.coordenacao), tags: { ...t, rota: 'calendario' } });
  http.get(`${BASE}/solicitacoes`, { ...cabecalhos(dados.solicitante), tags: { ...t, rota: 'solicitacoes' } });
  sleep(1 + Math.random() * 2);
}

/** Cenário de vazão: cria solicitação de verdade, passando pelas regras de negócio. */
export function criarSolicitacao(dados) {
  /*
   * O identificador combina o usuário virtual e a iteração, e não a iteração
   * sozinha. No k6, __ITER conta por VU: com 20 usuários virtuais, vinte
   * deles chegariam à iteração 5 e gerariam o mesmo destino na mesma data.
   *
   * Isso não produziria apenas dado repetido — produziria medição falsa. A
   * regra de duplicata do sistema recusa, com HTTP 409, pedido do mesmo
   * solicitante para o mesmo destino e horário feito nos últimos 120
   * segundos, que é justamente a janela em que este teste roda. A maior
   * parte das criações seria recusada e o teste concluiria que o sistema não
   * dá conta da vazão, quando na verdade ele estaria defendendo a base de
   * duplicação, corretamente.
   *
   * As datas também variam: mil solicitações para o mesmo dia cairiam todas
   * na mesma validação de conflito de agenda e no mesmo ponto do índice,
   * medindo um caso que não acontece na operação real.
   */
  const unico = `${__VU}-${__ITER}`;
  const dias = 8 + ((__VU * 7 + __ITER) % 60);
  const corpo = JSON.stringify({
    data_saida: dataFutura(dias, 8 + (__ITER % 8)),
    data_retorno: dataFutura(dias, 17),
    origem: 'Campus Paricarana - UFRR',
    destino: `${MARCA} destino ${unico}`,
    finalidade: 'Teste de vazão do RNF012',
    justificativa: 'Registro criado por teste de carga automatizado.',
    passageiros: [{ nome: 'Ana Paula Ribeiro' }]
  });

  const r = http.post(`${BASE}/solicitacoes`, corpo, {
    ...cabecalhos(dados.solicitante),
    tags: { cenario: 'escrita', rota: 'criar_solicitacao' }
  });

  const ok = check(r, {
    'solicitação criada (HTTP 200 ou 201)': (x) => x.status === 200 || x.status === 201
  });
  if (ok) {
    criadas.add(1);
    tempoCriacao.add(r.timings.duration);
  } else if (__ITER < 3) {
    /* Só as primeiras falhas vão para o console: mil linhas de erro igual não informam. */
    console.error(`Criação falhou (VU ${__VU}, iteração ${__ITER}): `
      + `HTTP ${r.status} — ${String(r.body).slice(0, 300)}`);
  }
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

export function handleSummary(d) {
  const m = d.metrics;
  const num = (v) => (v === undefined ? '—' : Math.round(v));
  const criadasTotal = m.solicitacoes_criadas?.values.count ?? 0;

  const texto = '\n=== RNF012, escalabilidade ===\n\n'
    + '-- Cenário 1: 500 usuários concorrentes (leitura) --\n'
    + `  p95 no pico: ${num(m['http_req_duration{cenario:leitura}']?.values['p(95)'])} ms\n`
    + `  p99 no pico: ${num(m['http_req_duration{cenario:leitura}']?.values['p(99)'])} ms\n`
    + `  taxa de erro: ${((m['http_req_failed{cenario:leitura}']?.values.rate ?? 0) * 100).toFixed(2)}%\n`
    + `  requisições: ${num(m.http_reqs?.values.count)}\n\n`
    + '-- Cenário 2: vazão de criação de solicitações --\n'
    + `  criadas com sucesso: ${criadasTotal} de ${TOTAL_ESCRITA}\n`
    + `  p95 por criação: ${num(m.tempo_criacao_solicitacao?.values['p(95)'])} ms\n`
    + `  alvo do requisito: 1000 por dia\n\n`
    + `  Observação: o projeto configura o pool de conexões em 10\n`
    + `  (server/src/config/banco.js). Se o p95 do pico subir muito acima do\n`
    + `  p95 da carga nominal do RNF001, a fila do pool é a primeira suspeita,\n`
    + `  e o caminho é subir o limite e repetir a medição.\n\n`
    + `  Limpe os registros de teste com: npm run carga:limpar\n`
    + `  Detalhe em verificacoes/bloco4/evidencias/rnf012-resultado.json\n`;

  const conteudo = JSON.stringify(d, null, 2);
  return {
    [`verificacoes/bloco4/evidencias/rnf012-${marca()}.json`]: conteudo,
    'verificacoes/bloco4/evidencias/rnf012-ultimo.json': conteudo,
    stdout: texto
  };
}
