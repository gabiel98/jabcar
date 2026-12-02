import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Executa toda a verificação dos requisitos não funcionais numa passada, e
 * grava o que cada bloco produziu.
 *
 * Existe porque reunir o quadro completo antes de uma entrega envolvia rodar
 * oito comandos em ordem, lembrar de qual precisa da API no ar, de qual suja
 * a base e precisa de limpeza depois, e copiar os números do terminal antes
 * que a rolagem os levasse. Isso é trabalho manual propenso a erro, e o erro
 * aqui não aparece: um bloco esquecido simplesmente não entra no relatório.
 *
 * O RNF004 fica de fora por ser o único que leva horas. O resultado dele é
 * aproveitado do arquivo da última observação, e o relatório diz quando ela
 * foi feita — para que ninguém o confunda com algo medido hoje.
 *
 * Uso:
 *   npm run verificar-tudo                  tudo, menos o RNF004
 *   npm run verificar-tudo -- --rapido      pula os dois blocos mais longos
 *   npm run verificar-tudo -- --listar      mostra o plano sem executar
 *   npm run verificar-tudo -- --com-rnf004  acrescenta a observação de 24 h ao final
 *   npm run verificar-tudo -- --com-rnf004 --horas 6    janela menor
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const SAIDA = path.join(AQUI, 'execucoes');

const argumentos = process.argv.slice(2);
const RAPIDO = argumentos.includes('--rapido');
const LISTAR = argumentos.includes('--listar');
const COM_RNF004 = argumentos.includes('--com-rnf004');

/*
 * A janela da observação, em horas.
 *
 * O padrão é 24 porque é o período que o Documento de Requisitos usa como
 * referência, e porque abaixo disso o orçamento de indisponibilidade fica
 * pequeno demais para ser significativo: a 99,9%, seis horas toleram 21
 * segundos, e uma única reinicialização da API consome tudo.
 */
const HORAS = (() => {
  const i = argumentos.indexOf('--horas');
  const v = i >= 0 ? Number(argumentos[i + 1]) : 24;
  return Number.isFinite(v) && v > 0 ? v : 24;
})();

const API = `http://localhost:${process.env.PORT || 3333}/api`;

/*
 * A ordem não é arbitrária, e trocá-la quebra coisas.
 *
 * Primeiro o que não depende de nada, para que um erro de ambiente apareça
 * barato. Depois a interface, com a base ainda limpa — o RNF003 conta ações
 * em telas que ficam mais lentas com milhares de registros. Só então a carga,
 * que engrossa a base de propósito, e a limpeza logo atrás.
 *
 * O RNF005 vem por último entre os que escrevem, porque restaura um banco
 * paralelo e é o mais pesado em disco; e o RNF006 depois da carga, porque o
 * bloqueio de conta que ele provoca não atrapalha ninguém no fim da fila.
 */
const PLANO = [
  { id: 'lint', nome: 'Análise estática (RNF009)',
    comando: 'npx', argumentos: ['eslint', '.'],
    precisa: [], minutos: 1,
    mede: 'erros e avisos em todo o JavaScript do servidor e da interface' },

  { id: 'rnf', nome: 'Bloco 1 — autorização, criptografia, camadas e importação',
    comando: process.execPath, argumentos: [path.join(AQUI, 'executar-todas.js')],
    precisa: ['api', 'banco'], minutos: 2,
    mede: 'matriz de 195 combinações, política de senha, hash das senhas, separação em camadas e '
      + 'importação de 10.000 registros' },

  { id: 'rf002', nome: 'RF002 — redefinição de senha e troca obrigatória',
    comando: process.execPath, argumentos: [path.join(AQUI, 'rf002-senha.js')],
    precisa: ['api', 'banco'], minutos: 1,
    mede: 'quem pode redefinir a senha de outra pessoa e se a troca obrigatória '
      + 'vale na API, e não apenas na interface' },

  { id: 'rf031', nome: 'RF031 — conflito de agenda sob reservas concorrentes',
    comando: process.execPath, argumentos: [path.join(AQUI, 'rf031-concorrencia.js')],
    precisa: ['api', 'banco'], minutos: 1,
    mede: 'se duas reservas simultâneas para o mesmo veículo, o mesmo motorista ou '
      + 'a mesma escala conseguem passar as duas' },

  { id: 'bloco3', nome: 'Bloco 3 — responsividade, fluxos e acessibilidade',
    comando: 'npx', argumentos: ['playwright', 'test', '--config',
      path.join(AQUI, 'bloco3', 'playwright.config.js')],
    precisa: ['api', 'web'], minutos: 3,
    mede: '52 medições de transbordo, seis fluxos, 13 telas auditadas e quatro percursos de teclado' },

  { id: 'rnf001', nome: 'RNF001 — tempo de resposta sob carga',
    comando: 'k6', argumentos: ['run', path.join(AQUI, 'bloco4', 'rnf001-tempo-resposta.js')],
    precisa: ['api', 'k6'], minutos: 3, longo: true,
    mede: 'p95 das rotas críticas e gerais, com 40 usuários virtuais' },

  { id: 'rnf001:cache', nome: 'RNF001 — efeito do cache',
    comando: process.execPath, argumentos: [path.join(AQUI, 'bloco4', 'rnf001-cache.js')],
    precisa: ['api'], minutos: 1,
    mede: 'origem da resposta, redução do tempo e invalidação após escrita' },

  { id: 'rnf012', nome: 'RNF012 — escalabilidade',
    comando: 'k6', argumentos: ['run', path.join(AQUI, 'bloco4', 'rnf012-escalabilidade.js')],
    precisa: ['api', 'k6'], minutos: 5, longo: true,
    mede: '500 usuários concorrentes e 1.000 criações de solicitação' },

  { id: 'limpar', nome: 'Limpeza dos registros criados pela carga',
    comando: 'npm', argumentos: ['run', 'limpar-testes', '--prefix', path.join(RAIZ, 'server')],
    precisa: ['banco'], minutos: 1, apoio: true,
    mede: 'nada — devolve a base ao estado da carga de demonstração' },

  { id: 'rnf006', nome: 'RNF006 — segurança',
    comando: process.execPath, argumentos: [path.join(AQUI, 'bloco4', 'rnf006-seguranca.js')],
    precisa: ['api', 'banco', 'internet'], minutos: 2,
    mede: 'vulnerabilidades nas três pastas e 33 verificações contra a aplicação no ar' },

  { id: 'rnf005', nome: 'RNF005 — backup e recuperação',
    comando: process.execPath, argumentos: [path.join(AQUI, 'bloco4', 'rnf005-backup.js')],
    precisa: ['banco', 'mysqldump'], minutos: 2,
    mede: 'ciclo completo de cópia e restauração, com RTO' }
];

/*
 * O RNF004 fica fora do plano e entra por último, quando pedido.
 *
 * Por último porque é o único que mede o sistema parado: ele sonda a API e
 * registra toda interrupção, de modo que qualquer outro bloco rodando ao
 * mesmo tempo apareceria como carga — e um reinício da API entre blocos
 * apareceria como indisponibilidade real. Medir disponibilidade enquanto se
 * executa teste de carga seria medir o efeito do próprio teste.
 *
 * Opcional porque leva horas, e a verificação completa é rodada várias vezes
 * por semana. Embutir a observação de 24 h em todas elas tornaria o comando
 * inútil para o uso cotidiano, que é conferir se algo quebrou.
 */
const OBSERVACAO = {
  id: 'rnf004', nome: `RNF004 — disponibilidade, janela de ${HORAS} h`,
  comando: process.execPath, argumentos: [path.join(AQUI, 'bloco4', 'rnf004-disponibilidade.js')],
  ambiente: { JABCAR_HORAS: String(HORAS) },
  precisa: ['api', 'terminal aberto pela janela inteira', 'suspensão automática desligada'],
  minutos: HORAS * 60, observacao: true,
  mede: 'percentual de tempo em que a aplicação respondeu, com sondagem a cada 5 segundos'
};

const SELECIONADOS = [
  ...(RAPIDO ? PLANO.filter((p) => !p.longo) : PLANO),
  ...(COM_RNF004 ? [OBSERVACAO] : [])
];

/* ------------------------------------------------------------------ */

const agora = new Date();
const carimbo = agora.toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '-');
const linha = (c = '-') => c.repeat(74);

function cabecalho() {
  console.log('\n' + '='.repeat(74));
  console.log('  JabCar — verificação completa dos requisitos não funcionais');
  console.log('='.repeat(74));
  console.log(`  Início: ${agora.toLocaleString('pt-BR')}`);
  console.log(`  Blocos: ${SELECIONADOS.length}${RAPIDO ? ' (modo rápido: sem os de carga)' : ''}`);

  const curtos = SELECIONADOS.filter((p) => !p.observacao)
    .reduce((s, p) => s + p.minutos, 0);

  if (COM_RNF004) {
    console.log(`  Tempo estimado: ${curtos} minutos de verificação, mais ${HORAS} h de observação`);
    console.log(`  Término previsto: ${new Date(Date.now() + (curtos * 60 + HORAS * 3600) * 1000)
      .toLocaleString('pt-BR')}\n`);
    console.log('  ' + '!'.repeat(70));
    console.log(`  A observação do RNF004 entra por último e roda por ${HORAS} horas.`);
    console.log('  Durante a janela, a máquina precisa ficar acordada e este terminal');
    console.log('  aberto. Não use o sistema: tudo o que acontecer com a API é medido.');
    console.log('');
    console.log('  Se a API estiver com o vigia de arquivos ligado, o script avisa antes');
    console.log('  de iniciar a observação e espera você trocar — a troca não é agora.');
    console.log('  ' + '!'.repeat(70) + '\n');
  } else {
    console.log(`  Tempo estimado: ${curtos} minutos\n`);
    console.log('  O RNF004 não entra nesta execução: a observação de disponibilidade leva horas.');
    console.log('  O resultado dele é aproveitado da última observação registrada.');
    console.log('  Para incluí-lo ao final: npm run verificar-tudo -- --com-rnf004\n');
  }
}

function planoEmTexto() {
  console.log('  Plano de execução:\n');
  for (const p of SELECIONADOS) {
    const marca = p.apoio ? '  (apoio)' : '';
    console.log(`    ${p.id.padEnd(14)} ${p.nome}${marca}`);
    console.log(`    ${''.padEnd(14)} mede: ${p.mede}`);
    console.log(`    ${''.padEnd(14)} precisa: ${p.precisa.join(', ') || 'nada'} | ~${p.minutos} min\n`);
  }
}

/**
 * Confere os pré-requisitos antes de começar.
 *
 * Descobrir no quinto bloco que o k6 não está no caminho, depois de dez
 * minutos de execução, é o tipo de desperdício que uma conferência de dois
 * segundos evita. A conferência é feita uma vez, no início, e não por bloco.
 */
async function conferirAmbiente() {
  console.log('  Conferindo o ambiente...');
  const faltando = [];

  const precisaApi = SELECIONADOS.some((p) => p.precisa.includes('api'));
  if (precisaApi) {
    try {
      const r = await fetch(`${API.replace('/api', '')}/api/health`);
      if (!r.ok) throw new Error(String(r.status));
      console.log(`    [ok]  API respondendo em ${API}`);
    } catch {
      faltando.push(`a API não respondeu em ${API} — rode "npm run dev" em outro terminal`);
    }
  }

  const precisaWeb = SELECIONADOS.some((p) => p.precisa.includes('web'));
  if (precisaWeb) {
    try {
      const r = await fetch('http://localhost:5173');
      if (!r.ok) throw new Error(String(r.status));
      console.log('    [ok]  interface respondendo em http://localhost:5173');
    } catch {
      faltando.push('a interface não respondeu em http://localhost:5173 — faz parte do "npm run dev"');
    }
  }

  const precisaK6 = SELECIONADOS.some((p) => p.precisa.includes('k6'));
  if (precisaK6) {
    const temK6 = await new Promise((res) => {
      const p = spawn('k6', ['version'], { shell: true, stdio: 'ignore' });
      p.on('close', (c) => res(c === 0));
      p.on('error', () => res(false));
    });
    if (temK6) console.log('    [ok]  k6 encontrado no caminho');
    else faltando.push('o k6 não está no PATH — os blocos de carga seriam pulados');
  }

  if (faltando.length) {
    console.log('\n  Não dá para começar:\n');
    for (const f of faltando) console.log(`    - ${f}`);
    console.log('\n  Resolva e rode de novo. Nada foi executado.\n');
    process.exit(1);
  }
  console.log('');
}

/*
 * Envolve em aspas o que tiver espaço ou caractere que o interpretador leia.
 *
 * Com shell ligado, o Node junta comando e argumentos num texto só e entrega
 * ao interpretador de comandos, que separa por espaço. Sem aspas, dois
 * caminhos deste projeto se partem ao meio: o executável do Node, em
 * "C:\Program Files\nodejs", e a própria pasta do trabalho, em "Área de
 * Trabalho". O erro que aparece é "'C:\Program' não é reconhecido", que não
 * diz nada sobre a causa.
 *
 * O shell é necessário porque npm, npx e k6 são arquivos de lote no Windows,
 * e o Node se recusa a executá-los sem interpretador desde a correção de
 * segurança que fechou a injeção por argumento. Como não dá para desligá-lo,
 * resta citar corretamente.
 */
const aspas = (texto) => (/[\s&|<>^()]/.test(texto) ? `"${texto}"` : texto);

/** Roda um bloco, mostrando a saída ao vivo e guardando-a. */
function rodar(passo) {
  return new Promise((resolve) => {
    const inicio = Date.now();
    const pedacos = [];

    const processo = spawn(aspas(passo.comando), passo.argumentos.map(aspas), {
      cwd: RAIZ,
      shell: true,
      env: { ...process.env, FORCE_COLOR: '0', ...(passo.ambiente || {}) }
    });

    /*
     * A saída é mostrada e guardada ao mesmo tempo.
     *
     * Só guardar deixaria quem está olhando sem saber se o processo travou ou
     * está medindo; só mostrar perderia o registro, que é o motivo deste
     * script existir.
     */
    const capturar = (fluxo) => (dado) => {
      const texto = dado.toString();
      pedacos.push(texto);
      fluxo.write(texto);
    };
    processo.stdout.on('data', capturar(process.stdout));
    processo.stderr.on('data', capturar(process.stderr));

    processo.on('error', (e) => {
      pedacos.push(`\nFalha ao iniciar: ${e.message}\n`);
      resolve({ ok: false, codigo: -1, segundos: 0, saida: pedacos.join(''), erro: e.message });
    });

    processo.on('close', (codigo) => {
      resolve({
        ok: codigo === 0,
        codigo,
        segundos: Math.round((Date.now() - inicio) / 1000),
        saida: pedacos.join('')
      });
    });
  });
}

/** Pergunta ao próprio processo da API se ele subiu com o vigia de arquivos. */
async function temVigiaDeArquivos() {
  try {
    const r = await fetch(`${API}/health`);
    const d = await r.json();
    return d.vigia_de_arquivos === true;
  } catch {
    /*
     * Sem resposta, assume-se que não há vigia.
     *
     * A alternativa seria bloquear por precaução, e isso pararia a execução
     * por causa de uma versão da API anterior a este campo — que responde sem
     * ele e é perfeitamente utilizável. Falhar aberto, aqui, custa menos.
     */
    return false;
  }
}

/** Espera o usuário confirmar, ou seguir sozinho depois do tempo. */
function esperarConfirmacao(segundos = 600) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      console.log('  (terminal não interativo: seguindo em frente)');
      return resolve(false);
    }
    const fim = Date.now() + segundos * 1000;
    const aviso = setInterval(() => {
      const faltam = Math.round((fim - Date.now()) / 60000);
      if (faltam > 0) console.log(`  ... aguardando, ${faltam} min até seguir sozinho`);
    }, 120000);

    const encerrar = (trocou) => {
      clearInterval(aviso); clearTimeout(relogio);
      process.stdin.removeListener('data', aoDigitar);
      process.stdin.pause();
      resolve(trocou);
    };
    const aoDigitar = () => encerrar(true);
    const relogio = setTimeout(() => {
      console.log('\n  Tempo esgotado. Seguindo com a API como está.');
      encerrar(false);
    }, segundos * 1000);

    process.stdin.resume();
    process.stdin.once('data', aoDigitar);
  });
}

/**
 * Antes da observação longa, confere se a API está num estado que permite
 * medi-la por horas — e, se não estiver, espera a troca.
 *
 * A conferência acontece aqui, e não no início da execução, porque é aqui que
 * ela importa: os blocos curtos precisam do "npm run dev" para ter a
 * interface no ar, e trocar antes deles quebraria o bloco 3.
 */
async function prepararObservacao() {
  console.log('\n' + '='.repeat(74));
  console.log('  Antes da observação de disponibilidade');
  console.log('='.repeat(74));

  if (!await temVigiaDeArquivos()) {
    console.log('  [ok]  a API está rodando sem vigia de arquivos. Pode seguir.\n');
    return;
  }

  console.log('  A API está com o vigia de arquivos ligado (node --watch).\n');
  console.log('  Isso a reinicia a cada alteração de arquivo. O projeto está numa pasta');
  console.log('  sincronizada em nuvem: basta a sincronização tocar num arquivo para a');
  console.log('  API cair e voltar, e o monitor registra isso como indisponibilidade.');
  console.log(`  A ${99.9}% em ${HORAS} h o orçamento é de `
    + `${Math.round(HORAS * 3600 * 0.001)} segundos — uma reinicialização consome boa parte.\n`);
  console.log('  Faça agora, em outro terminal:\n');
  console.log('      1. encerre o "npm run dev" (Ctrl+C)');
  console.log('      2. suba só a API:  npm start --prefix server');
  console.log('      3. pause a sincronização do OneDrive pelas próximas horas');
  console.log('      4. feche o editor com o projeto aberto\n');
  console.log('  A interface não é necessária daqui em diante: o monitor sonda a API.\n');
  console.log('  Quando terminar, volte aqui e tecle ENTER para iniciar a observação.');

  const trocou = await esperarConfirmacao();
  if (!trocou) return;

  /* Conferência depois da troca: a API nova precisa estar no ar e sem vigia. */
  for (let tentativa = 1; tentativa <= 10; tentativa++) {
    try {
      const r = await fetch(`${API}/health`);
      const d = await r.json();
      if (d.ok && !d.vigia_de_arquivos) {
        console.log('\n  [ok]  API no ar, sem vigia. Iniciando a observação.\n');
        return;
      }
      if (d.ok && d.vigia_de_arquivos) {
        console.log('  A API respondeu, mas ainda com o vigia ligado. Conferindo de novo...');
      }
    } catch {
      console.log(`  Aguardando a API voltar... (${tentativa}/10)`);
    }
    await new Promise((res) => setTimeout(res, 3000));
  }

  console.log('\n  A API não voltou sem vigia depois de 30 segundos.');
  console.log('  A observação vai começar assim mesmo — mas, se houver reinicializações,');
  console.log('  elas aparecerão como indisponibilidade no resultado.\n');
}

/** Lê o resultado do RNF004 da última observação registrada. */
function disponibilidadeAnterior() {
  const arq = path.join(AQUI, 'bloco4', 'evidencias', 'rnf004-resultado.json');
  if (!fs.existsSync(arq)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(arq, 'utf8'));
    return {
      percentual: d.percentual,
      alvo: d.alvo,
      atende: d.atende,
      observado_h: Number((d.observado_ms / 3600000).toFixed(2)),
      interrupcoes: d.interrupcoes?.length ?? 0,
      indisponivel_s: Math.round((d.indisponivel_ms || 0) / 1000),
      quando: d.fim
    };
  } catch { return null; }
}

/* ------------------------------------------------------------------ */

async function principal() {
  cabecalho();

  if (LISTAR) { planoEmTexto(); process.exit(0); }

  await conferirAmbiente();

  fs.mkdirSync(SAIDA, { recursive: true });
  const pasta = path.join(SAIDA, carimbo);
  fs.mkdirSync(pasta, { recursive: true });

  const resultados = [];

  for (const [i, passo] of SELECIONADOS.entries()) {
    /* A observação longa tem preparo próprio, e ele vem logo antes dela. */
    if (passo.observacao) await prepararObservacao();

    console.log('\n' + linha('='));
    console.log(`  [${i + 1}/${SELECIONADOS.length}] ${passo.nome}`);
    console.log(`  ${passo.mede}`);
    if (passo.observacao) {
      console.log(`  Término previsto: ${new Date(Date.now() + HORAS * 3600000)
        .toLocaleString('pt-BR')}`);
    }
    console.log(linha('='));

    const r = await rodar(passo);

    /* A saída de cada bloco vai para arquivo próprio, com o nome do bloco. */
    const arquivo = path.join(pasta, `${passo.id.replace(/:/g, '-')}.txt`);
    fs.writeFileSync(arquivo, r.saida, 'utf8');

    resultados.push({
      id: passo.id, nome: passo.nome, mede: passo.mede, apoio: !!passo.apoio,
      ok: r.ok, codigo: r.codigo, segundos: r.segundos,
      saida: path.relative(RAIZ, arquivo)
    });

    const dur = r.segundos >= 3600
      ? `${(r.segundos / 3600).toFixed(2)} h`
      : r.segundos >= 120 ? `${Math.round(r.segundos / 60)} min` : `${r.segundos}s`;
    console.log(`\n  ${r.ok ? 'concluído' : 'FALHOU'} em ${dur} — saída em ${path.relative(RAIZ, arquivo)}`);
  }

  /* ---------- consolidação ---------- */
  const rnf004 = disponibilidadeAnterior();
  const medicoes = {};
  for (const nome of ['rnf001-ultimo.json', 'rnf001-cache.json', 'rnf012-ultimo.json',
    'rnf005-resultado.json', 'rnf006-resultado.json']) {
    const arq = path.join(AQUI, 'bloco4', 'evidencias', nome);
    if (fs.existsSync(arq)) medicoes[nome] = path.relative(RAIZ, arq);
  }
  for (const nome of ['rnf002-medicoes.csv', 'rnf003-fluxos.csv', 'rnf010-acessibilidade.json',
    'resultado.json']) {
    const arq = path.join(AQUI, 'bloco3', 'evidencias', nome);
    if (fs.existsSync(arq)) medicoes[nome] = path.relative(RAIZ, arq);
  }

  const falhas = resultados.filter((r) => !r.ok);
  const consolidado = {
    inicio: agora.toISOString(),
    fim: new Date().toISOString(),
    duracao_s: resultados.reduce((s, r) => s + r.segundos, 0),
    modo: RAPIDO ? 'rápido (sem blocos de carga)' : 'completo (sem RNF004)',
    blocos: resultados,
    aprovados: resultados.length - falhas.length,
    total: resultados.length,
    rnf004_observacao_anterior: rnf004,
    evidencias_atualizadas: medicoes
  };

  fs.writeFileSync(path.join(pasta, 'resumo.json'),
    JSON.stringify(consolidado, null, 2), 'utf8');

  /* ---------- relatório legível ---------- */
  const md = [];
  md.push(`# Verificação dos requisitos não funcionais — ${agora.toLocaleString('pt-BR')}`);
  md.push('');
  md.push(`Modo: ${consolidado.modo}. Duração total: ${consolidado.duracao_s >= 60 ?
    Math.round(consolidado.duracao_s / 60) + ' min' : consolidado.duracao_s + ' s'}.`);
  md.push('');
  md.push('## Blocos executados');
  md.push('');
  for (const r of resultados) {
    md.push(`- **${r.ok ? 'OK' : 'FALHOU'}** — ${r.nome} (${r.segundos}s)`);
    md.push(`  - mede: ${r.mede}`);
    md.push(`  - saída: \`${r.saida}\``);
  }
  md.push('');
  md.push('## RNF004 — disponibilidade');
  md.push('');
  const observouAgora = COM_RNF004 && resultados.some((x) => x.id === 'rnf004' && x.ok);
  if (rnf004 && observouAgora) {
    md.push(`Executado nesta passada, como último bloco, com janela declarada de ${HORAS} h.`);
    md.push('');
    md.push(`- Disponibilidade: **${rnf004.percentual.toFixed(4)}%** (alvo ${rnf004.alvo}%)`);
    md.push(`- Tempo efetivamente observado: ${rnf004.observado_h} h`);
    md.push(`- Interrupções: ${rnf004.interrupcoes}, somando ${rnf004.indisponivel_s} s`);
    const cobertura = (rnf004.observado_h / HORAS) * 100;
    md.push(`- Cobertura da janela: ${cobertura.toFixed(0)}%`);
    if (cobertura < 95) {
      md.push('');
      md.push(`> A cobertura ficou abaixo de 95%: houve ${(HORAS - rnf004.observado_h).toFixed(2)} h `
        + 'em que o monitor não estava sondando. Esse tempo fica fora do denominador e precisa ser '
        + 'declarado junto do percentual — o resultado vale para o tempo efetivamente observado, e '
        + 'não para a janela inteira.');
    }
  } else if (rnf004) {
    md.push(`Não executado nesta passada: a observação leva horas. Resultado aproveitado da `
      + `observação encerrada em ${new Date(rnf004.quando).toLocaleString('pt-BR')}.`);
    md.push('');
    md.push(`- Disponibilidade: **${rnf004.percentual.toFixed(4)}%** (alvo ${rnf004.alvo}%)`);
    md.push(`- Tempo efetivamente observado: ${rnf004.observado_h} h`);
    md.push(`- Interrupções: ${rnf004.interrupcoes}, somando ${rnf004.indisponivel_s} s`);
  } else {
    md.push('Nenhuma observação registrada. Rode `npm run verificar-tudo -- --com-rnf004` '
      + 'quando houver uma janela livre.');
  }
  md.push('');
  md.push('## Arquivos de evidência atualizados');
  md.push('');
  for (const caminho of Object.values(medicoes)) {
    md.push(`- \`${caminho}\``);
  }
  md.push('');
  if (falhas.length) {
    md.push('## Blocos que falharam');
    md.push('');
    for (const f of falhas) md.push(`- ${f.nome} — código ${f.codigo}, saída em \`${f.saida}\``);
    md.push('');
  }

  fs.writeFileSync(path.join(pasta, 'RELATORIO.md'), md.join('\n'), 'utf8');

  /*
   * Guarda as dez execuções mais recentes, e descarta as anteriores.
   *
   * Cada execução grava a saída completa de nove blocos, e o histórico cresce
   * depressa. Dez é o suficiente para comparar com as últimas semanas e para
   * mostrar que a verificação foi repetida; manter todas transformaria a
   * pasta de evidências num depósito em que o arquivo relevante fica difícil
   * de achar — que é o oposto do que uma pasta de evidências serve.
   *
   * O descarte é das execuções inteiras, da mais antiga para a mais nova, e
   * nunca toca nos arquivos de evidência dos requisitos: aqueles ficam em
   * bloco3/evidencias e bloco4/evidencias, e são os que o texto cita.
   */
  const LIMITE = 10;
  const anteriores = fs.readdirSync(SAIDA)
    .filter((n) => fs.statSync(path.join(SAIDA, n)).isDirectory())
    .sort();
  for (const velha of anteriores.slice(0, Math.max(0, anteriores.length - LIMITE))) {
    fs.rmSync(path.join(SAIDA, velha), { recursive: true, force: true });
    console.log(`\n  Execução antiga descartada: ${velha}`);
  }

  /* ---------- resumo no terminal ---------- */
  console.log('\n\n' + '='.repeat(74));
  console.log('  RESUMO');
  console.log('='.repeat(74));
  for (const r of resultados) {
    const d = r.segundos >= 3600 ? `${(r.segundos / 3600).toFixed(1)}h`
      : r.segundos >= 120 ? `${Math.round(r.segundos / 60)}min` : `${r.segundos}s`;
    console.log(`  ${(r.ok ? 'ok    ' : 'FALHOU')} ${d.padStart(6)}  ${r.nome}`);
  }
  console.log(linha());
  const totalLegivel = consolidado.duracao_s >= 3600
    ? `${(consolidado.duracao_s / 3600).toFixed(1)} horas`
    : consolidado.duracao_s >= 60 ? `${Math.round(consolidado.duracao_s / 60)} minutos`
      : `${consolidado.duracao_s} segundos`;
  console.log(`  ${consolidado.aprovados} de ${consolidado.total} blocos concluídos em ${totalLegivel}.`);

  if (rnf004) {
    const origem = observouAgora ? 'medido nesta execução' :
      `da observação de ${new Date(rnf004.quando).toLocaleDateString('pt-BR')}`;
    console.log(`\n  RNF004, ${origem}: ${rnf004.percentual.toFixed(4)}% sobre `
      + `${rnf004.observado_h} h efetivamente observadas.`);
  }

  console.log(`\n  Tudo gravado em verificacoes/execucoes/${carimbo}/`);
  console.log(`    RELATORIO.md   leitura rápida do que aconteceu`);
  console.log(`    resumo.json    o mesmo, para processar`);
  console.log(`    <bloco>.txt    a saída completa de cada bloco\n`);

  if (falhas.length) {
    console.log(`  ${falhas.length} bloco(s) falharam. Abra o .txt correspondente para ver onde.\n`);
    process.exit(1);
  }
  console.log('  Nenhuma falha.\n');
}

principal().catch((e) => {
  console.error(`\n  Falha inesperada: ${e.message}\n`);
  process.exit(1);
});
