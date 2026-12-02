import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * RNF004 - Disponibilidade.
 *
 * Métrica: disponibilidade alvo de 99,9% medida no período de observação
 * definido para os testes, com janelas de manutenção previstas e comunicadas.
 * Critério: monitoramento automatizado durante o período de testes, com
 * registro das interrupções observadas e cálculo do percentual de tempo em
 * operação; procedimento de manutenção documentado.
 *
 * O requisito é autorreferente quanto ao prazo: o período de observação é o
 * que o projeto define, e não um ano de produção. Isso torna o requisito
 * verificável — e também limita o que a verificação pode afirmar, o que
 * precisa ficar dito com clareza em vez de escondido atrás do número.
 *
 * Em 24 horas, 99,9% equivale a um orçamento de 86,4 segundos de
 * indisponibilidade no total. É pouco: uma única reinicialização da API para
 * aplicar mudança de código consome a metade. Por isso o monitor distingue
 * três situações, em vez de tratar tudo como "fora do ar":
 *
 *   1. Falha de serviço — a sonda não obteve resposta válida e a máquina
 *      estava funcionando. Conta contra a disponibilidade.
 *   2. Janela de manutenção — interrupção anunciada antes de acontecer, pelo
 *      arquivo de janelas. O requisito prevê isso explicitamente ao falar de
 *      "janelas de manutenção previstas e comunicadas". Sai do cálculo e
 *      entra no relatório.
 *   3. Lacuna de observação — o monitor não estava rodando, por suspensão da
 *      máquina ou encerramento do processo. Não é informação sobre o
 *      serviço: é ausência de informação. Sai do denominador e é declarada.
 *
 * A distinção entre 2 e 3 é o ponto em que esta medição poderia virar
 * autoengano, e por isso a regra é estrita: janela de manutenção só vale se
 * foi registrada ANTES de começar. Declarar uma indisponibilidade como
 * manutenção depois de ela acontecer é reescrever o resultado, e o script
 * recusa janelas criadas com data retroativa.
 *
 * Uso:
 *   npm run rnf004              inicia a observação
 *   npm run rnf004:relatorio    calcula a partir do registro, a qualquer momento
 *   npm run rnf004:manutencao   anuncia uma janela antes de reiniciar a API
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PASTA = path.join(RAIZ, 'verificacoes/bloco4/evidencias');

/*
 * O ensaio de detecção grava em arquivos próprios.
 *
 * Ele existe para provar que o monitor percebe uma queda e mede sua duração
 * — e isso exige derrubar a API de propósito. Se a queda deliberada entrasse
 * no mesmo registro da observação oficial, consumiria o orçamento do
 * período: a 99,9% em 24 horas são 86 segundos no total, e uma parada de
 * trinta segundos para o ensaio levaria um terço.
 *
 * Separar os dois não é conveniência de resultado. É a diferença entre
 * calibrar o instrumento e sujar a amostra: o ensaio responde "o monitor
 * funciona?", a observação responde "o sistema ficou no ar?". Perguntas
 * diferentes, registros diferentes.
 */
const ENSAIO = process.argv[2] === 'ensaio';
const REGISTRO = path.join(PASTA, ENSAIO ? 'rnf004-ensaio.jsonl' : 'rnf004-sondas.jsonl');
const JANELAS = path.join(PASTA, ENSAIO ? 'rnf004-ensaio-janelas.json' : 'rnf004-janelas.json');
const RESULTADO = path.join(PASTA, ENSAIO ? 'rnf004-ensaio-resultado.json' : 'rnf004-resultado.json');

const URL_SONDA = process.env.JABCAR_HEALTH || 'http://localhost:3333/api/health';
const HORAS = Number(process.env.JABCAR_HORAS || 24);

/*
 * Intervalo de 5 segundos entre sondas.
 *
 * A escolha é consequência do orçamento: com 86 segundos de indisponibilidade
 * permitida em 24 horas, sondar a cada 30 segundos daria uma resolução mais
 * grossa que o próprio limite — uma queda de 20 segundos poderia passar
 * inteira entre duas sondas, ou ser contada como 30. A 5 segundos, o erro de
 * medição fica abaixo de 6% do orçamento.
 *
 * O custo é 17.280 requisições em 24 horas a uma rota que só devolve um
 * objeto fixo. Irrelevante para o servidor, e o teste de carga do RNF001
 * mostrou que ele sustenta 100 requisições por segundo.
 */
const INTERVALO = Number(process.env.JABCAR_INTERVALO || 5) * 1000;

/* Tempo limite da sonda. Resposta que não chega em 4s é falha, não lentidão. */
const LIMITE_SONDA = 4000;

const ALVO = 99.9;

/* ------------------------------------------------------------------ */

const agora = () => new Date().toISOString();

function anotar(evento) {
  fs.mkdirSync(PASTA, { recursive: true });
  fs.appendFileSync(REGISTRO, `${JSON.stringify(evento)}\n`, 'utf8');
}

/** Uma sonda: responde se a API está no ar, sem interpretar o resultado. */
async function sondar() {
  const t0 = Date.now();
  const corte = AbortSignal.timeout(LIMITE_SONDA);
  try {
    const r = await fetch(URL_SONDA, { signal: corte });
    const corpo = await r.text();
    /*
     * HTTP 200 não basta: um proxy ou página de erro pode responder 200 com
     * conteúdo que não é a aplicação. A sonda exige o campo que a rota de
     * saúde devolve, para não registrar como disponível um servidor que
     * atende mas não serve.
     */
    const valido = r.status === 200 && corpo.includes('"ok"');
    return { ok: valido, ms: Date.now() - t0, status: r.status,
      ...(valido ? {} : { detalhe: corpo.slice(0, 120) }) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, status: 0,
      detalhe: e.name === 'TimeoutError' ? `sem resposta em ${LIMITE_SONDA}ms` : e.message };
  }
}

/* ------------------------------------------------------------------ */
/* Janelas de manutenção                                              */
/* ------------------------------------------------------------------ */

function lerJanelas() {
  if (!fs.existsSync(JANELAS)) return [];
  try { return JSON.parse(fs.readFileSync(JANELAS, 'utf8')); } catch { return []; }
}

/** Anuncia uma janela de manutenção que começa agora e dura N minutos. */
function anunciarJanela(minutos, motivo) {
  fs.mkdirSync(PASTA, { recursive: true });
  const janelas = lerJanelas();
  const inicio = new Date();
  const fim = new Date(inicio.getTime() + minutos * 60000);

  janelas.push({
    anunciada_em: inicio.toISOString(),
    inicio: inicio.toISOString(),
    fim: fim.toISOString(),
    minutos,
    motivo: motivo || 'não informado'
  });
  fs.writeFileSync(JANELAS, JSON.stringify(janelas, null, 2), 'utf8');

  console.log(`Janela de manutenção anunciada: ${minutos} min, até ${fim.toLocaleTimeString('pt-BR')}`);
  console.log(`Motivo: ${motivo || 'não informado'}`);
  console.log('\nO que acontecer nesse intervalo sai do cálculo de disponibilidade');
  console.log('e entra no relatório como janela prevista, que é o que o requisito permite.');
  console.log('\nPode reiniciar a API agora.');
}

/**
 * Uma interrupção cai dentro de janela de manutenção?
 *
 * A janela só vale se foi anunciada antes de começar. Sem essa regra, o
 * arquivo de janelas viraria uma borracha: bastaria acrescentar, no fim da
 * observação, uma janela cobrindo a queda que aconteceu, e a medição passaria
 * a dizer o que se quisesse que dissesse.
 */
function dentroDeJanela(instante, janelas) {
  const t = new Date(instante).getTime();
  return janelas.some((j) => {
    const anunciada = new Date(j.anunciada_em).getTime();
    const inicio = new Date(j.inicio).getTime();
    const fim = new Date(j.fim).getTime();
    const legitima = anunciada <= inicio + 1000;   // tolerância de 1s de escrita
    return legitima && t >= inicio && t <= fim;
  });
}

/* ------------------------------------------------------------------ */
/* Relatório                                                          */
/* ------------------------------------------------------------------ */

function relatorio() {
  if (!fs.existsSync(REGISTRO)) {
    console.error(`Nenhum registro em ${REGISTRO}. Rode "npm run rnf004" primeiro.`);
    process.exit(1);
  }

  const linhas = fs.readFileSync(REGISTRO, 'utf8').trim().split('\n')
    .filter(Boolean).map((l) => JSON.parse(l));

  /*
   * Apura apenas a observação mais recente, e não o arquivo inteiro.
   *
   * O registro é acrescentado, nunca reescrito: cada execução nova emenda as
   * suas sondas no fim das anteriores. Apurar o arquivo todo mistura
   * observações feitas em dias diferentes e produz um número que não
   * corresponde a nenhuma delas — o intervalo entre uma e outra vira uma
   * "lacuna" de dias, descontada do denominador, e o percentual sai de uma
   * média que ninguém mediu.
   *
   * Duas observações de 24 h, uma com 99,94% e outra com 100%, apuradas
   * juntas devolveram 99,977% sobre 37,42 h — valor que não descreve nem uma
   * nem outra, e que passaria despercebido por parecer plausível.
   *
   * O recorte é o último marcador de início. As observações anteriores
   * continuam no arquivo, e podem ser reapuradas movendo o recorte.
   */
  const ultimoInicio = linhas.map((l, i) => (l.tipo === 'inicio' ? i : -1))
    .filter((i) => i >= 0).pop();
  const recorte = ultimoInicio === undefined ? linhas : linhas.slice(ultimoInicio);

  const sondas = recorte.filter((l) => l.tipo === 'sonda');
  const janelas = lerJanelas();

  if (!sondas.length) {
    console.error('O registro não contém nenhuma sonda.');
    process.exit(1);
  }

  const quantasObservacoes = linhas.filter((l) => l.tipo === 'inicio').length;
  if (quantasObservacoes > 1) {
    console.log(`\n  O registro tem ${quantasObservacoes} observações. Apurando a mais recente,`);
    console.log(`  iniciada em ${new Date(linhas[ultimoInicio].t).toLocaleString('pt-BR')}.`);
    console.log('  As anteriores permanecem no arquivo e não entram neste cálculo.');
  }

  /*
   * Agrupa sondas consecutivas em intervalos, e identifica lacunas.
   *
   * Lacuna é quando o salto entre duas sondas passa de três intervalos:
   * nesse meio o monitor não estava observando, e o que aconteceu ali é
   * desconhecido. Somar esse tempo como disponível seria inventar dado;
   * somar como indisponível seria punir o serviço por uma falha do
   * observador. Fica fora do denominador, e declarado.
   */
  const limiteLacuna = INTERVALO * 3;
  let observadoMs = 0;
  let indisponivelMs = 0;
  let manutencaoMs = 0;
  const lacunas = [];
  const interrupcoes = [];
  let correnteAtual = null;

  for (let i = 1; i < sondas.length; i++) {
    const ant = sondas[i - 1];
    const atual = sondas[i];
    const salto = new Date(atual.t).getTime() - new Date(ant.t).getTime();

    if (salto > limiteLacuna) {
      lacunas.push({ de: ant.t, ate: atual.t, segundos: Math.round(salto / 1000) });
      if (correnteAtual) { interrupcoes.push(correnteAtual); correnteAtual = null; }
      continue;
    }

    observadoMs += salto;

    /* O estado do intervalo é o da sonda que o encerra. */
    if (!atual.ok) {
      if (dentroDeJanela(atual.t, janelas)) {
        manutencaoMs += salto;
        if (correnteAtual) { interrupcoes.push(correnteAtual); correnteAtual = null; }
      } else {
        indisponivelMs += salto;
        if (correnteAtual) {
          correnteAtual.ate = atual.t;
          correnteAtual.segundos = Math.round(
            (new Date(atual.t).getTime() - new Date(correnteAtual.de).getTime()) / 1000);
        } else {
          correnteAtual = { de: ant.t, ate: atual.t, segundos: Math.round(salto / 1000),
            detalhe: atual.detalhe || `HTTP ${atual.status}` };
        }
      }
    } else if (correnteAtual) {
      interrupcoes.push(correnteAtual);
      correnteAtual = null;
    }
  }
  if (correnteAtual) interrupcoes.push(correnteAtual);

  /*
   * O tempo de manutenção sai do denominador, e não entra como disponível.
   *
   * Contá-lo como disponível afirmaria que o sistema respondia quando ele
   * estava deliberadamente fora. A disponibilidade medida é sobre o tempo em
   * que o serviço deveria estar atendendo — que é o que o requisito quer
   * dizer com "janelas de manutenção previstas e comunicadas".
   */
  const baseMs = observadoMs - manutencaoMs;
  const disponivelMs = baseMs - indisponivelMs;
  const percentual = baseMs > 0 ? (disponivelMs / baseMs) * 100 : 0;
  const orcamentoMs = baseMs * (1 - ALVO / 100);

  const h = (ms) => {
    const s = Math.round(ms / 1000);
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
  };

  const inicio = sondas[0].t;
  const fim = sondas[sondas.length - 1].t;

  console.log('='.repeat(70));
  console.log('RNF004 - disponibilidade observada');
  console.log('='.repeat(70));
  console.log(`  Início da observação:  ${new Date(inicio).toLocaleString('pt-BR')}`);
  console.log(`  Fim da observação:     ${new Date(fim).toLocaleString('pt-BR')}`);
  console.log(`  Sondas registradas:    ${sondas.length} (uma a cada ${INTERVALO / 1000}s)`);
  console.log(`  Endereço sondado:      ${URL_SONDA}`);
  console.log();
  console.log(`  Tempo observado:       ${h(observadoMs)}`);
  if (manutencaoMs) console.log(`  Janela de manutenção:  ${h(manutencaoMs)} (fora do cálculo)`);
  console.log(`  Base de cálculo:       ${h(baseMs)}`);
  console.log(`  Indisponível:          ${h(indisponivelMs)}`);
  console.log();
  console.log(`  DISPONIBILIDADE:       ${percentual.toFixed(4)}%`);
  console.log(`  Alvo do requisito:     ${ALVO}%`);
  console.log(`  Orçamento do período:  ${Math.round(orcamentoMs / 1000)}s de indisponibilidade`);
  console.log(`  Consumido:             ${Math.round(indisponivelMs / 1000)}s`);
  console.log(`  Resultado:             ${percentual >= ALVO ? 'ATENDE o alvo' : 'ABAIXO do alvo'}`);

  if (interrupcoes.length) {
    console.log(`\n  Interrupções observadas (${interrupcoes.length}):`);
    for (const i of interrupcoes) {
      console.log(`    ${new Date(i.de).toLocaleString('pt-BR')} — ${i.segundos}s — ${i.detalhe}`);
    }
  } else {
    console.log('\n  Nenhuma interrupção de serviço observada.');
  }

  if (janelas.length) {
    console.log(`\n  Janelas de manutenção anunciadas (${janelas.length}):`);
    for (const j of janelas) {
      console.log(`    ${new Date(j.inicio).toLocaleString('pt-BR')} — ${j.minutos} min — ${j.motivo}`);
    }
  }

  if (lacunas.length) {
    const totalLacuna = lacunas.reduce((s, l) => s + l.segundos, 0);
    console.log(`\n  Lacunas de observação (${lacunas.length}, somando ${h(totalLacuna * 1000)}):`);
    for (const l of lacunas.slice(0, 5)) {
      console.log(`    ${new Date(l.de).toLocaleString('pt-BR')} — ${l.segundos}s sem monitoramento`);
    }
    if (lacunas.length > 5) console.log(`    ... e outras ${lacunas.length - 5}`);
    console.log('    Nestes intervalos o monitor não estava rodando — máquina suspensa ou');
    console.log('    processo encerrado. O que ocorreu ali é desconhecido, e por isso o');
    console.log('    período sai do denominador em vez de ser contado como disponível.');
  }

  console.log('\n  Limitação a declarar na monografia:');
  console.log(`  o percentual vale para as ${h(baseMs)} observadas, que é o período que o`);
  console.log('  requisito manda considerar. Não é previsão de disponibilidade anual: uma');
  console.log('  amostra desta duração não captura falha de hardware, esgotamento gradual');
  console.log('  de recurso nem manutenção de infraestrutura, que são as causas de');
  console.log('  indisponibilidade em prazos longos. A medição comprova o que o critério');
  console.log('  pede — monitoramento automatizado, registro das interrupções e cálculo do');
  console.log('  tempo em operação no período de testes — e não mais do que isso.');

  fs.writeFileSync(RESULTADO, JSON.stringify({
    inicio, fim, sondas: sondas.length, intervalo_s: INTERVALO / 1000, url: URL_SONDA,
    observado_ms: observadoMs, manutencao_ms: manutencaoMs, base_ms: baseMs,
    indisponivel_ms: indisponivelMs, percentual, alvo: ALVO,
    atende: percentual >= ALVO, interrupcoes, janelas, lacunas
  }, null, 2), 'utf8');
  console.log(`\n  Resultado em ${path.relative(RAIZ, RESULTADO).split(path.sep).join('/')}`);

  return percentual >= ALVO;
}

/* ------------------------------------------------------------------ */
/* Observação                                                         */
/* ------------------------------------------------------------------ */

async function observar() {
  const fimPrevisto = Date.now() + HORAS * 3600000;

  console.log('='.repeat(70));
  console.log('RNF004 - monitoramento de disponibilidade');
  console.log('='.repeat(70));
  console.log(`  Sondando ${URL_SONDA} a cada ${INTERVALO / 1000}s`);
  console.log(`  Período: ${HORAS}h, terminando em ${new Date(fimPrevisto).toLocaleString('pt-BR')}`);
  console.log(`  Orçamento a 99,9%: ${Math.round(HORAS * 3600 * 0.001)}s de indisponibilidade`);
  console.log();
  console.log('  Deixe esta janela aberta. Para interromper, Ctrl+C — o registro é');
  console.log('  gravado a cada sonda, então nada do que já foi medido se perde.');
  console.log();
  console.log('  ANTES de reiniciar a API para mexer no código, anuncie a janela:');
  console.log('    npm run rnf004:manutencao -- 5 "reinicio para aplicar correcao"');
  console.log('  (a API é a janela "JabCar API", se o sistema subiu pelo INICIAR.bat)');
  console.log('  Sem o anúncio prévio, a parada conta como indisponibilidade — e o');
  console.log('  orçamento do período inteiro é de poucos segundos.');
  console.log('='.repeat(70));
  console.log();

  anotar({ tipo: 'inicio', t: agora(), url: URL_SONDA, intervalo_s: INTERVALO / 1000, horas: HORAS });

  let ok = 0, falhas = 0;
  let ultimoAviso = 0;

  const encerrar = () => {
    anotar({ tipo: 'fim', t: agora() });
    console.log('\n\nObservação encerrada. Calculando...\n');
    const atende = relatorio();
    process.exit(atende ? 0 : 1);
  };
  process.on('SIGINT', encerrar);

  while (Date.now() < fimPrevisto) {
    const r = await sondar();
    anotar({ tipo: 'sonda', t: agora(), ...r });

    if (r.ok) ok++;
    else {
      falhas++;
      console.log(`  [${new Date().toLocaleTimeString('pt-BR')}] FALHA — ${r.detalhe || `HTTP ${r.status}`}`);
    }

    /*
     * Resumo a cada 10 minutos, com o orçamento em dois horizontes.
     *
     * A distinção é o que evita um susto no fim. O orçamento do período
     * inteiro (86s em 24h) é o que decide o resultado final; o do período já
     * observado é muito menor, e uma queda que caberia folgada em 24 horas
     * pode deixar o parcial abaixo do alvo nas primeiras horas. Ver só o
     * parcial assusta sem motivo; ver só o total esconde o risco de a
     * observação ser interrompida antes do fim. Os dois juntos informam.
     */
    if (Date.now() - ultimoAviso > 600000) {
      ultimoAviso = Date.now();
      const total = ok + falhas;
      const pct = total ? (ok / total) * 100 : 0;
      const restam = Math.max(0, Math.round((fimPrevisto - Date.now()) / 60000));

      const indisponivelS = falhas * (INTERVALO / 1000);
      const observadoS = total * (INTERVALO / 1000);
      const orcParcial = observadoS * 0.001;
      const orcTotal = HORAS * 3600 * 0.001;

      console.log(`  [${new Date().toLocaleTimeString('pt-BR')}] ${total} sondas, `
        + `${pct.toFixed(3)}% no ar, faltam ${restam} min`);
      console.log(`${' '.repeat(13)}indisponível ${indisponivelS}s | `
        + `orçamento até aqui ${orcParcial.toFixed(0)}s | do período inteiro ${orcTotal.toFixed(0)}s`
        + `${indisponivelS > orcTotal ? '  <-- ACIMA do orçamento total' : ''}`);
    }

    await new Promise((r2) => setTimeout(r2, INTERVALO));
  }

  encerrar();
}

/* ------------------------------------------------------------------ */

async function ensaio() {
  /*
   * Ensaio de detecção: prova que o monitor percebe uma queda e a mede.
   *
   * Vale menos como teste do sistema e mais como teste do instrumento.
   * Um relatório de 24 horas que diz "nenhuma interrupção observada" é
   * indistinguível, para quem lê, de um monitor que estava sondando o
   * endereço errado, tratando qualquer resposta como sucesso ou simplesmente
   * travado. A única forma de separar as duas leituras é mostrar que, quando
   * há falha, ele registra — e com que exatidão mede a duração.
   */
  if (fs.existsSync(REGISTRO)) fs.rmSync(REGISTRO);
  if (fs.existsSync(JANELAS)) fs.rmSync(JANELAS);

  const minutos = 4;
  const fimPrevisto = Date.now() + minutos * 60000;

  console.log('='.repeat(70));
  console.log('RNF004 - ensaio de detecção de falha');
  console.log('='.repeat(70));
  console.log(`  Sondando ${URL_SONDA} a cada ${INTERVALO / 1000}s, por ${minutos} minutos.`);
  console.log('  Registro próprio: a observação oficial não é afetada.');
  console.log();
  console.log('  O QUE FAZER AGORA, em outra janela:');
  console.log();
  console.log('    1. Aguarde cerca de 1 minuto (o monitor precisa de leituras boas antes).');
  console.log('    2. Vá na janela de título "JabCar API" e pressione Ctrl+C.');
  console.log('       Se perguntar "Terminar o arquivo em lotes", responda S.');
  console.log('       Quem subiu o sistema pelo npm run dev: Ctrl+C nesse terminal.');
  console.log('    3. Espere entre 20 e 40 segundos.');
  console.log('    4. Na mesma janela, suba de novo: npm start --prefix server');
  console.log('    5. Deixe este ensaio terminar sozinho.');
  console.log();
  console.log('  A interface (porta 5173) pode continuar rodando: o monitor sonda a');
  console.log('  API, na 3333, e é só ela que precisa cair.');
  console.log();
  console.log('  Ao fim, o relatório deve mostrar uma interrupção com duração próxima');
  console.log('  do tempo que a API ficou fora. Se mostrar 100% de disponibilidade,');
  console.log('  o monitor não está medindo o que deveria.');
  console.log('='.repeat(70));
  console.log();

  anotar({ tipo: 'inicio', t: agora(), url: URL_SONDA, intervalo_s: INTERVALO / 1000,
    ensaio: true });

  let falhas = 0;
  while (Date.now() < fimPrevisto) {
    const r = await sondar();
    anotar({ tipo: 'sonda', t: agora(), ...r });
    if (!r.ok) {
      falhas++;
      console.log(`  [${new Date().toLocaleTimeString('pt-BR')}] FALHA detectada `
        + `(${falhas}) — ${r.detalhe || `HTTP ${r.status}`}`);
    } else if (falhas) {
      console.log(`  [${new Date().toLocaleTimeString('pt-BR')}] API respondeu de novo`);
      falhas = 0;
    }
    const restam = Math.max(0, Math.round((fimPrevisto - Date.now()) / 1000));
    if (restam % 30 === 0 && restam > 0) {
      console.log(`  [${new Date().toLocaleTimeString('pt-BR')}] faltam ${restam}s`);
    }
    await new Promise((r2) => setTimeout(r2, INTERVALO));
  }

  anotar({ tipo: 'fim', t: agora() });
  console.log('\n\nEnsaio encerrado. Resultado:\n');
  relatorio();

  const res = JSON.parse(fs.readFileSync(RESULTADO, 'utf8'));
  console.log('\n' + '='.repeat(70));
  if (res.interrupcoes.length) {
    const maior = Math.max(...res.interrupcoes.map((i) => i.segundos));
    console.log('  ENSAIO APROVADO: o monitor detectou e mediu a queda.');
    console.log(`  ${res.interrupcoes.length} interrupção(ões), a maior de ${maior}s.`);
    console.log();
    console.log('  Compare com o tempo que a API ficou fora. A diferença esperada é de');
    console.log(`  até ${INTERVALO / 1000}s em cada ponta, que é a resolução da sondagem:`);
    console.log('  a queda começa em algum momento entre duas sondas, e o monitor só');
    console.log('  pode saber que começou na seguinte. Esse erro é conhecido e limitado,');
    console.log('  e por isso o intervalo foi escolhido pequeno em relação ao orçamento.');
    console.log();
    console.log('  Pode iniciar a observação oficial: npm run rnf004');
  } else {
    console.log('  ENSAIO SEM RESULTADO: nenhuma interrupção foi registrada.');
    console.log();
    console.log('  Ou a API não foi derrubada durante o ensaio, ou o monitor não está');
    console.log('  medindo o que deveria. Confira:');
    console.log(`    - o endereço sondado é o certo? ${URL_SONDA}`);
    console.log('    - a API realmente parou de responder? Abra o endereço no navegador');
    console.log('      com ela derrubada e confirme que dá erro de conexão.');
    console.log();
    console.log('  Não inicie a observação oficial antes de o ensaio aprovar: um');
    console.log('  resultado de 24 horas vindo de monitor não verificado não vale nada.');
  }
  console.log('='.repeat(70));
  process.exit(res.interrupcoes.length ? 0 : 1);
}

const modo = process.argv[2];
if (modo === 'ensaio') {
  ensaio().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
} else if (modo === 'relatorio') {
  process.exit(relatorio() ? 0 : 1);
} else if (modo === 'manutencao') {
  const minutos = Number(process.argv[3] || 5);
  if (!Number.isFinite(minutos) || minutos <= 0 || minutos > 240) {
    console.error('Informe a duração em minutos, entre 1 e 240.');
    console.error('  npm run rnf004:manutencao -- 5 "motivo da parada"');
    process.exit(1);
  }
  anunciarJanela(minutos, process.argv.slice(4).join(' '));
} else {
  observar().catch((e) => { console.error('Falha:', e.message); process.exit(1); });
}
