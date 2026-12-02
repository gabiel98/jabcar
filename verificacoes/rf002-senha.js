import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { CONTAS, SENHA } from './contas.js';
import { SENHA_PADRAO } from '../server/src/utils/constantes.js';

/**
 * RF002 — redefinição de senha e troca obrigatória no primeiro acesso.
 *
 * Duas regras são verificadas aqui, e as duas haviam sido implementadas
 * apenas na interface antes desta rodada:
 *
 *   1. Redefinir a senha de outra pessoa é exclusivo do Administrador e do
 *      Desenvolvedor. A Coordenação administra o cadastro, mas não a
 *      credencial — e a verificação confere isso pela rota, não pela tela,
 *      porque esconder o botão não protege a API.
 *
 *   2. Enquanto a troca obrigatória estiver pendente, nenhuma rota do
 *      sistema responde. A interface já bloqueava as telas, mas o token
 *      entregue no login seguia valendo em tudo: quem chamasse a API por
 *      fora operava o sistema inteiro com a senha padrão institucional.
 *
 * O teste cria uma conta descartável, exercita as duas regras sobre ela e a
 * remove ao final, inclusive em caso de falha. Nada é deixado para trás.
 *
 * Exige a API no ar. Uso: npm run rf002
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(RAIZ, 'server', '.env') });

const API = `http://localhost:${process.env.PORT || 3333}/api`;
const EMAIL_TESTE = 'rf002.descartavel@jabcar.ufrr.br';
const SENHA_NOVA = 'Trocada@2026';

const falhas = [];
const ok = (t, d) => console.log(`  [ok]    ${t}${d ? ` — ${d}` : ''}`);
const falhou = (t, d) => { falhas.push(t); console.log(`  [FALHA] ${t}${d ? ` — ${d}` : ''}`); };

/** Confere o status devolvido e registra o resultado. */
function conferir(titulo, recebido, esperado, extra) {
  const lista = Array.isArray(esperado) ? esperado : [esperado];
  if (lista.includes(recebido)) ok(titulo, `HTTP ${recebido}${extra ? ` — ${extra}` : ''}`);
  else falhou(titulo, `esperava ${lista.join(' ou ')}, veio HTTP ${recebido}`);
}

async function chamar(metodo, caminho, { token, corpo } = {}) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = `Bearer ${token}`;
  const r = await fetch(API + caminho, {
    method: metodo,
    headers: cabecalhos,
    body: ['POST', 'PUT'].includes(metodo) ? JSON.stringify(corpo || {}) : undefined
  });
  let dados = null;
  try { dados = await r.json(); } catch { /* resposta sem corpo */ }
  return { status: r.status, dados };
}

async function entrar(email, senha) {
  const r = await chamar('POST', '/auth/login', { corpo: { email, senha } });
  if (r.status !== 200) {
    throw new Error(`login de ${email} falhou: HTTP ${r.status} — ${r.dados?.erro || ''}`);
  }
  return r.dados.token;
}

async function principal() {
  console.log('='.repeat(70));
  console.log('RF002 — redefinição de senha e troca obrigatória');
  console.log('='.repeat(70));
  console.log(`API: ${API}`);

  const conexao = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'jabcar'
  });

  /* Resto de execução anterior interrompida não pode atrapalhar esta. */
  await conexao.execute('DELETE FROM usuarios WHERE email = ?', [EMAIL_TESTE]);

  let idTeste = null;
  try {
    const admin = await entrar(CONTAS.ADMIN, SENHA);
    const coordenacao = await entrar(CONTAS.COORDENACAO, SENHA);

    /* ---------------- 1. Quem pode redefinir a senha de outra pessoa ------- */
    console.log('\n[1] Redefinição de senha restrita à Administração');

    const criado = await chamar('POST', '/usuarios', {
      token: admin,
      corpo: {
        nome: 'Conta descartável RF002',
        email: EMAIL_TESTE,
        perfil: 'SOLICITANTE',
        telefone: '(95) 99999-0000'
      }
    });
    if (criado.status !== 201) {
      throw new Error(`não foi possível criar a conta de teste: HTTP ${criado.status} `
        + `— ${criado.dados?.erro || ''}`);
    }
    idTeste = criado.dados.id;
    ok('conta de teste criada', `id ${idTeste}`);

    /*
     * O critério do requisito é a senha padrão institucional, e a conta
     * precisa nascer com ela mesmo quando quem cadastra não a escolheu.
     */
    if (criado.dados.senha_provisoria === SENHA_PADRAO) {
      ok('conta nasce com a senha padrão institucional');
    } else {
      falhou('senha provisória devolvida no cadastro',
        `esperava a padrão, veio ${criado.dados.senha_provisoria ?? '(nenhuma)'}`);
    }

    const [[linhaNova]] = await conexao.execute(
      'SELECT trocar_senha FROM usuarios WHERE id = ?', [idTeste]);
    if (Number(linhaNova?.trocar_senha) === 1) ok('conta nasce com a troca obrigatória marcada');
    else falhou('conta nova sem a marca de troca obrigatória');

    const porCoordenacao = await chamar('POST', `/usuarios/${idTeste}/resetar-senha`,
      { token: coordenacao });
    conferir('Coordenação é recusada ao redefinir senha', porCoordenacao.status, 403);

    const porAdmin = await chamar('POST', `/usuarios/${idTeste}/resetar-senha`, { token: admin });
    conferir('Administração redefine a senha', porAdmin.status, 200,
      porAdmin.dados?.senha_provisoria);

    /*
     * A regra não pode ser contornada pelo cadastro: se a Coordenação
     * pudesse escolher a senha inicial, saberia a credencial de entrada da
     * conta recém-criada, que é exatamente o que a restrição acima evita.
     */
    const EMAIL_SENHA_ESCOLHIDA = 'rf002.escolhida@jabcar.ufrr.br';
    await conexao.execute('DELETE FROM usuarios WHERE email = ?', [EMAIL_SENHA_ESCOLHIDA]);
    const comSenha = await chamar('POST', '/usuarios', {
      token: coordenacao,
      corpo: {
        nome: 'Conta com senha escolhida',
        email: EMAIL_SENHA_ESCOLHIDA,
        perfil: 'SOLICITANTE',
        telefone: '(95) 99999-0001',
        senha: 'EscolhidaPelaCoord@1'
      }
    });
    if (comSenha.status === 201) {
      const entrou = await chamar('POST', '/auth/login', {
        corpo: { email: EMAIL_SENHA_ESCOLHIDA, senha: 'EscolhidaPelaCoord@1' }
      });
      if (entrou.status === 200) {
        falhou('Coordenação definiu a senha inicial da conta',
          'a senha escolhida por ela funcionou no login');
      } else {
        ok('senha escolhida pela Coordenação foi descartada', `login com ela devolveu HTTP ${entrou.status}`);
      }
      await conexao.execute('DELETE FROM usuarios WHERE email = ?', [EMAIL_SENHA_ESCOLHIDA]);
    } else {
      falhou('cadastro pela Coordenação recusado', `HTTP ${comSenha.status}`);
    }

    /* ---------------- 2. O sistema fica fechado até a troca --------------- */
    console.log('\n[2] Troca obrigatória bloqueia a API, e não só a tela');

    const tokenPendente = await entrar(EMAIL_TESTE, SENHA_PADRAO);
    ok('conta com senha padrão consegue entrar', 'o login precisa funcionar para a troca acontecer');

    const bloqueadas = [
      ['GET', '/dashboard', 'painel inicial'],
      ['GET', '/solicitacoes', 'solicitações'],
      ['GET', '/viagens', 'agenda de viagens'],
      ['GET', '/notificacoes', 'notificações'],
      ['POST', '/solicitacoes', 'criar solicitação'],
      ['PUT', '/auth/perfil', 'editar o próprio perfil']
    ];
    for (const [metodo, caminho, descricao] of bloqueadas) {
      const r = await chamar(metodo, caminho, { token: tokenPendente });
      if (r.status === 403 && r.dados?.trocar_senha) {
        ok(`${descricao} bloqueado`, 'HTTP 403 com a marca trocar_senha');
      } else if (r.status === 403) {
        falhou(`${descricao}: 403 sem a marca trocar_senha`,
          'a interface não distingue este caso de uma permissão negada comum');
      } else {
        falhou(`${descricao} respondeu com a troca pendente`, `HTTP ${r.status}`);
      }
    }

    /* O que a troca precisa para acontecer continua aberto. */
    const eu = await chamar('GET', '/auth/me', { token: tokenPendente });
    conferir('consultar a própria conta continua liberado', eu.status, 200);

    /* ---------------- 3. A troca em si, e a liberação depois dela --------- */
    console.log('\n[3] Depois de definir a senha pessoal');

    const repetida = await chamar('PUT', '/auth/perfil/senha', {
      token: tokenPendente,
      corpo: { senha_atual: SENHA_PADRAO, senha_nova: SENHA_PADRAO }
    });
    conferir('recusa repetir a senha padrão como senha nova', repetida.status, 400,
      repetida.dados?.erro);

    const fraca = await chamar('PUT', '/auth/perfil/senha', {
      token: tokenPendente,
      corpo: { senha_atual: SENHA_PADRAO, senha_nova: 'senha123' }
    });
    conferir('recusa senha fora da política do RNF007', fraca.status, 400, fraca.dados?.erro);

    const trocou = await chamar('PUT', '/auth/perfil/senha', {
      token: tokenPendente,
      corpo: { senha_atual: SENHA_PADRAO, senha_nova: SENHA_NOVA }
    });
    conferir('troca aceita com senha forte', trocou.status, 200);

    const [[depois]] = await conexao.execute(
      'SELECT trocar_senha FROM usuarios WHERE id = ?', [idTeste]);
    if (Number(depois?.trocar_senha) === 0) ok('marca de troca obrigatória foi desligada');
    else falhou('a marca continuou ligada depois da troca');

    /*
     * O mesmo token de antes volta a funcionar: a exigência é lida do banco
     * a cada requisição, e não gravada dentro do token. Se dependesse do
     * token, a pessoa precisaria sair e entrar de novo para usar o sistema.
     */
    const liberado = await chamar('GET', '/dashboard', { token: tokenPendente });
    conferir('o sistema abre com o mesmo token, sem novo login', liberado.status, 200);

    const comNova = await chamar('POST', '/auth/login', {
      corpo: { email: EMAIL_TESTE, senha: SENHA_NOVA }
    });
    conferir('login com a senha nova', comNova.status, 200);
    if (comNova.dados?.usuario?.trocar_senha === false) {
      ok('login informa que não há troca pendente');
    } else {
      falhou('login ainda informa troca pendente', String(comNova.dados?.usuario?.trocar_senha));
    }

    const comAntiga = await chamar('POST', '/auth/login', {
      corpo: { email: EMAIL_TESTE, senha: SENHA_PADRAO }
    });
    conferir('senha padrão deixa de funcionar', comAntiga.status, 401);

    /* ---------------- 4. A redefinição religa a exigência ------------------ */
    console.log('\n[4] Redefinição pela Administração volta a exigir a troca');

    const reset = await chamar('POST', `/usuarios/${idTeste}/resetar-senha`, { token: admin });
    conferir('Administração redefine a conta já em uso', reset.status, 200);

    const [[religado]] = await conexao.execute(
      'SELECT trocar_senha FROM usuarios WHERE id = ?', [idTeste]);
    if (Number(religado?.trocar_senha) === 1) ok('exigência de troca religada');
    else falhou('a redefinição não religou a exigência de troca');

    /*
     * A volta para a senha padrão é conferida pelo login, e não comparando o
     * hash no banco: o que interessa ao requisito é que a pessoa consiga
     * entrar com a senha que a Administração lhe informou. Comparar o hash
     * exigiria o bcrypt aqui — que é dependência do servidor, não deste
     * pacote — e ainda assim verificaria o armazenamento, não o efeito.
     */
    const voltouAoPadrao = await chamar('POST', '/auth/login', {
      corpo: { email: EMAIL_TESTE, senha: SENHA_PADRAO }
    });
    conferir('a conta voltou para a senha padrão institucional', voltouAoPadrao.status, 200);
    if (voltouAoPadrao.dados?.usuario?.trocar_senha === true) {
      ok('o login já avisa que há troca pendente');
    } else {
      falhou('o login não sinalizou a troca pendente',
        String(voltouAoPadrao.dados?.usuario?.trocar_senha));
    }

    const comTrocada = await chamar('POST', '/auth/login', {
      corpo: { email: EMAIL_TESTE, senha: SENHA_NOVA }
    });
    conferir('a senha que a pessoa havia definido deixa de valer', comTrocada.status, 401);

    /* A sessão que a pessoa tinha aberta para de funcionar na mesma hora. */
    const tokenAntigo = comNova.dados?.token;
    if (tokenAntigo) {
      const apos = await chamar('GET', '/dashboard', { token: tokenAntigo });
      if (apos.status === 403 && apos.dados?.trocar_senha) {
        ok('a sessão aberta é barrada assim que a senha é redefinida');
      } else {
        falhou('sessão aberta continuou funcionando após a redefinição', `HTTP ${apos.status}`);
      }
    }
  } finally {
    if (idTeste) await conexao.execute('DELETE FROM usuarios WHERE id = ?', [idTeste]);
    await conexao.execute('DELETE FROM usuarios WHERE email IN (?, ?)',
      [EMAIL_TESTE, 'rf002.escolhida@jabcar.ufrr.br']);
    await conexao.end();
    console.log('\n          contas de teste removidas');
  }

  console.log('\n' + '='.repeat(70));
  if (falhas.length) {
    console.log(`${falhas.length} falha(s):`);
    for (const f of falhas) console.log(`  - ${f}`);
  } else {
    console.log('RF002 conforme: a redefinição é exclusiva da Administração e a troca');
    console.log('obrigatória vale na API, não apenas na interface.');
  }
  console.log('='.repeat(70));
  process.exit(falhas.length ? 1 : 0);
}

principal().catch((erro) => {
  console.error('\nFalha inesperada:', erro.message);
  process.exit(1);
});
