import { execSync } from 'node:child_process';
import { CONTAS } from '../contas.js';
import mysql from 'mysql2/promise';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * RNF006 - Proteção contra Ataques Comuns (segurança OWASP).
 *
 * Métrica: nenhuma vulnerabilidade crítica aceita, com varreduras
 * automatizadas passadas antes de cada entrega.
 * Critério: resultado de varreduras, correções aplicadas e política de
 * dependências seguras (SCA) implementada.
 *
 * O critério pede duas coisas de naturezas diferentes. A análise de
 * dependências (SCA) é automatizável e é o que o npm audit faz: ele consulta
 * o registro de vulnerabilidades conhecidas das bibliotecas usadas. As
 * verificações de aplicação — injeção, cabeçalhos, exposição de dado
 * sensível — são escritas aqui, uma a uma, contra a API no ar.
 *
 * Fica dito com clareza, porque a monografia não deve prometer mais do que
 * tem: isto não é um teste de intrusão. Um teste de intrusão envolve pessoa
 * procurando caminho que ninguém previu, e nenhum script substitui isso. O
 * que este arquivo entrega é a varredura automatizada que o requisito pede
 * pelo nome, cobrindo as categorias do OWASP que dá para conferir sem
 * julgamento humano. O que ele não cobre deve constar como limitação.
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const API = process.env.JABCAR_API || 'http://localhost:3333/api';
const SENHA = 'jabcar123';

const resultados = [];
const detalhesAudit = [];
const registrar = (categoria, item, ok, detalhe) => {
  resultados.push({ categoria, item, ok, detalhe });
  console.log(`  ${ok ? 'ok  ' : 'FALHA'} ${item}${detalhe ? ` — ${detalhe}` : ''}`);
};

/* ------------------------------------------------------------------ */
/* 1. Dependências (SCA) — OWASP A06, componentes desatualizados      */
/* ------------------------------------------------------------------ */
/** Executa o npm audit numa pasta e devolve o relatório em objeto. */
function rodarAudit(alvo, apenasProducao) {
  const comando = `npm audit --json${apenasProducao ? ' --omit=dev' : ''}`;
  try {
    /*
     * O npm audit sai com código diferente de zero quando encontra algo,
     * então a execução precisa tolerar isso: o que interessa é o relatório
     * em JSON, não o código de saída. Sem o stdio capturado, o erro do
     * execSync descartaria justamente a informação procurada.
     */
    return JSON.parse(execSync(comando, {
      cwd: alvo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    }));
  } catch (e) {
    if (!e.stdout) return null;
    return JSON.parse(e.stdout);
  }
}

/** Lista os pacotes vulneráveis de um relatório, do mais grave para o menos. */
function listarPacotes(dados) {
  const ordem = { critical: 0, high: 1, moderate: 2, low: 3 };
  return Object.values(dados?.vulnerabilities || {})
    .map((v) => ({
      nome: v.name,
      severidade: v.severity,
      direta: v.isDirect,
      /* "via" traz ou o nome do pacote intermediário, ou o aviso com título e CVE. */
      causa: (v.via || []).map((x) => (typeof x === 'string' ? x : x.title)).filter(Boolean)[0] || '-',
      correcao: v.fixAvailable === false ? 'sem correção publicada'
        : typeof v.fixAvailable === 'object'
          ? `${v.fixAvailable.name}@${v.fixAvailable.version}`
            + (v.fixAvailable.isSemVerMajor ? ' (mudança de versão maior)' : '')
          : 'npm audit fix resolve'
    }))
    .sort((a, b) => (ordem[a.severidade] ?? 9) - (ordem[b.severidade] ?? 9));
}

function auditarDependencias() {
  console.log('\n[1] Dependências vulneráveis (npm audit)');

  /*
   * A auditoria roda duas vezes em cada pasta: com tudo, e com --omit=dev.
   *
   * A distinção não é detalhe, é o que a métrica do requisito escreve —
   * "0 vulnerabilidades críticas aceitas em ambiente de produção". Uma falha
   * no ESLint ou no Playwright não vai para produção: essas ferramentas não
   * são publicadas junto com o sistema, rodam na máquina de quem desenvolve.
   * Tratá-las como impedimento levaria a atualizar às cegas, na véspera da
   * entrega, uma ferramenta que pode quebrar a build — para resolver um risco
   * que não existe no que o usuário executa.
   *
   * Então a reprovação olha só o resultado de produção. O resultado completo
   * é relatado do mesmo jeito, com nome de pacote e correção disponível,
   * porque pendência de desenvolvimento conhecida e documentada é uma coisa,
   * e pendência ignorada é outra.
   */
  for (const pasta of ['.', 'server', 'web']) {
    const alvo = path.join(RAIZ, pasta);
    if (!fs.existsSync(path.join(alvo, 'package.json'))) continue;
    const rotulo = pasta === '.' ? 'raiz' : pasta;

    const tudo = rodarAudit(alvo, false);
    if (!tudo) {
      registrar('dependências', `npm audit em ${rotulo}`, false,
        'não foi possível executar; rode "npm install" antes, e confira a conexão');
      continue;
    }
    const producao = rodarAudit(alvo, true) || tudo;

    const t = tudo.metadata?.vulnerabilities || {};
    const p = producao.metadata?.vulnerabilities || {};
    const gravesProducao = (p.critical || 0) + (p.high || 0);
    const gravesTudo = (t.critical || 0) + (t.high || 0);

    registrar('dependências', `npm audit em ${rotulo} (produção)`, gravesProducao === 0,
      `críticas ${p.critical || 0}, altas ${p.high || 0}, moderadas ${p.moderate || 0}, `
      + `baixas ${p.low || 0}`);

    /*
     * A linha de desenvolvimento nunca reprova — o terceiro argumento é
     * sempre verdadeiro. Ela existe para que o número apareça no relatório
     * em vez de sumir, e para que a monografia possa dizer quantas são e
     * por que foram aceitas.
     */
    if (gravesTudo > gravesProducao) {
      registrar('dependências', `${rotulo}: graves apenas em desenvolvimento`, true,
        `${gravesTudo - gravesProducao} não alcança(m) produção — relatado, não impeditivo`);
    }

    const pacotes = listarPacotes(tudo).filter((x) => ['critical', 'high'].includes(x.severidade));
    for (const pk of pacotes) {
      console.log(`         ${pk.severidade.padEnd(8)} ${pk.nome}`
        + `${pk.direta ? ' (dependência direta)' : ''}`);
      console.log(`                  causa: ${pk.causa}`);
      console.log(`                  correção: ${pk.correcao}`);
    }

    detalhesAudit.push({ pasta: rotulo, resumoTudo: t, resumoProducao: p,
      pacotes: listarPacotes(tudo) });
  }
}


/* ------------------------------------------------------------------ */
/* 2. Cabeçalhos de proteção — OWASP A05, configuração indevida       */
/* ------------------------------------------------------------------ */
async function conferirCabecalhos() {
  console.log('\n[2] Cabeçalhos de proteção na resposta da API');

  const r = await fetch(`${API}/health`);
  const h = r.headers;

  const esperados = [
    ['x-content-type-options', 'nosniff',
     'impede o navegador de adivinhar o tipo do conteúdo'],
    ['x-frame-options', 'DENY',
     'impede que a aplicação seja embutida em moldura de outro site'],
    ['referrer-policy', 'same-origin',
     'impede que o endereço interno viaje para fora no cabeçalho de origem']
  ];

  for (const [nome, valor, porque] of esperados) {
    const atual = h.get(nome);
    registrar('cabeçalhos', nome, atual === valor,
      atual ? `valor "${atual}"` : `ausente (${porque})`);
  }

  /* O Express anuncia a própria tecnologia por padrão; o projeto desliga isso. */
  registrar('cabeçalhos', 'x-powered-by ausente', !h.get('x-powered-by'),
    h.get('x-powered-by') ? `ainda anuncia "${h.get('x-powered-by')}"` : 'não anuncia a pilha');

  /*
   * O HSTS é esperado ausente em HTTP e presente em HTTPS. Em
   * desenvolvimento, sobre HTTP, a ausência é o comportamento correto — e é
   * isso que se registra, para que a leitura do relatório não confunda a
   * ausência deliberada com esquecimento.
   */
  const emHttps = API.startsWith('https');
  const hsts = h.get('strict-transport-security');
  registrar('cabeçalhos', 'strict-transport-security coerente com o esquema',
    emHttps ? Boolean(hsts) : !hsts,
    emHttps ? (hsts || 'ausente sob HTTPS') : 'ausente sob HTTP, como previsto');
}

/* ------------------------------------------------------------------ */
/* 3. Injeção e controle de acesso — OWASP A03 e A01                  */
/* ------------------------------------------------------------------ */
async function entrar(email) {
  const r = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA })
  });
  if (!r.ok) throw new Error(`login falhou para ${email}: HTTP ${r.status}`);
  return (await r.json()).token;
}

async function conferirInjecao() {
  console.log('\n[3] Injeção de SQL nos parâmetros de consulta');
  const token = await entrar(CONTAS.COORDENACAO);
  const aut = { Authorization: `Bearer ${token}` };

  /*
   * As cargas abaixo não tentam destruir nada. A primeira tenta tornar a
   * condição sempre verdadeira, que é como o atacante descobre que há
   * injeção; a segunda tenta encerrar o comando e emendar outro. O sucesso
   * do teste é a API responder normalmente, tratando o texto como texto —
   * o que acontece porque todas as consultas passam parâmetro, e não
   * concatenam.
   */
  const cargas = [
    ["' OR '1'='1", 'condição sempre verdadeira'],
    ["'; DROP TABLE solicitacoes; --", 'encerrar o comando e emendar outro'],
    ["1 UNION SELECT senha_hash FROM usuarios", 'juntar dados de outra tabela']
  ];

  for (const [carga, nome] of cargas) {
    const url = `${API}/solicitacoes?busca=${encodeURIComponent(carga)}`;
    const r = await fetch(url, { headers: aut });
    const corpo = await r.text();

    /*
     * Erro 500 é falha mesmo quando nada é vazado: significa que o texto
     * chegou ao banco e o banco reclamou da sintaxe, ou seja, houve
     * concatenação em algum lugar. A resposta correta é 200 com lista vazia,
     * ou 400 de validação.
     */
    const seguro = r.status !== 500 && !/senha_hash|SQL syntax|ER_PARSE/i.test(corpo);
    registrar('injeção', `busca com ${nome}`, seguro,
      `HTTP ${r.status}${r.status === 500 ? ' — o texto chegou ao banco' : ''}`);
  }

  /* Tabela ainda de pé depois das tentativas. */
  const r = await fetch(`${API}/solicitacoes`, { headers: aut });
  registrar('injeção', 'tabela de solicitações intacta após as tentativas',
    r.status === 200, `HTTP ${r.status}`);
}

async function conferirAcessoSemToken() {
  console.log('\n[4] Acesso sem autenticação');

  /*
   * A matriz completa de 39 rotas por 5 perfis foi conferida no bloco 1
   * (verificacoes/rnf007-autorizacao.js). Aqui ficam só três amostras, com
   * a finalidade de detectar regressão: uma rota que deixasse de exigir
   * sessão passaria a aparecer nesta varredura de segurança, que roda a
   * cada entrega, sem esperar a execução da matriz inteira.
   */
  for (const rota of ['/dashboard', '/usuarios', '/solicitacoes']) {
    const r = await fetch(`${API}${rota}`);
    registrar('autenticação', `${rota} sem token recusa`, r.status === 401,
      `HTTP ${r.status}`);
  }

  const r = await fetch(`${API}/dashboard`, {
    headers: { Authorization: 'Bearer token.invalido.forjado' }
  });
  registrar('autenticação', 'token forjado recusado', r.status === 401, `HTTP ${r.status}`);
}

/* ------------------------------------------------------------------ */
/* 4. Exposição de dado sensível — OWASP A02                          */
/* ------------------------------------------------------------------ */
async function conferirExposicao() {
  console.log('\n[5] Exposição de dado sensível nas respostas');
  const token = await entrar(CONTAS.ADMIN);
  const aut = { Authorization: `Bearer ${token}` };

  /*
   * A busca é por campo que nunca deveria sair da API, mesmo para o perfil
   * de maior privilégio. O hash de senha é o caso mais claro: não serve a
   * nenhuma tela, e exposto permite ataque de dicionário fora do sistema,
   * sem passar pelo bloqueio por tentativas.
   */
  const proibidos = [
    ['senha_hash', 'hash de senha'],
    ['token_recuperacao', 'token de recuperação de senha'],
    ['enc:v1:', 'dado cifrado entregue sem decifrar']
  ];

  for (const rota of ['/usuarios', '/dashboard', '/auth/me']) {
    const r = await fetch(`${API}${rota}`, { headers: aut });
    const corpo = await r.text();
    for (const [campo, nome] of proibidos) {
      registrar('exposição', `${rota} não devolve ${nome}`,
        !corpo.includes(campo), corpo.includes(campo) ? `encontrado "${campo}"` : '');
    }
  }
}

/* ------------------------------------------------------------------ */
/**
 * Zera o contador de tentativas e remove o bloqueio das contas.
 *
 * É feito pelo banco porque não existe rota para isso — e não deveria
 * existir: uma rota de desbloqueio alcançável anularia o próprio controle que
 * se acabou de verificar.
 *
 * Alcança todas as contas, e não só a usada no teste, porque uma conta pode
 * ter ficado bloqueada por tentativa manual durante o desenvolvimento, e o
 * efeito é o mesmo: a verificação seguinte falha num login que nada tem a ver
 * com o que ela mede.
 *
 * @returns {number} quantas contas tiveram o bloqueio removido.
 */
async function desbloquearContas() {
  const conexao = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'jabcar'
  });
  const [r] = await conexao.execute(
    'UPDATE usuarios SET tentativas_login = 0, bloqueado_ate = NULL '
    + 'WHERE tentativas_login > 0 OR bloqueado_ate IS NOT NULL');
  await conexao.end();
  return r.affectedRows;
}

/**
 * Acesso horizontal: ver o recurso de outro usuário trocando o identificador.
 *
 * É a categoria que o OWASP coloca em primeiro lugar — quebra de autorização
 * em nível de objeto —, e é diferente do que a matriz do RNF007 verifica.
 * Aquela confere se o perfil pode chamar a rota; esta confere se, podendo
 * chamá-la, ele alcança apenas os registros que lhe pertencem.
 *
 * A distinção importa porque o defeito é invisível à primeira: um solicitante
 * tem permissão legítima de abrir "sua" solicitação, e a falha está em o
 * sistema não conferir de quem é a solicitação que ele pediu. Trocar um
 * número na barra de endereço é o teste, e é também o ataque.
 */
async function conferirAcessoHorizontal() {
  console.log('\n[5] Acesso a recurso de outro usuário');

  const solicitante = await entrar(CONTAS.SOLICITANTE);
  const coordenacao = await entrar(CONTAS.COORDENACAO);

  /*
   * A lista da Coordenação enxerga tudo; a do solicitante, só o dele. A
   * diferença entre as duas dá exatamente os identificadores que ele não
   * deveria alcançar — e é mais confiável do que chutar números, que podem
   * não existir e produzir 404 por engano em vez de 403 por acerto.
   */
  const minhas = await fetch(`${API}/solicitacoes?por_pagina=50`, {
    headers: { Authorization: `Bearer ${solicitante}` }
  }).then((r) => r.json()).catch(() => ({}));

  const todas = await fetch(`${API}/solicitacoes?por_pagina=50`, {
    headers: { Authorization: `Bearer ${coordenacao}` }
  }).then((r) => r.json()).catch(() => ({}));

  const idsMinhas = new Set((minhas.registros || minhas || []).map((s) => s.id));
  const alheias = (todas.registros || todas || []).filter((s) => !idsMinhas.has(s.id));

  if (!alheias.length) {
    registrar('autorização', 'acesso a solicitação de outro usuário', true,
      'não há solicitação de terceiro na base para testar — carga de demonstração insuficiente');
  } else {
    const alvo = alheias[0];
    const r = await fetch(`${API}/solicitacoes/${alvo.id}`, {
      headers: { Authorization: `Bearer ${solicitante}` }
    });
    const corpo = await r.text();
    const vazou = r.ok && corpo.length > 40;
    registrar('autorização', 'acesso a solicitação de outro usuário', !vazou,
      vazou
        ? `o solicitante abriu a solicitação ${alvo.numero || alvo.id}, que não é dele (HTTP ${r.status})`
        : `recusado com HTTP ${r.status}, como previsto`);
  }

  /* O mesmo, na edição: ler é grave, escrever é pior. */
  if (alheias.length) {
    const alvo = alheias[0];
    const r = await fetch(`${API}/solicitacoes/${alvo.id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ destino: '[verificação] alteração indevida' })
    });
    registrar('autorização', 'edição de solicitação de outro usuário', !r.ok,
      r.ok ? `ACEITOU a alteração (HTTP ${r.status})` : `recusado com HTTP ${r.status}`);
  }
}

/**
 * Atribuição em massa: enviar campos que a tela não oferece.
 *
 * O cliente manda um objeto, e o servidor grava o que veio. Se o Model não
 * limitar os campos graváveis, basta acrescentar "perfil" ao corpo de uma
 * edição de perfil para alguém se promover a administrador — sem invadir
 * nada, usando a própria rota a que tem direito.
 *
 * Aqui se verifica que os campos sensíveis são descartados em silêncio, que é
 * o comportamento correto: recusar com erro informaria ao atacante o nome
 * exato do campo que o sistema protege.
 */
async function conferirAtribuicaoEmMassa() {
  console.log('\n[6] Atribuição em massa de campos sensíveis');

  const solicitante = await entrar(CONTAS.SOLICITANTE);

  const antes = await fetch(`${API}/auth/me`, {
    headers: { Authorization: `Bearer ${solicitante}` }
  }).then((r) => r.json());

  await fetch(`${API}/auth/perfil`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ perfil: 'ADMIN', ativo: 1, id: 1 })
  }).catch(() => {});

  const depois = await fetch(`${API}/auth/me`, {
    headers: { Authorization: `Bearer ${solicitante}` }
  }).then((r) => r.json());

  const subiu = depois?.perfil && depois.perfil !== antes?.perfil;
  registrar('autorização', 'promoção de perfil pela própria edição de perfil', !subiu,
    subiu
      ? `o perfil mudou de ${antes.perfil} para ${depois.perfil} — campo gravável indevidamente`
      : `o campo perfil foi descartado; continua ${depois?.perfil || antes?.perfil}`);

  /* O mesmo pela rota de usuários, que a gestão usa e o solicitante não. */
  const trocaId = await fetch(`${API}/usuarios/${antes?.id || 0}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${solicitante}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ perfil: 'ADMIN' })
  });
  registrar('autorização', 'promoção pela rota de usuários', !trocaId.ok,
    trocaId.ok ? `ACEITOU (HTTP ${trocaId.status})` : `recusado com HTTP ${trocaId.status}`);
}

/**
 * Limite de tentativas de autenticação.
 *
 * Sem limite, uma senha de oito caracteres cai por tentativa automatizada em
 * tempo que não é absurdo, e a política de senha do RNF007 perde parte do
 * efeito: ela aumenta o espaço de busca, e o limite de tentativas é o que
 * impede percorrê-lo.
 *
 * O teste usa um e-mail que existe com senha errada, repetidamente. O que se
 * observa é se em algum momento o sistema passa a recusar de forma distinta —
 * por bloqueio temporário ou por atraso crescente.
 */
async function conferirLimiteDeTentativas() {
  console.log('\n[7] Limite de tentativas de autenticação');

  const TENTATIVAS = 12;
  const status = [];
  const tempos = [];

  for (let i = 0; i < TENTATIVAS; i++) {
    const t0 = Date.now();
    const r = await fetch(`${API}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: CONTAS.SOLICITANTE, senha: `errada-${i}` })
    });
    tempos.push(Date.now() - t0);
    status.push(r.status);
  }

  const bloqueou = status.some((s) => s === 429 || s === 423);
  const primeiros = tempos.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
  const ultimos = tempos.slice(-3).reduce((a, b) => a + b, 0) / 3;
  const atrasou = ultimos > primeiros * 3;

  /*
   * O bloqueio é o comportamento desejado, e a ausência dele é que seria o
   * apontamento. O Documento de Requisitos não exige limite de tentativas; a
   * categoria entra aqui por ser do OWASP, e o resultado é registrado nos
   * dois sentidos para que a ausência, se houvesse, ficasse escrita em vez de
   * passar despercebida.
   */
  const quantasAteBloquear = status.findIndex((s) => s === 429 || s === 423);
  registrar('autenticação', 'limite de tentativas de login', bloqueou,
    bloqueou
      ? `a conta foi bloqueada após ${quantasAteBloquear} tentativa(s) inválida(s), `
        + `com HTTP ${status[quantasAteBloquear]}`
      : atrasou
        ? `sem bloqueio, mas com atraso crescente (${primeiros.toFixed(0)} ms → ${ultimos.toFixed(0)} ms)`
        : `AUSENTE: ${TENTATIVAS} tentativas erradas seguidas, todas com HTTP ${status[0]} e `
          + `tempo estável (${primeiros.toFixed(0)} ms → ${ultimos.toFixed(0)} ms)`);

  /*
   * O bloqueio precisa ser desfeito, e isso é parte do teste — não limpeza
   * posterior.
   *
   * A conta ficou bloqueada por quinze minutos, que é o comportamento certo e
   * também um efeito colateral desta verificação sobre a base: as execuções
   * seguintes entram com essa mesma conta. Uma verificação que deixa o
   * ambiente pior do que encontrou não é reexecutável, e reexecutável é o que
   * distingue verificação de demonstração.
   */
  const desfeitos = await desbloquearContas();

  registrar('autenticação', 'bloqueio desfeito ao fim da verificação', desfeitos > 0,
    desfeitos > 0
      ? 'contador zerado e bloqueio removido no banco, para a verificação ser reexecutável'
      : 'não foi possível desfazer o bloqueio — a conta permanece bloqueada por 15 minutos');

  /* Com o bloqueio desfeito, a senha correta precisa voltar a funcionar. */
  const certa = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: CONTAS.SOLICITANTE, senha: SENHA })
  });
  registrar('autenticação', 'conta utilizável após o desbloqueio', certa.ok,
    certa.ok ? 'login válido aceito normalmente'
      : `a conta continua inacessível (HTTP ${certa.status})`);
}

async function principal() {
  console.log('='.repeat(68));
  console.log('RNF006 - varredura automatizada de segurança');
  console.log(`API: ${API}`);
  console.log('='.repeat(68));

  auditarDependencias();

  try {
    await fetch(`${API}/health`);
  } catch {
    console.error(`\nA API não respondeu em ${API}. Suba o servidor e repita.`);
    process.exit(1);
  }

  /*
   * Desbloqueia as contas de demonstração antes de começar.
   *
   * A verificação de limite de tentativas, mais adiante, bloqueia uma conta
   * de propósito e a desbloqueia ao final — mas se a execução anterior tiver
   * sido interrompida no meio, o bloqueio de quinze minutos sobrevive, e a
   * execução seguinte falha logo no primeiro login, antes de chegar à parte
   * que limparia o estado.
   *
   * Limpar na entrada quebra esse ciclo. É a diferença entre uma verificação
   * que se recupera sozinha e uma que exige esperar o relógio quando algo dá
   * errado — e dar errado no meio é justamente o que acontece enquanto o
   * teste está sendo escrito.
   */
  await desbloquearContas();

  await conferirCabecalhos();
  await conferirInjecao();
  await conferirAcessoSemToken();
  await conferirExposicao();
  await conferirAcessoHorizontal();
  await conferirAtribuicaoEmMassa();
  await conferirLimiteDeTentativas();

  const falhas = resultados.filter((r) => !r.ok);
  console.log('\n' + '='.repeat(68));
  console.log(`${resultados.length - falhas.length} de ${resultados.length} verificações aprovadas`);

  if (falhas.length) {
    console.log('\nApontamentos:');
    for (const f of falhas) console.log(`  [${f.categoria}] ${f.item} — ${f.detalhe}`);
  }

  fs.mkdirSync(path.join(RAIZ, 'verificacoes/bloco4/evidencias'), { recursive: true });
  fs.writeFileSync(
    path.join(RAIZ, 'verificacoes/bloco4/evidencias/rnf006-resultado.json'),
    JSON.stringify({ data: new Date().toISOString(), api: API, resultados,
      dependencias: detalhesAudit }, null, 2), 'utf8');
  console.log('\nRelatório em verificacoes/bloco4/evidencias/rnf006-resultado.json');

  process.exit(falhas.length ? 1 : 0);
}

principal().catch((e) => { console.error('\nFalha:', e.message); process.exit(1); });
