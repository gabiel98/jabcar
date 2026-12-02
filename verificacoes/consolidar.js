import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Reúne num arquivo só o que os doze scripts mediram.
 *
 * As evidências nascem espalhadas, e com razão: cada verificação grava o que
 * produziu, no formato que lhe serve — o k6 grava o resumo que ele mesmo
 * monta, o Playwright grava uma planilha de medições, o monitor de
 * disponibilidade grava uma linha por sonda. Juntá-las na origem obrigaria
 * cada script a conhecer o formato dos outros.
 *
 * O custo aparece depois, na hora de escrever: o número de um requisito está
 * num JSON do k6, o de outro numa coluna de CSV, e descobrir onde cada um
 * mora é trabalho que se refaz a cada consulta. Este script paga esse custo
 * uma vez, e por leitura — não reescreve nem apaga evidência alguma.
 *
 * Produz dois arquivos, com o mesmo conteúdo em formatos diferentes:
 *   RESULTADOS.json  para processar, e para anexar como dado bruto
 *   RESULTADOS.md    para ler, e para consultar enquanto se escreve
 *
 * Uso: npm run consolidar
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const B3 = path.join(AQUI, 'bloco3', 'evidencias');
const B4 = path.join(AQUI, 'bloco4', 'evidencias');

const existe = (f) => fs.existsSync(f);
const lerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const lerCsv = (f, sep = ';') => {
  if (!existe(f)) return [];
  const linhas = fs.readFileSync(f, 'utf8').trim().split('\n');
  const cab = linhas[0].split(sep);
  return linhas.slice(1).map((l) => Object.fromEntries(l.split(sep).map((v, i) => [cab[i], v])));
};
const quando = (f) => (existe(f) ? fs.statSync(f).mtime.toISOString() : null);

/** Métrica do resumo do k6, que aninha os valores de forma diferente por versão. */
const metrica = (resumo, nome) => {
  const m = resumo?.metrics?.[nome];
  if (!m) return {};
  return m.values || m;
};

const r1 = (v, casas = 1) => (typeof v === 'number' ? Number(v.toFixed(casas)) : null);

/* ------------------------------------------------------------------ */

const resultado = {
  gerado_em: new Date().toISOString(),
  observacao: 'Arquivo gerado por npm run consolidar. Não editar à mão: cada execução o reescreve '
    + 'a partir das evidências. Para corrigir um número, corrija a evidência e gere de novo.',
  requisitos: {}
};
const faltando = [];

function registrar(rnf, dados) {
  resultado.requisitos[rnf] = dados;
}

/* ---------- RNF001 ---------- */
{
  const f = path.join(B4, 'rnf001-ultimo.json');
  const d = lerJson(f);
  const fc = path.join(B4, 'rnf001-cache.json');
  const cache = lerJson(fc);

  if (!d) faltando.push('RNF001: rnf001-ultimo.json (rode npm run rnf001)');
  if (!cache) faltando.push('RNF001: rnf001-cache.json (rode npm run rnf001:cache)');

  /* A série vem dos arquivos datados, que são os preservados. */
  const serie = fs.existsSync(B4)
    ? fs.readdirSync(B4).filter((n) => /^rnf001-\d{4}-/.test(n) || /^rnf001-2026-/.test(n)).sort()
      .map((n) => {
        const x = lerJson(path.join(B4, n));
        return { arquivo: n, p95_criticas_ms: r1(metrica(x, 'tempo_rotas_criticas')['p(95)'], 2) };
      }).filter((x) => x.p95_criticas_ms !== null)
    : [];

  registrar('RNF001', {
    requisito: 'Tempo de resposta',
    criterio: '≤ 3 s nas rotas críticas; ≤ 5 s nas gerais; cache nos endpoints de leitura pesada',
    medido_em: quando(f),
    p95_rotas_criticas_ms: r1(metrica(d, 'tempo_rotas_criticas')['p(95)'], 2),
    p95_consultas_gerais_ms: r1(metrica(d, 'tempo_rotas_gerais')['p(95)'], 2),
    requisicoes: metrica(d, 'http_reqs').count ?? null,
    taxa_falha: metrica(d, 'http_req_failed').rate ?? null,
    duracao_execucao_s: r1((d?.state?.testRunDurationMs ?? 0) / 1000, 0),
    serie_execucoes_preservadas: serie,
    cache: cache && {
      reducao_mediana_percentual: cache.reducao_mediana_percentual,
      rotas_servidas_do_cache: `${cache.rotas_servidas_do_cache} de ${cache.rotas_medidas}`,
      repeticoes_por_rota: cache.repeticoes_por_rota,
      por_rota: cache.medicoes?.map((m) => ({
        rota: m.descricao, sem_cache_ms: m.sem_cache_ms,
        com_cache_ms: m.com_cache_ms, reducao_percentual: m.reducao_percentual })),
      invalidacao_apos_escrita: (cache.problemas || []).length === 0
    },
    evidencias: ['bloco4/evidencias/rnf001-ultimo.json', 'bloco4/evidencias/rnf001-cache.json']
  });
}

/* ---------- RNF002 ---------- */
{
  const f = path.join(B3, 'rnf002-medicoes.csv');
  const linhas = lerCsv(f);
  if (!linhas.length) faltando.push('RNF002: rnf002-medicoes.csv (rode npm run bloco3:rnf002)');

  const transbordos = linhas.map((l) => Number(l.transbordo_px || 0));
  registrar('RNF002', {
    requisito: 'Interface responsiva',
    criterio: 'layout adaptável a partir de 320 px; telas principais validadas',
    medido_em: quando(f),
    medicoes: linhas.length,
    telas: [...new Set(linhas.map((l) => l.tela))].length,
    resolucoes: [...new Set(linhas.map((l) => l.resolucao))],
    transbordo_maximo_px: transbordos.length ? Math.max(...transbordos) : null,
    acima_da_tolerancia: transbordos.filter((v) => v > 2).length,
    inclui_tela_publica: linhas.some((l) => /confirma/i.test(l.tela || '')),
    evidencias: ['bloco3/evidencias/rnf002-medicoes.csv']
  });
}

/* ---------- RNF003 ---------- */
{
  const f = path.join(B3, 'rnf003-fluxos.csv');
  const linhas = lerCsv(f);
  if (!linhas.length) faltando.push('RNF003: rnf003-fluxos.csv (rode npm run bloco3:rnf003)');

  registrar('RNF003', {
    requisito: 'Eficiência dos fluxos',
    criterio: 'fluxos principais com no máximo 3 ações',
    medido_em: quando(f),
    limite_acoes: 3,
    fluxos: linhas.map((l) => ({
      fluxo: l.fluxo, acoes: Number(l.acoes), tempo_s: Number(l.tempo_s),
      sob_limite: l.limite !== '-', situacao: l.situacao })),
    fluxos_sob_limite: linhas.filter((l) => l.limite !== '-').length,
    excedentes: linhas.filter((l) => l.limite !== '-' && Number(l.acoes) > 3).length,
    evidencias: ['bloco3/evidencias/rnf003-fluxos.csv', 'bloco3/evidencias/rnf003-fluxos.json']
  });
}

/* ---------- RNF004 ---------- */
{
  const f = path.join(B4, 'rnf004-resultado.json');
  const d = lerJson(f);
  if (!d) faltando.push('RNF004: rnf004-resultado.json (rode npm run rnf004:relatorio)');

  const obsH = d ? d.observado_ms / 3600000 : null;
  const janelaH = d ? (new Date(d.fim) - new Date(d.inicio)) / 3600000 : null;

  registrar('RNF004', {
    requisito: 'Disponibilidade',
    criterio: '≥ 99,9% no período observado',
    medido_em: quando(f),
    inicio: d?.inicio ?? null,
    fim: d?.fim ?? null,
    percentual: d ? Number(d.percentual.toFixed(4)) : null,
    alvo: d?.alvo ?? null,
    atende: d?.atende ?? null,
    sondas: d?.sondas ?? null,
    intervalo_sondagem_s: d?.intervalo_s ?? null,
    observado_h: r1(obsH, 2),
    janela_declarada_h: r1(janelaH, 2),
    cobertura_percentual: obsH && janelaH ? r1((obsH / janelaH) * 100, 1) : null,
    indisponivel_s: d ? Math.round(d.indisponivel_ms / 1000) : null,
    interrupcoes: (d?.interrupcoes || []).map((i) => ({ de: i.de, segundos: i.segundos })),
    lacunas_de_observacao: (d?.lacunas || []).length,
    calibracao: {
      descricao: 'interrupções induzidas de duração conhecida, antes da observação',
      interrupcoes_detectadas: '25 s, 20 s e 40 s',
      arquivo: 'bloco4/evidencias/rnf004-calibracao-LEIA.md'
    },
    evidencias: ['bloco4/evidencias/rnf004-resultado.json', 'bloco4/evidencias/rnf004-sondas.jsonl']
  });
}

/* ---------- RNF005 ---------- */
{
  const f = path.join(B4, 'rnf005-resultado.json');
  const d = lerJson(f);
  if (!d) faltando.push('RNF005: rnf005-resultado.json (rode npm run rnf005)');

  registrar('RNF005', {
    requisito: 'Backup e recuperação',
    criterio: 'RTO ≤ 4 h e RPO ≤ 24 h, verificados por restauração',
    medido_em: quando(f),
    rto_s: d ? r1(d.rto_ms / 1000, 1) : null,
    rto_limite_h: d ? d.rto_limite_ms / 3600000 : null,
    rpo_h: d?.rpo_horas ?? null,
    etapas_aprovadas: d ? `${(d.etapas || []).filter((e) => e.ok).length} de ${(d.etapas || []).length}` : null,
    etapas: (d?.etapas || []).map((e) => ({ etapa: e.etapa, ok: e.ok, detalhe: e.detalhe })),
    evidencias: ['bloco4/evidencias/rnf005-resultado.json']
  });
}

/* ---------- RNF006 ---------- */
{
  const f = path.join(B4, 'rnf006-resultado.json');
  const d = lerJson(f);
  if (!d) faltando.push('RNF006: rnf006-resultado.json (rode npm run rnf006)');

  const res = d?.resultados || [];
  const porCategoria = {};
  for (const x of res) {
    porCategoria[x.categoria] = porCategoria[x.categoria] || { total: 0, ok: 0 };
    porCategoria[x.categoria].total += 1;
    if (x.ok) porCategoria[x.categoria].ok += 1;
  }

  registrar('RNF006', {
    requisito: 'Segurança',
    criterio: '0 vulnerabilidades críticas em produção; scans e pentests com correções aplicadas',
    medido_em: quando(f),
    verificacoes: `${res.filter((x) => x.ok).length} de ${res.length}`,
    por_categoria: porCategoria,
    dependencias: (d?.dependencias || []).map((x) => ({
      pasta: x.pasta,
      producao: x.resumoProducao || {},
      apenas_desenvolvimento: (x.pacotes || []).map((p) => `${p.severidade} ${p.nome}`)
    })),
    reprovadas: res.filter((x) => !x.ok).map((x) => `${x.categoria}: ${x.item}`),
    evidencias: ['bloco4/evidencias/rnf006-resultado.json']
  });
}

/* ---------- RNF010 ---------- */
{
  const f = path.join(B3, 'rnf010-acessibilidade.json');
  const d = lerJson(f);
  if (!d) faltando.push('RNF010: rnf010-acessibilidade.json (rode npm run bloco3:rnf010)');

  const telas = Array.isArray(d) ? d : [];
  const ocorrenciasAA = telas.reduce(
    (s, t) => s + (t.nivelAA || []).reduce((a, v) => a + (v.ocorrencias || 0), 0), 0);

  registrar('RNF010', {
    requisito: 'Acessibilidade',
    criterio: 'WCAG 2.1 nível A nas telas críticas; navegação por teclado nos fluxos principais',
    medido_em: quando(f),
    telas_auditadas: telas.length,
    violacoes_nivel_A: telas.reduce((s, t) => s + (t.nivelA || []).length, 0),
    apontamentos_nivel_AA: telas.reduce((s, t) => s + (t.nivelAA || []).length, 0),
    ocorrencias_nivel_AA: ocorrenciasAA,
    nota_sobre_AA: 'O nível AA está acima do exigido pelo requisito, que estabelece o nível A. '
      + 'Os apontamentos são de uma única regra, contraste de cor, presente nas telas internas.',
    por_tela: telas.map((t) => ({
      tela: t.tela, nivelA: (t.nivelA || []).length, nivelAA: (t.nivelAA || []).length })),
    evidencias: ['bloco3/evidencias/rnf010-acessibilidade.json']
  });
}

/* ---------- RNF012 ---------- */
{
  const f = path.join(B4, 'rnf012-ultimo.json');
  const d = lerJson(f);
  if (!d) faltando.push('RNF012: rnf012-ultimo.json (rode npm run rnf012)');

  const serie = fs.existsSync(B4)
    ? fs.readdirSync(B4).filter((n) => /^rnf012-2026-/.test(n)).sort().map((n) => {
      const x = lerJson(path.join(B4, n));
      return { arquivo: n,
        p95_leitura_ms: r1(metrica(x, 'http_req_duration')['p(95)'], 0),
        taxa_erro: metrica(x, 'http_req_failed').rate ?? null };
    }).filter((x) => x.p95_leitura_ms !== null)
    : [];

  registrar('RNF012', {
    requisito: 'Escalabilidade',
    criterio: '≥ 500 usuários simultâneos e ≥ 1.000 solicitações por dia',
    medido_em: quando(f),
    usuarios_maximos: metrica(d, 'vus_max').max ?? null,
    p95_leitura_ms: r1(metrica(d, 'http_req_duration')['p(95)'], 0),
    p99_leitura_ms: r1(metrica(d, 'http_req_duration')['p(99)'], 0),
    requisicoes: metrica(d, 'http_reqs').count ?? null,
    taxa_erro: metrica(d, 'http_req_failed').rate ?? null,
    solicitacoes_criadas: metrica(d, 'solicitacoes_criadas').count ?? null,
    p95_criacao_ms: r1(metrica(d, 'tempo_criacao_solicitacao')['p(95)'], 0),
    serie_execucoes_preservadas: serie,
    evidencias: ['bloco4/evidencias/rnf012-ultimo.json']
  });
}

/* ---------- os que não geram arquivo ---------- */
const SEM_ARQUIVO = {
  RNF007: { requisito: 'Autenticação e autorização',
    criterio: '100% das rotas sensíveis protegidas; política de senha forte; expiração de sessão',
    como: 'Matriz exaustiva de rotas sensíveis por perfil, conferindo acessos permitidos e '
      + 'negados, mais sete senhas fracas e uma forte submetidas à rota real de troca de senha.',
    comando: 'npm run rnf007',
    nota: 'Imprime no terminal e não grava arquivo. A saída completa da última execução está em '
      + 'verificacoes/execucoes/, no arquivo rnf.txt da pasta mais recente.' },
  RNF008: { requisito: 'Criptografia e armazenamento seguro',
    criterio: 'nenhuma senha em texto claro; nenhum segredo no repositório; HTTPS documentado',
    como: 'Consulta ao banco identificando algoritmo e fator de custo pelo formato do hash, mais '
      + 'varredura do repositório por atribuição literal de segredo.',
    comando: 'npm run rnf008',
    nota: 'Imprime no terminal e não grava arquivo.' },
  RNF009: { requisito: 'Código limpo e documentado',
    criterio: 'análise estática sem erros; ≥ 80% dos módulos documentados; nenhuma consulta fora '
      + 'da camada de modelo',
    como: 'ESLint sobre todo o JavaScript, mais verificação própria que procura SQL fora dos '
      + 'models e manipulação de HTTP dentro deles.',
    comando: 'npm run lint e npm run rnf009',
    nota: 'Imprimem no terminal e não gravam arquivo.' },
  RNF011: { requisito: 'Capacidade de importação',
    criterio: 'até 10 MB ou 10.000 registros, com prévia, validação e relatório de erros',
    como: 'Geração de CSV e XLSX no limite declarado, submetidos à rota real, com conferência no '
      + 'banco do que entrou e exercício do tratamento de erro.',
    comando: 'npm run rnf011',
    nota: 'Imprime no terminal e não grava arquivo.' }
};
for (const [k, v] of Object.entries(SEM_ARQUIVO)) registrar(k, v);

/* ---------- suíte de interface ---------- */
{
  const f = path.join(B3, 'resultado.json');
  const d = lerJson(f);
  resultado.suite_interface = d?.stats ? {
    medido_em: quando(f),
    casos: d.stats.expected + d.stats.unexpected,
    aprovados: d.stats.expected,
    falhas: d.stats.unexpected,
    instaveis: d.stats.flaky,
    duracao_s: r1(d.stats.duration / 1000, 0),
    evidencia: 'bloco3/evidencias/resultado.json'
  } : null;
  if (!d) faltando.push('Suíte de interface: resultado.json (rode npm run bloco3)');
}

resultado.evidencias_ausentes = faltando;

/* ================================================================== */
const destinoJson = path.join(AQUI, 'RESULTADOS.json');
fs.writeFileSync(destinoJson, JSON.stringify(resultado, null, 2), 'utf8');

/* ---------- versão legível ---------- */
const md = [];
const d2 = (s) => (s ? new Date(s).toLocaleString('pt-BR') : '—');
const pct = (v) => (typeof v === 'number' ? `${(v * 100).toFixed(2)}%` : '—');

md.push('# JabCar — resultados consolidados da verificação');
md.push('');
md.push(`Gerado em ${new Date().toLocaleString('pt-BR')} por \`npm run consolidar\`.`);
md.push('');
md.push('Este arquivo é escrito a partir das evidências, e reescrito a cada execução. Para '
  + 'corrigir um número, corrija a evidência e gere de novo — editar aqui à mão cria uma segunda '
  + 'versão da verdade que diverge na próxima execução.');
md.push('');

const R = resultado.requisitos;

md.push('## Quadro geral');
md.push('');
md.push('| Req. | Atributo | Resultado |');
md.push('|---|---|---|');
md.push(`| RNF001 | Tempo de resposta | p95 de ${R.RNF001.p95_rotas_criticas_ms} ms nas críticas e `
  + `${R.RNF001.p95_consultas_gerais_ms} ms nas gerais |`);
md.push(`| RNF002 | Responsividade | ${R.RNF002.transbordo_maximo_px} px de transbordo em `
  + `${R.RNF002.medicoes} medições |`);
md.push(`| RNF003 | Eficiência de fluxos | ${R.RNF003.excedentes} fluxo(s) acima do limite de 3 ações |`);
md.push(`| RNF004 | Disponibilidade | ${R.RNF004.percentual}% em ${R.RNF004.observado_h} h observadas |`);
md.push(`| RNF005 | Backup e recuperação | RTO de ${R.RNF005.rto_s} s; ${R.RNF005.etapas_aprovadas} etapas |`);
md.push(`| RNF006 | Segurança | ${R.RNF006.verificacoes} verificações aprovadas |`);
md.push('| RNF007 | Autorização | ver nota: imprime no terminal |');
md.push('| RNF008 | Criptografia | ver nota: imprime no terminal |');
md.push('| RNF009 | Qualidade do código | ver nota: imprime no terminal |');
md.push(`| RNF010 | Acessibilidade | ${R.RNF010.violacoes_nivel_A} violações de nível A em `
  + `${R.RNF010.telas_auditadas} telas |`);
md.push('| RNF011 | Importação | ver nota: imprime no terminal |');
md.push(`| RNF012 | Escalabilidade | ${R.RNF012.usuarios_maximos} usuários, p95 de `
  + `${R.RNF012.p95_leitura_ms} ms, erro de ${pct(R.RNF012.taxa_erro)} |`);
md.push('');

md.push('## RNF001 — Tempo de resposta');
md.push('');
md.push(`Medido em ${d2(R.RNF001.medido_em)}.`);
md.push('');
md.push(`- p95 das rotas críticas: **${R.RNF001.p95_rotas_criticas_ms} ms** (limite 3.000 ms)`);
md.push(`- p95 das consultas gerais: **${R.RNF001.p95_consultas_gerais_ms} ms** (limite 5.000 ms)`);
md.push(`- Requisições: ${R.RNF001.requisicoes}, com taxa de falha de ${pct(R.RNF001.taxa_falha)}`);
md.push(`- Duração da execução: ${R.RNF001.duracao_execucao_s} s`);
md.push('');
md.push('Série das execuções preservadas:');
md.push('');
for (const s of R.RNF001.serie_execucoes_preservadas) {
  md.push(`- \`${s.arquivo}\` — p95 de ${s.p95_criticas_ms} ms`);
}
if (R.RNF001.cache) {
  md.push('');
  md.push(`Cache: redução mediana de **${R.RNF001.cache.reducao_mediana_percentual}%**, com `
    + `${R.RNF001.cache.rotas_servidas_do_cache} rotas servidas do cache em `
    + `${R.RNF001.cache.repeticoes_por_rota} repetições. Invalidação após escrita: `
    + `${R.RNF001.cache.invalidacao_apos_escrita ? 'confirmada' : 'NÃO confirmada'}.`);
  md.push('');
  for (const m of R.RNF001.cache.por_rota || []) {
    md.push(`- ${m.rota}: ${m.sem_cache_ms} ms → ${m.com_cache_ms} ms (${m.reducao_percentual > 0 ? '−' : '+'}${Math.abs(m.reducao_percentual)}%)`);
  }
}
md.push('');

md.push('## RNF002 — Interface responsiva');
md.push('');
md.push(`Medido em ${d2(R.RNF002.medido_em)}.`);
md.push('');
md.push(`- **${R.RNF002.medicoes} medições**: ${R.RNF002.telas} telas × ${R.RNF002.resolucoes.length} resoluções`);
md.push(`- Transbordo máximo: **${R.RNF002.transbordo_maximo_px} px** (tolerância de 2 px)`);
md.push(`- Acima da tolerância: ${R.RNF002.acima_da_tolerancia}`);
md.push(`- Inclui a tela pública de confirmação: ${R.RNF002.inclui_tela_publica ? 'sim' : 'NÃO'}`);
md.push('');
md.push('Resoluções: ' + R.RNF002.resolucoes.join(', '));
md.push('');

md.push('## RNF003 — Eficiência dos fluxos');
md.push('');
md.push(`Medido em ${d2(R.RNF003.medido_em)}. Limite: ${R.RNF003.limite_acoes} ações.`);
md.push('');
for (const f of R.RNF003.fluxos) {
  md.push(`- **${f.acoes} ações**, ${f.tempo_s} s — ${f.fluxo}${f.sob_limite ? '' : '  *(comparação, sem limite)*'}`);
}
md.push('');
md.push(`Fluxos acima do limite: **${R.RNF003.excedentes}**.`);
md.push('');

md.push('## RNF004 — Disponibilidade');
md.push('');
md.push(`Observação de ${d2(R.RNF004.inicio)} a ${d2(R.RNF004.fim)}.`);
md.push('');
md.push(`- Disponibilidade: **${R.RNF004.percentual}%** (alvo ${R.RNF004.alvo}%)`);
md.push(`- Sondas: ${R.RNF004.sondas}, a cada ${R.RNF004.intervalo_sondagem_s} s`);
md.push(`- Tempo observado: **${R.RNF004.observado_h} h** de uma janela de ${R.RNF004.janela_declarada_h} h `
  + `(cobertura de ${R.RNF004.cobertura_percentual}%)`);
md.push(`- Indisponível: ${R.RNF004.indisponivel_s} s em ${R.RNF004.interrupcoes.length} interrupção(ões)`);
md.push(`- Lacunas de observação: ${R.RNF004.lacunas_de_observacao}`);
md.push('');
md.push(`Calibração prévia: ${R.RNF004.calibracao.interrupcoes_detectadas}, detectadas e medidas. `
  + `Detalhe em \`${R.RNF004.calibracao.arquivo}\`.`);
md.push('');

md.push('## RNF005 — Backup e recuperação');
md.push('');
md.push(`Medido em ${d2(R.RNF005.medido_em)}.`);
md.push('');
md.push(`- RTO: **${R.RNF005.rto_s} s** (limite ${R.RNF005.rto_limite_h} h)`);
md.push(`- RPO: ${R.RNF005.rpo_h} h, decorrente da cópia diária agendada`);
md.push(`- Etapas: **${R.RNF005.etapas_aprovadas}**`);
md.push('');
for (const e of R.RNF005.etapas) {
  md.push(`- ${e.ok ? 'ok' : 'FALHOU'} — ${e.etapa}${e.detalhe ? `: ${e.detalhe}` : ''}`);
}
md.push('');

md.push('## RNF006 — Segurança');
md.push('');
md.push(`Medido em ${d2(R.RNF006.medido_em)}.`);
md.push('');
md.push(`- Verificações: **${R.RNF006.verificacoes}**`);
md.push('');
for (const [cat, v] of Object.entries(R.RNF006.por_categoria)) {
  md.push(`- ${cat}: ${v.ok} de ${v.total}`);
}
md.push('');
md.push('Dependências:');
md.push('');
for (const dep of R.RNF006.dependencias) {
  const p = dep.producao;
  md.push(`- **${dep.pasta}** — produção: ${p.critical ?? 0} críticas, ${p.high ?? 0} altas, `
    + `${p.moderate ?? 0} moderadas`
    + (dep.apenas_desenvolvimento.length
      ? `. Apenas em desenvolvimento: ${dep.apenas_desenvolvimento.join(', ')}` : ''));
}
if (R.RNF006.reprovadas.length) {
  md.push('');
  md.push('Reprovadas: ' + R.RNF006.reprovadas.join('; '));
}
md.push('');

md.push('## RNF010 — Acessibilidade');
md.push('');
md.push(`Medido em ${d2(R.RNF010.medido_em)}.`);
md.push('');
md.push(`- Telas auditadas: **${R.RNF010.telas_auditadas}**`);
md.push(`- Violações de nível A: **${R.RNF010.violacoes_nivel_A}** (é o nível exigido)`);
md.push(`- Apontamentos de nível AA: ${R.RNF010.apontamentos_nivel_AA}, somando `
  + `${R.RNF010.ocorrencias_nivel_AA} ocorrências`);
md.push('');
md.push(R.RNF010.nota_sobre_AA);
md.push('');
md.push('| Tela | Nível A | Nível AA |');
md.push('|---|---|---|');
for (const t of R.RNF010.por_tela) md.push(`| ${t.tela} | ${t.nivelA} | ${t.nivelAA} |`);
md.push('');

md.push('## RNF012 — Escalabilidade');
md.push('');
md.push(`Medido em ${d2(R.RNF012.medido_em)}.`);
md.push('');
md.push(`- Usuários concorrentes: **${R.RNF012.usuarios_maximos}**`);
md.push(`- p95 em leitura: **${R.RNF012.p95_leitura_ms} ms**; p99: ${R.RNF012.p99_leitura_ms} ms`);
md.push(`- Requisições: ${R.RNF012.requisicoes}, com taxa de erro de ${pct(R.RNF012.taxa_erro)}`);
md.push(`- Solicitações criadas: ${R.RNF012.solicitacoes_criadas}, com p95 de `
  + `${R.RNF012.p95_criacao_ms} ms por criação`);
md.push('');
md.push('Série das execuções preservadas:');
md.push('');
for (const s of R.RNF012.serie_execucoes_preservadas) {
  md.push(`- \`${s.arquivo}\` — p95 de ${s.p95_leitura_ms} ms, erro de ${pct(s.taxa_erro)}`);
}
md.push('');

md.push('## RNF007, RNF008, RNF009 e RNF011');
md.push('');
md.push('Estes quatro imprimem no terminal e não gravam arquivo de evidência próprio. A saída '
  + 'completa da última execução fica em `verificacoes/execucoes/`, na pasta mais recente.');
md.push('');
for (const k of ['RNF007', 'RNF008', 'RNF009', 'RNF011']) {
  md.push(`### ${k} — ${R[k].requisito}`);
  md.push('');
  md.push(`- Critério: ${R[k].criterio}`);
  md.push(`- Como: ${R[k].como}`);
  md.push(`- Comando: \`${R[k].comando}\``);
  md.push('');
}

if (resultado.suite_interface) {
  md.push('## Suíte de interface');
  md.push('');
  md.push(`${resultado.suite_interface.aprovados} de ${resultado.suite_interface.casos} casos `
    + `aprovados em ${resultado.suite_interface.duracao_s} s, medido em `
    + `${d2(resultado.suite_interface.medido_em)}.`);
  md.push('');
}

if (faltando.length) {
  md.push('## Evidências ausentes');
  md.push('');
  for (const f of faltando) md.push(`- ${f}`);
  md.push('');
}

const destinoMd = path.join(AQUI, 'RESULTADOS.md');
fs.writeFileSync(destinoMd, md.join('\n'), 'utf8');

/* ---------- resumo no terminal ---------- */
console.log('\n' + '='.repeat(70));
console.log('  Resultados consolidados');
console.log('='.repeat(70));
console.log(`  ${Object.keys(resultado.requisitos).length} requisitos reunidos.`);
if (faltando.length) {
  console.log(`\n  ${faltando.length} evidência(s) ausente(s):`);
  for (const f of faltando) console.log(`    - ${f}`);
} else {
  console.log('  Nenhuma evidência ausente.');
}
console.log('\n  verificacoes/RESULTADOS.json   para processar e anexar');
console.log('  verificacoes/RESULTADOS.md     para ler e consultar\n');
