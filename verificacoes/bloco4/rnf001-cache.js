import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTAS } from '../contas.js';

/**
 * RNF001 - efeito do cache nas consultas de leitura pesada.
 *
 * O critério do requisito pede, além dos tempos-alvo, "implementação de
 * caching para endpoints de leitura pesada". Implementar e afirmar que está
 * lá não é verificar: o defeito comum em cache não é a ausência, é o cache
 * que nunca acerta — chave mal montada, validade curta demais, invalidação
 * ampla demais —, e nesse caso o sistema paga o custo e não colhe o ganho.
 *
 * O que se mede aqui são três coisas distintas, e as três importam:
 *
 *   1. Que a segunda chamada seja servida do cache, e não do banco. O
 *      cabeçalho X-Cache diz isso sem ambiguidade.
 *   2. Quanto tempo a resposta guardada economiza, em relação à que refaz a
 *      agregação. É o número que vai à Seção 5.
 *   3. Que uma escrita descarte o cache. Sem esta terceira, as duas primeiras
 *      descreveriam um sistema rápido e errado — que devolve número velho a
 *      quem acabou de lançar um abastecimento.
 *
 * Uso: npm run rnf001:cache
 */

const API = `http://localhost:${process.env.PORT || 3333}/api`;
const SENHA = 'jabcar123';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

/*
 * As rotas medidas são as que agregam período.
 *
 * Cada uma percorre meses de lançamentos com soma e agrupamento, que é o que
 * "leitura pesada" significa neste sistema. Rotas que leem uma linha por
 * identificador não entram: nelas o cache não teria o que economizar.
 */
const ROTAS = [
  ['/relatorios/consumo', 'consumo por veículo'],
  ['/relatorios/frota', 'situação da frota'],
  ['/relatorios/manutencao', 'manutenções por período'],
  ['/relatorios/pendencias', 'pendências abertas'],
  ['/relatorios/movimentacao', 'movimentação de viagens']
];

const ok = (t, d) => console.log(`  ok      ${t}${d ? ` — ${d}` : ''}`);
const falha = (t, d) => { problemas.push(t); console.log(`  FALHA   ${t}${d ? ` — ${d}` : ''}`); };
const problemas = [];

async function entrar(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA })
  });
  if (!r.ok) throw new Error(`login de ${email} falhou: HTTP ${r.status}`);
  return (await r.json()).token;
}

/** Uma chamada, com o tempo e a origem da resposta. */
async function medir(caminho, token) {
  const t0 = process.hrtime.bigint();
  const r = await fetch(`${API}${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  await r.text();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms, origem: r.headers.get('x-cache') || 'sem cabeçalho', status: r.status };
}

/*
 * A mediana de várias repetições, e não uma leitura só.
 *
 * Uma medição isolada em escala de milissegundos é dominada por ruído de
 * agendamento do sistema operacional. A mediana descarta o pico ocasional sem
 * precisar de estatística mais pesada, e é suficiente para a comparação entre
 * dois estados que aqui interessa.
 */
const mediana = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Descarta o cache por meio de uma escrita real.
 *
 * Não há rota para esvaziar o cache, e não deveria haver: uma rota dessas
 * seria um jeito de qualquer usuário autenticado forçar o sistema a refazer
 * todas as agregações. O caminho legítimo é provocar o que o sistema já trata
 * como motivo para descartar — um cadastro, que é criado e removido em
 * seguida.
 */
async function esvaziarCache(token) {
  const criar = await fetch(`${API}/garagens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: '[RNF001] Esvaziar cache', endereco: 'Verificação automatizada' })
  });
  if (!criar.ok) {
    throw new Error(`não foi possível esvaziar o cache antes de medir: HTTP ${criar.status}`);
  }
  const { id } = await criar.json();
  if (id) {
    await fetch(`${API}/garagens/${id}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
    }).catch(() => {});
  }
}

async function principal() {
  console.log('='.repeat(70));
  console.log('RNF001 — efeito do cache nas consultas de leitura pesada');
  console.log('='.repeat(70));
  console.log(`  API: ${API}`);

  const token = await entrar(CONTAS.COORDENACAO);
  const REPETICOES = 7;
  const medicoes = [];

  console.log('\n[1] Tempo sem cache (primeira chamada) e com cache (chamadas seguintes)');
  console.log('  ' + '-'.repeat(66));

  /*
   * Esvazia o cache antes de medir, com uma escrita que de fato acontece.
   *
   * A primeira versão deste teste usava uma requisição propositalmente
   * inválida para provocar a invalidação, e ela não provocava nada: o
   * middleware só descarta o cache depois de uma escrita bem-sucedida, que é
   * o comportamento correto. O resultado era medir como "sem cache" rotas que
   * já estavam quentes de uma execução anterior ou do uso da tela — e duas
   * das cinco apareciam servidas do cache na chamada que deveria ser a
   * primeira.
   *
   * Uma invalidação só basta para as cinco rotas: cada uma tem chave própria,
   * e o descarte é total.
   */
  await esvaziarCache(token);

  for (const [caminho, descricao] of ROTAS) {
    const frio = await medir(caminho, token);
    if (frio.status !== 200) {
      falha(`${descricao}: HTTP ${frio.status}`);
      continue;
    }
    if (frio.origem !== 'MISS') {
      falha(`${descricao}: a primeira chamada deveria vir do banco`, `veio ${frio.origem}`);
    }

    const quentes = [];
    let todasDoCache = true;
    for (let i = 0; i < REPETICOES; i++) {
      const q = await medir(caminho, token);
      if (q.origem !== 'HIT') todasDoCache = false;
      quentes.push(q.ms);
    }

    const quente = mediana(quentes);
    const ganho = frio.ms > 0 ? (1 - quente / frio.ms) * 100 : 0;

    medicoes.push({ rota: caminho, descricao, sem_cache_ms: Number(frio.ms.toFixed(2)),
      com_cache_ms: Number(quente.toFixed(2)), reducao_percentual: Number(ganho.toFixed(1)),
      repeticoes: REPETICOES, todas_do_cache: todasDoCache });

    const marca = todasDoCache ? 'ok   ' : 'ATEN.';
    console.log(`  ${marca} ${descricao.padEnd(26)} sem cache ${frio.ms.toFixed(1).padStart(7)} ms  `
      + `com cache ${quente.toFixed(1).padStart(6)} ms  redução ${ganho.toFixed(1).padStart(5)}%`);

    if (!todasDoCache) {
      falha(`${descricao}: nem todas as repetições vieram do cache`);
    }
  }

  /* ---------- a invalidação ---------- */
  console.log('\n[2] A escrita descarta o cache');
  console.log('  ' + '-'.repeat(66));

  const [primeira] = ROTAS;
  await medir(primeira[0], token);
  const antes = await medir(primeira[0], token);


  if (antes.origem === 'HIT') ok('a rota está em cache antes da escrita');
  else falha('a rota deveria estar em cache antes da escrita', `veio ${antes.origem}`);

  /*
   * A escrita é um cadastro real, e não uma chamada inventada.
   *
   * Uma requisição que falha não dispara a invalidação — e nem deveria, já
   * que nada mudou. Para verificar a invalidação é preciso que algo mude de
   * fato, e por isso o registro é criado e removido em seguida.
   */
  const cadastro = await fetch(`${API}/garagens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ nome: '[RNF001] Garagem de verificação', endereco: 'Verificação automatizada' })
  });

  if (!cadastro.ok) {
    falha('não foi possível criar o registro de teste', `HTTP ${cadastro.status}`);
  } else {
    const criado = await cadastro.json();
    const depois = await medir(primeira[0], token);

    if (depois.origem === 'MISS') {
      ok('a escrita descartou o cache', 'a consulta seguinte voltou ao banco');
    } else {
      falha('a escrita NÃO descartou o cache',
        `a consulta seguinte veio do cache, com ${depois.origem}. `
        + 'O relatório mostraria números anteriores ao lançamento.');
    }

    if (criado?.id) {
      await fetch(`${API}/garagens/${criado.id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {});
    }
  }

  /* ---------- resultado ---------- */
  const comGanho = medicoes.filter((m) => m.reducao_percentual > 0);
  const reducaoMediana = comGanho.length
    ? mediana(comGanho.map((m) => m.reducao_percentual)) : 0;

  const resultado = {
    data: new Date().toISOString(),
    api: API,
    repeticoes_por_rota: REPETICOES,
    medicoes,
    reducao_mediana_percentual: Number(reducaoMediana.toFixed(1)),
    rotas_servidas_do_cache: medicoes.filter((m) => m.todas_do_cache).length,
    rotas_medidas: medicoes.length,
    problemas
  };

  fs.mkdirSync(path.join(RAIZ, 'evidencias'), { recursive: true });
  fs.writeFileSync(path.join(RAIZ, 'evidencias', 'rnf001-cache.json'),
    JSON.stringify(resultado, null, 2), 'utf8');

  console.log('\n' + '='.repeat(70));
  console.log(`  ${resultado.rotas_servidas_do_cache} de ${resultado.rotas_medidas} rotas servidas `
    + `do cache em todas as repetições.`);
  console.log(`  Redução mediana do tempo de resposta: ${resultado.reducao_mediana_percentual}%.`);
  console.log('\n  Evidência em bloco4/evidencias/rnf001-cache.json');

  if (problemas.length) {
    console.log(`\n  ${problemas.length} problema(s): ${problemas.join('; ')}\n`);
    process.exitCode = 1;
  } else {
    console.log('\n  Cache implementado, efetivo e invalidado na escrita.\n');
  }
}

principal().catch((e) => {
  console.error(`\n  Falha: ${e.message}`);
  console.error('  A API precisa estar no ar para esta verificação.\n');
  process.exitCode = 1;
});
