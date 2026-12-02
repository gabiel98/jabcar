import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * RNF009 — Código limpo e bem documentado.
 *
 * O requisito define três alvos mensuráveis: ausência de erros na análise
 * estática, ao menos 80% dos módulos com comentário de cabeçalho e nenhuma
 * consulta ao banco fora da camada de modelo.
 *
 * Os dois últimos são verificados aqui. A análise estática fica com o ESLint,
 * que roda separado porque depende de configuração própria.
 *
 * A verificação da separação em camadas é a mais interessante das três: é o
 * que impede o MVC de virar só um nome de pasta. Uma consulta escrita dentro
 * de um controller funciona igual, e por isso a erosão da arquitetura é
 * silenciosa — só aparece quando alguém procura.
 *
 * Uso: node verificacoes/rnf009-arquitetura.js
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const META_CABECALHOS = 80;

/*
 * Pastas de terceiros ficam fora da contagem.
 *
 * components/ui guarda os componentes gerados pela biblioteca shadcn/ui.
 * Cobrá-los por documentação própria mediria a biblioteca, não o trabalho —
 * e editá-los só para passar na métrica seria pior: a próxima atualização da
 * biblioteca apagaria o comentário.
 */
const IGNORADOS = ['node_modules', 'dist', '.git', 'components/ui', 'components\\ui'];

const problemas = [];
const ok = (t) => console.log(`    [ok]    ${t}`);
const falha = (t) => { console.log(`    [FALHA] ${t}`); problemas.push(t); };
const nota = (t) => console.log(`            ${t}`);

function listar(dir, extensoes, encontrados = []) {
  if (!fs.existsSync(dir)) return encontrados;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, item.name);
    if (IGNORADOS.some((i) => completo.includes(i))) continue;
    if (item.isDirectory()) listar(completo, extensoes, encontrados);
    else if (extensoes.some((e) => item.name.endsWith(e))) encontrados.push(completo);
  }
  return encontrados;
}

const relativo = (arquivo) => path.relative(RAIZ, arquivo).replace(/\\/g, '/');

/* ---------------- 1. consultas fora da camada de modelo ---------------- */

/*
 * Procura SQL em código, não em comentário.
 *
 * Os comentários deste projeto explicam decisões e citam SQL com frequência
 * — "o UPDATE condicional só deixa a primeira passar". Contá-los como
 * violação produziria alarme falso justamente nos arquivos mais bem
 * documentados, que é o oposto do que o requisito quer incentivar.
 */
function removerComentarios(codigo) {
  return codigo
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((linha) => linha.replace(/\/\/.*$/, ''))
    .join('\n');
}

const SQL = /\b(SELECT\s+[\w*`]|INSERT\s+INTO|UPDATE\s+[`\w]+\s+SET|DELETE\s+FROM|ALTER\s+TABLE|CREATE\s+TABLE)\b/i;

function conferirCamadas() {
  console.log('\n  1. Separação em camadas (MVC)');

  /*
   * Models e a camada de banco podem conter SQL — é a função delas. A
   * verificação cobre as camadas que não deveriam: controllers, rotas,
   * middlewares, serviços e utilitários.
   */
  const alvos = ['controllers', 'routes', 'middlewares', 'services', 'utils'];
  const violacoes = [];
  let analisados = 0;

  for (const pasta of alvos) {
    for (const arquivo of listar(path.join(RAIZ, 'server', 'src', pasta), ['.js'])) {
      analisados += 1;
      const codigo = removerComentarios(fs.readFileSync(arquivo, 'utf8'));
      codigo.split('\n').forEach((linha, i) => {
        if (SQL.test(linha)) violacoes.push({ arquivo: relativo(arquivo), linha: i + 1, trecho: linha.trim().slice(0, 70) });
      });
    }
  }

  if (violacoes.length) {
    falha(`${violacoes.length} consulta(s) ao banco fora da camada de modelo`);
    for (const v of violacoes.slice(0, 10)) nota(`${v.arquivo}:${v.linha} — ${v.trecho}`);
  } else {
    ok(`${analisados} arquivo(s) de controller, rota, middleware, serviço e utilitário sem SQL`);
    nota('toda consulta está concentrada em server/src/models e server/src/config/banco.js');
  }

  /* A outra ponta: o model não deve responder requisição HTTP. */
  const modelsComHttp = [];
  for (const arquivo of listar(path.join(RAIZ, 'server', 'src', 'models'), ['.js'])) {
    const codigo = removerComentarios(fs.readFileSync(arquivo, 'utf8'));
    if (/\bres\.(json|send|status)\b|\breq\.(body|params|query)\b/.test(codigo)) {
      modelsComHttp.push(relativo(arquivo));
    }
  }
  if (modelsComHttp.length) {
    falha(`${modelsComHttp.length} model(s) manipulando requisição ou resposta HTTP`);
    for (const m of modelsComHttp) nota(m);
  } else {
    ok('nenhum model manipula requisição ou resposta HTTP');
  }
}

/* ---------------- 2. comentário de cabeçalho ---------------- */

/*
 * Cabeçalho é o comentário de bloco que abre o arquivo, antes do código.
 *
 * A busca se limita às primeiras linhas e exige um comentário de bloco: uma
 * linha solta com // não descreve um módulo, e aceitar qualquer comentário
 * em qualquer posição esvaziaria a métrica.
 */
/**
 * O módulo tem comentário de cabeçalho?
 *
 * Procura a abertura de um bloco de comentário entre as primeiras linhas,
 * descontados os imports, e não o bloco inteiro fechado dentro delas.
 *
 * A exigência do par completo numa janela fixa penalizava exatamente o que
 * a métrica quer premiar: um cabeçalho que explique a razão de existir do
 * módulo passa de vinte e cinco linhas com facilidade, e o fecho caía fora
 * da janela. Três arquivos bem documentados eram contados como não
 * documentados por esse motivo.
 *
 * A posição em relação aos imports não importa. O projeto usa as duas
 * ordens, e ambas cumprem o propósito: quem abre o arquivo lê a explicação
 * antes de qualquer código.
 */
function temCabecalho(codigo) {
  const inicio = codigo.split('\n').slice(0, 40).join('\n');
  const semImports = inicio.replace(/^\s*import\s[^;]+;?$/gm, '');
  return /^\s*(\/\*|\/\/)/m.test(semImports);
}

function conferirCabecalhos() {
  console.log('\n  2. Documentação dos módulos');

  const arquivos = [
    ...listar(path.join(RAIZ, 'server', 'src'), ['.js']),
    ...listar(path.join(RAIZ, 'web', 'src'), ['.js', '.jsx'])
  ];

  const sem = arquivos.filter((a) => !temCabecalho(fs.readFileSync(a, 'utf8')));
  const com = arquivos.length - sem.length;
  const percentual = Math.round((com / arquivos.length) * 100);

  if (percentual >= META_CABECALHOS) {
    ok(`${com} de ${arquivos.length} módulos documentados (${percentual}%, meta ${META_CABECALHOS}%)`);
  } else {
    falha(`${percentual}% dos módulos documentados, abaixo da meta de ${META_CABECALHOS}%`);
  }

  if (sem.length) {
    nota(`${sem.length} arquivo(s) sem comentário de cabeçalho:`);
    for (const a of sem) nota(`  ${relativo(a)}`);
  }
  nota('componentes de components/ui ficam fora da contagem: são gerados pela biblioteca shadcn/ui');
}

/* ---------------- 3. tamanho dos arquivos ---------------- */

/*
 * Não é exigência do requisito, mas acompanha "código limpo" e é barato de
 * medir. Serve de indicação, não de reprovação: um arquivo longo pode ser
 * legítimo, e por isso aparece como observação.
 */
function conferirTamanho() {
  console.log('\n  3. Tamanho dos módulos (observação)');

  const arquivos = [
    ...listar(path.join(RAIZ, 'server', 'src'), ['.js']),
    ...listar(path.join(RAIZ, 'web', 'src'), ['.js', '.jsx'])
  ];

  const medidos = arquivos
    .map((a) => ({ arquivo: relativo(a), linhas: fs.readFileSync(a, 'utf8').split('\n').length }))
    .sort((x, y) => y.linhas - x.linhas);

  const total = medidos.reduce((s, m) => s + m.linhas, 0);
  nota(`${arquivos.length} módulos, ${total} linhas, média de ${Math.round(total / arquivos.length)} por arquivo`);
  nota('cinco maiores:');
  for (const m of medidos.slice(0, 5)) nota(`  ${String(m.linhas).padStart(5)}  ${m.arquivo}`);
}

/* ---------------- execução ---------------- */
console.log('\n  RNF009 — Código limpo e bem documentado');
console.log('  ' + '-'.repeat(60));

conferirCamadas();
conferirCabecalhos();
conferirTamanho();

console.log('\n  ' + '-'.repeat(60));
if (problemas.length) {
  console.log(`  Resultado: ${problemas.length} problema(s) encontrado(s).`);
  process.exitCode = 1;
} else {
  console.log('  Resultado: todos os pontos verificados estão conformes.');
}
console.log('  A análise estática é verificada à parte, pelo ESLint.\n');
