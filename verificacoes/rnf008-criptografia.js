import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

/**
 * RNF008 — Criptografia.
 *
 * O requisito pede quatro coisas verificáveis por inspeção automatizada:
 * senhas com hashing forte, nenhuma senha em texto claro, segredos fora do
 * código-fonte e comunicação por TLS.
 *
 * As três primeiras são conferidas aqui. A quarta depende do ambiente de
 * publicação e é verificada à parte, com o servidor atendendo em HTTPS.
 *
 * O script lê o banco e o repositório sem alterar nada, e termina com código
 * de saída diferente de zero quando encontra problema — o que permite usá-lo
 * em uma esteira de integração contínua.
 *
 * Uso: node verificacoes/rnf008-criptografia.js
 */

/*
 * A raiz do projeto é o diretório acima deste arquivo.
 *
 * O fileURLToPath é necessário no Windows: o pathname de uma URL de arquivo
 * vem como /C:/caminho, com uma barra a mais que o sistema não entende.
 */
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* As credenciais do banco ficam no .env do servidor, não na raiz. */
dotenv.config({ path: path.join(RAIZ, 'server', '.env') });

/* O formato do bcrypt é público e reconhecível pelo prefixo e pelo tamanho. */
const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/*
 * Padrões que indicam segredo escrito direto no código.
 *
 * A busca é por atribuição literal, não por menção: `process.env.JWT_SECRET`
 * é exatamente o que se quer encontrar no código, enquanto
 * `const senha = 'abc123'` é o que não pode existir.
 */
const SUSPEITOS = [
  { nome: 'token do Telegram', padrao: /\d{8,10}:AA[\w-]{30,}/ },
  { nome: 'senha ou chave literal',
    padrao: /(senha|password|secret|token|api_?key)\s*[:=]\s*['"][^'"\s]{8,}['"]/i },
  { nome: 'chave privada', padrao: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ }
];

/*
 * O que fica fora da varredura, e por quê.
 *
 * O .env é o lugar certo dos segredos: o requisito pede que eles estejam
 * fora do código-fonte, não que não existam. Acusá-lo inverteria o critério
 * — o que se verifica sobre ele é outra coisa, que esteja no .gitignore e
 * portanto não vá para o repositório, conferido logo abaixo.
 *
 * O .env.example é o modelo, com campos vazios, e esta própria pasta contém
 * os padrões de busca escritos por extenso.
 */
const TOLERADOS = [
  `${path.sep}.env`,   // o arquivo de configuração real, nunca versionado
  '.env.example',
  'verificacoes',
  'node_modules', 'dist', '.git', 'package-lock.json'
];

const ok = (texto) => console.log(`    [ok]    ${texto}`);
const falha = (texto) => { console.log(`    [FALHA] ${texto}`); problemas.push(texto); };
const nota = (texto) => console.log(`            ${texto}`);
const problemas = [];

/* ---------------- 1. senhas no banco ---------------- */
async function conferirSenhas() {
  console.log('\n  1. Armazenamento de senhas');

  const conexao = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME || 'jabcar'
  });

  try {
    const [linhas] = await conexao.query('SELECT id, email, senha_hash FROM usuarios');
    const fracas = linhas.filter((l) => !BCRYPT.test(String(l.senha_hash || '')));

    if (fracas.length) {
      falha(`${fracas.length} de ${linhas.length} senha(s) fora do formato bcrypt`);
      for (const f of fracas.slice(0, 5)) nota(`conta ${f.email}`);
    } else {
      ok(`${linhas.length} senha(s) com bcrypt, nenhuma em texto claro`);
      nota(`exemplo do formato: ${String(linhas[0].senha_hash).slice(0, 7)}... (${linhas[0].senha_hash.length} caracteres)`);
    }

    /* O custo do bcrypt é o número após o segundo cifrão. */
    const custos = [...new Set(linhas
      .map((l) => String(l.senha_hash).split('$')[2])
      .filter(Boolean))];
    if (custos.every((c) => Number(c) >= 10)) ok(`fator de custo ${custos.join(', ')} (mínimo recomendado: 10)`);
    else falha(`fator de custo abaixo de 10: ${custos.join(', ')}`);

    /* Tokens de recuperação não podem ficar guardados depois de usados. */
    const [[pendentes]] = await conexao.query(
      'SELECT COUNT(*) AS total FROM usuarios WHERE token_recuperacao IS NOT NULL AND token_expira < NOW()');
    if (Number(pendentes.total) === 0) ok('nenhum token de recuperação vencido guardado');
    else falha(`${pendentes.total} token(s) de recuperação vencido(s) ainda no banco`);
  } finally {
    await conexao.end();
  }
}

/* ---------------- 2. segredos no código ---------------- */
function listarArquivos(dir, encontrados = []) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, item.name);
    if (TOLERADOS.some((t) => completo.includes(t))) continue;
    if (item.isDirectory()) listarArquivos(completo, encontrados);
    else if (/\.(js|jsx|json|sql|env|md|bat)$/i.test(item.name)) encontrados.push(completo);
  }
  return encontrados;
}

function conferirSegredos() {
  console.log('\n  2. Segredos fora do código-fonte');

  const arquivos = listarArquivos(RAIZ);
  const achados = [];

  for (const arquivo of arquivos) {
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    for (const { nome, padrao } of SUSPEITOS) {
      const linha = conteudo.split('\n').findIndex((l) => padrao.test(l));
      if (linha >= 0) {
        achados.push({ arquivo: path.relative(RAIZ, arquivo), linha: linha + 1, nome });
      }
    }
  }

  if (achados.length) {
    falha(`${achados.length} possível(is) segredo(s) escrito(s) no código`);
    for (const a of achados) nota(`${a.arquivo}:${a.linha} — ${a.nome}`);
  } else {
    ok(`${arquivos.length} arquivo(s) varrido(s), nenhum segredo literal encontrado`);
  }

  /* O .env guarda os segredos de verdade e não pode ir para o repositório. */
  const gitignore = path.join(RAIZ, '.gitignore');
  if (fs.existsSync(gitignore)) {
    const conteudo = fs.readFileSync(gitignore, 'utf8');
    if (/^\s*\.env\s*$/m.test(conteudo) || /\*\*\/\.env/.test(conteudo)) {
      ok('.env está no .gitignore');
    } else {
      falha('.env não aparece no .gitignore: os segredos iriam para o repositório');
    }
  } else {
    falha('não há .gitignore no projeto');
  }
}

/* ---------------- 3. chaves em uso ---------------- */
function conferirChaves() {
  console.log('\n  3. Chaves configuradas');

  const padroes = {
    JWT_SECRET: 'jabcar-dev-secret',
    CRYPTO_KEY: 'jabcar-dev-cripto'
  };

  /*
   * Os textos do arquivo-modelo contam como não configurado.
   *
   * Comparar só com o padrão do código deixava passar quem copiou o
   * .env.example sem editar: "troque-esta-chave-em-producao" é diferente do
   * padrão e tem o tamanho exigido, mas é instrução, não segredo. Qualquer
   * um que leia o repositório conhece esses valores.
   */
  const DO_MODELO = [
    'troque-esta-chave-em-producao',
    'troque-esta-chave-antes-do-primeiro-uso',
    'sua-chave-secreta-aqui'
  ];

  for (const [chave, padrao] of Object.entries(padroes)) {
    const valor = process.env[chave];
    if (!valor) {
      nota(`${chave} não definida: o sistema usa o valor padrão do código`);
      falha(`${chave} está com o valor de desenvolvimento, publicado no repositório`);
    } else if (valor === padrao) {
      falha(`${chave} está com o valor de desenvolvimento, publicado no repositório`);
    } else if (DO_MODELO.includes(valor)) {
      falha(`${chave} está com o texto de exemplo do .env.example, que não é segredo`);
    } else if (valor.length < 16) {
      falha(`${chave} tem ${valor.length} caracteres; o mínimo adotado é 16`);
    } else {
      ok(`${chave} definida, própria e com ${valor.length} caracteres`);
    }
  }

  /*
   * Cada segredo serve a um propósito e precisa de valor próprio.
   *
   * Reutilizar o mesmo texto junta os riscos: o JWT_SECRET circula em mais
   * lugares — aparece em log de erro, em exceção, na depuração de uma sessão
   * — e, se for igual à CRYPTO_KEY, um vazamento dele entrega também os
   * documentos cifrados. Há ainda o lado prático: trocar o JWT_SECRET custa
   * uma relogagem, trocar a CRYPTO_KEY exige rotação dos dados. Iguais, não
   * dá para mexer em um sem mexer no outro.
   */
  const definidos = Object.keys(padroes)
    .map((chave) => [chave, process.env[chave]])
    .filter(([, valor]) => valor);

  for (let i = 0; i < definidos.length; i += 1) {
    for (let j = i + 1; j < definidos.length; j += 1) {
      if (definidos[i][1] === definidos[j][1]) {
        falha(`${definidos[i][0]} e ${definidos[j][0]} usam o mesmo valor: `
          + 'um vazamento comprometeria os dois ao mesmo tempo');
      }
    }
  }
  if (definidos.length > 1 && !problemas.some((p) => p.includes('mesmo valor'))) {
    ok('cada segredo tem valor próprio');
  }

  const tls = process.env.HTTPS_CERT && process.env.HTTPS_KEY;
  if (tls) ok('HTTPS configurado: o tráfego sai cifrado');
  else nota('HTTPS não configurado — esperado em desenvolvimento; exigido em publicação');
}

/* ---------------- execução ---------------- */
console.log('\n  RNF008 — Criptografia');
console.log('  ' + '-'.repeat(60));

try {
  await conferirSenhas();
  conferirSegredos();
  conferirChaves();

  console.log('\n  ' + '-'.repeat(60));
  if (problemas.length) {
    console.log(`  Resultado: ${problemas.length} problema(s) encontrado(s).\n`);
    process.exitCode = 1;
  } else {
    console.log('  Resultado: todos os pontos verificados estão conformes.\n');
  }
} catch (erro) {
  console.error(`\n  Falha ao executar a verificação: ${erro.message}\n`);
  process.exitCode = 1;
}
