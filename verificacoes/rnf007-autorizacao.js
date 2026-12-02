import path from 'node:path';
import { CONTAS as CONTAS_COMPARTILHADAS } from './contas.js';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { SENHA_PADRAO } from '../server/src/utils/constantes.js';

/**
 * RNF007 — Autenticação e autorização.
 *
 * O critério exige que 100% das rotas sensíveis estejam protegidas por
 * controle de acesso por papéis, verificado por execução automatizada,
 * cobrindo tanto o acesso permitido quanto o negado para cada perfil.
 *
 * Testar só o acesso permitido não prova nada: uma rota sem nenhuma proteção
 * passa em todos esses testes. O que prova é a outra metade — o perfil que
 * não deveria entrar recebendo 403.
 *
 * As rotas de escrita são chamadas com corpo vazio de propósito. Quem tem
 * permissão passa pela autorização e é barrado pela validação, devolvendo
 * 400; quem não tem é barrado antes, com 403. A distinção entre os dois
 * códigos é exatamente o que se quer medir, e nenhum registro é criado.
 *
 * Exige a API no ar. Uso: node verificacoes/rnf007-autorizacao.js
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(RAIZ, 'server', '.env') });

const API = `http://localhost:${process.env.PORT || 3333}/api`;
const SENHA = 'jabcar123';

const CONTAS = CONTAS_COMPARTILHADAS;

const TOTAIS = ['DESENVOLVEDOR', 'ADMIN'];
const GESTAO = ['DESENVOLVEDOR', 'ADMIN', 'COORDENACAO'];

/*
 * A matriz é escrita à mão, e não derivada das rotas.
 *
 * Gerá-la a partir do próprio código tornaria o teste circular: ele
 * confirmaria que o sistema faz o que o sistema faz. Escrita a partir do
 * documento de requisitos, ela confronta o código com o que foi
 * especificado, que é o ponto da verificação.
 */
const MATRIZ = [
  // --- exclusivas da Administração ---
  { metodo: 'GET', caminho: '/permissoes', quem: TOTAIS, descricao: 'permissões por perfil' },
  { metodo: 'PUT', caminho: '/permissoes', quem: TOTAIS, descricao: 'alterar permissões' },
  { metodo: 'GET', caminho: '/auditoria', quem: TOTAIS, descricao: 'trilha de auditoria' },
  { metodo: 'GET', caminho: '/auditoria/opcoes', quem: TOTAIS, descricao: 'filtros da auditoria' },
  { metodo: 'PUT', caminho: '/regras', quem: TOTAIS, descricao: 'alterar regra de negócio' },
  { metodo: 'DELETE', caminho: '/regras/99999', quem: TOTAIS, descricao: 'excluir regra' },
  { metodo: 'POST', caminho: '/sistema/rotinas', quem: TOTAIS, descricao: 'executar rotinas do sistema' },
  { metodo: 'GET', caminho: '/canais', quem: TOTAIS, descricao: 'estado dos canais de notificação' },
  { metodo: 'GET', caminho: '/canais/historico', quem: TOTAIS, descricao: 'log de envio' },
  { metodo: 'GET', caminho: '/canais/templates', quem: TOTAIS, descricao: 'modelos de mensagem' },
  { metodo: 'PUT', caminho: '/canais/templates/alerta_gestao', quem: TOTAIS, descricao: 'editar modelo' },
  { metodo: 'GET', caminho: '/notificacoes/externas', quem: TOTAIS, descricao: 'log de envio externo' },
  { metodo: 'GET', caminho: '/relatorios/supervisao', quem: TOTAIS, descricao: 'painel de supervisão' },
  { metodo: 'GET', caminho: '/viagens/deslocamentos/pendentes', quem: TOTAIS, descricao: 'deslocamentos a aprovar' },
  { metodo: 'POST', caminho: '/viagens/1/deslocamento', quem: TOTAIS, descricao: 'decidir deslocamento' },
  { metodo: 'POST', caminho: '/reverter/solicitacao/1', quem: TOTAIS, descricao: 'reverter decisão' },

  // --- gestão (Coordenação incluída) ---
  { metodo: 'GET', caminho: '/usuarios', quem: GESTAO, descricao: 'listar usuários' },
  { metodo: 'POST', caminho: '/usuarios', quem: GESTAO, descricao: 'cadastrar usuário' },
  { metodo: 'PUT', caminho: '/usuarios/99999', quem: GESTAO, descricao: 'editar usuário' },
  { metodo: 'GET', caminho: '/convites', quem: GESTAO, descricao: 'listar convites' },
  { metodo: 'POST', caminho: '/convites', quem: GESTAO, descricao: 'gerar convite' },
  { metodo: 'POST', caminho: '/viagens', quem: GESTAO, descricao: 'criar viagem' },
  { metodo: 'PUT', caminho: '/viagens/99999', quem: GESTAO, descricao: 'editar viagem' },
  { metodo: 'POST', caminho: '/viagens/99999/cancelar', quem: GESTAO, descricao: 'cancelar viagem' },
  { metodo: 'POST', caminho: '/solicitacoes/99999/decidir', quem: GESTAO, descricao: 'aprovar ou recusar solicitação' },
  { metodo: 'GET', caminho: '/ocorrencias', quem: GESTAO, descricao: 'ocorrências da frota' },
  { metodo: 'GET', caminho: '/relatorios/frota', quem: GESTAO, descricao: 'relatório da frota' },
  { metodo: 'GET', caminho: '/relatorios/consumo', quem: GESTAO, descricao: 'relatório de consumo' },
  { metodo: 'POST', caminho: '/veiculos', quem: GESTAO, descricao: 'cadastrar veículo' },
  { metodo: 'POST', caminho: '/manutencoes', quem: GESTAO, descricao: 'registrar manutenção' },
  { metodo: 'POST', caminho: '/abastecimentos', quem: GESTAO, descricao: 'registrar abastecimento' },
  { metodo: 'POST', caminho: '/taxas', quem: GESTAO, descricao: 'cadastrar taxa' },
  { metodo: 'POST', caminho: '/multas', quem: GESTAO, descricao: 'cadastrar multa' },
  { metodo: 'POST', caminho: '/importar/manutencoes', quem: GESTAO, descricao: 'importar planilha' },

  // --- disponíveis a qualquer pessoa autenticada ---
  { metodo: 'GET', caminho: '/dashboard', quem: Object.keys(CONTAS), descricao: 'painel inicial' },
  { metodo: 'GET', caminho: '/solicitacoes', quem: Object.keys(CONTAS), descricao: 'solicitações visíveis ao perfil' },
  { metodo: 'GET', caminho: '/viagens', quem: Object.keys(CONTAS), descricao: 'agenda visível ao perfil' },
  { metodo: 'GET', caminho: '/notificacoes', quem: Object.keys(CONTAS), descricao: 'notificações próprias' },
  { metodo: 'GET', caminho: '/minhas-permissoes', quem: Object.keys(CONTAS), descricao: 'permissões do próprio perfil' }
];

/* Rotas que precisam exigir autenticação antes de qualquer coisa. */
const SEM_TOKEN = [
  { metodo: 'GET', caminho: '/usuarios' },
  { metodo: 'GET', caminho: '/auditoria' },
  { metodo: 'GET', caminho: '/dashboard' },
  { metodo: 'GET', caminho: '/veiculos' },
  { metodo: 'PUT', caminho: '/regras' }
];

async function chamar(metodo, caminho, token) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = `Bearer ${token}`;
  try {
    const resposta = await fetch(API + caminho, {
      method: metodo,
      headers: cabecalhos,
      body: ['POST', 'PUT'].includes(metodo) ? '{}' : undefined
    });
    return resposta.status;
  } catch (erro) {
    return `erro de rede: ${erro.message}`;
  }
}

async function entrar(email) {
  const resposta = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, senha: SENHA })
  });
  if (!resposta.ok) throw new Error(`login de ${email} falhou com status ${resposta.status}`);
  return (await resposta.json()).token;
}

console.log('\n  RNF007 — Autenticação e autorização');
console.log('  ' + '-'.repeat(68));

try {
  /* ---- 1. nenhuma rota sensível responde sem autenticação ---- */
  console.log('\n  1. Exigência de autenticação');
  const semToken = [];
  for (const { metodo, caminho } of SEM_TOKEN) {
    const status = await chamar(metodo, caminho, null);
    if (status !== 401) semToken.push(`${metodo} ${caminho} devolveu ${status}, esperado 401`);
  }
  if (semToken.length) {
    for (const s of semToken) console.log(`    [FALHA] ${s}`);
  } else {
    console.log(`    [ok]    ${SEM_TOKEN.length} rota(s) recusaram acesso sem token (401)`);
  }

  /* ---- 2. matriz de perfis ---- */
  const tokens = {};
  for (const [perfil, email] of Object.entries(CONTAS)) tokens[perfil] = await entrar(email);
  console.log(`\n  2. Matriz de autorização — ${MATRIZ.length} rotas × ${Object.keys(CONTAS).length} perfis`);

  const perfis = Object.keys(CONTAS);
  const divergencias = [];
  let permitidos = 0;
  let negados = 0;

  for (const rota of MATRIZ) {
    const linha = [];
    for (const perfil of perfis) {
      const status = await chamar(rota.metodo, rota.caminho, tokens[perfil]);
      const deveriaEntrar = rota.quem.includes(perfil);

      /*
       * 403 é a recusa por papel. Qualquer outro código significa que a
       * requisição passou pela autorização — inclusive 400 e 404, que vêm
       * da validação ou do registro inexistente e, para este teste,
       * contam como acesso concedido.
       */
      const entrou = status !== 403;
      const correto = entrou === deveriaEntrar;

      if (correto) { if (deveriaEntrar) permitidos += 1; else negados += 1; }
      else {
        divergencias.push(
          `${rota.metodo} ${rota.caminho} — ${perfil} ${entrou ? 'entrou e não deveria' : 'foi barrado e deveria entrar'} (status ${status})`);
      }
      linha.push(correto ? (deveriaEntrar ? '+' : '·') : 'X');
    }
    console.log(`    ${linha.join(' ')}  ${rota.metodo.padEnd(6)} ${rota.caminho.padEnd(38)} ${rota.descricao}`);
  }

  console.log(`\n    legenda: + acesso permitido conferido · acesso negado conferido X divergência`);
  console.log(`    ordem dos perfis: ${perfis.join(', ')}`);

  /* ------------------------------------------------------------------
   * RNF007 - política de senha, pela própria rota de troca.
   *
   * A métrica do requisito pede "política de senha forte aplicada no cadastro
   * e na redefinição", e essa metade não era verificada: a matriz acima
   * confere quem acessa o quê, e não o que o sistema aceita como senha.
   *
   * A conferência é feita contra a rota real, e não contra a função de
   * validação. Testar a função provaria que ela recusa, e não que ela é
   * chamada — e o defeito típico aqui é justamente existir a regra e um
   * caminho que não passa por ela.
   * ------------------------------------------------------------------ */
  console.log('\n  Política de senha (RNF007)');
  console.log('  ' + '-'.repeat(68));

  const FRACAS = [
    ['curta', 'Ab1@xy'],
    ['só minúsculas', 'abcdefghij'],
    ['só letras e números', 'senhasegura123'],
    ['sequência óbvia', 'Abcd1234@'],
    ['repetição', 'Aaaa1111@'],
    ['nome do sistema', 'JabCar@2026'],
    ['senha institucional padrão', SENHA_PADRAO]
  ];

  const tokenDev = await entrar(CONTAS.DESENVOLVEDOR || CONTAS.ADMIN);
  let recusadas = 0;
  const aceitasIndevidamente = [];

  for (const [motivo, senha] of FRACAS) {
    const r = await fetch(`${API}/auth/perfil/senha`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenDev}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha_atual: SENHA, senha_nova: senha })
    });
    /*
     * 400 é recusa pela política, que é o esperado. Qualquer 2xx significa
     * que a senha fraca foi aceita — e, nesse caso, a senha da conta de teste
     * acabou de mudar, o que o relato precisa dizer para não deixar a base em
     * estado desconhecido.
     */
    if (r.status === 400) {
      recusadas += 1;
      console.log(`    [ok]    recusou senha ${motivo}`);
    } else {
      aceitasIndevidamente.push(`${motivo} ("${senha}") foi aceita — HTTP ${r.status}`);
      console.log(`    [FALHA] ACEITOU senha ${motivo}`);
    }
  }

  /* A regra não pode ser tão rígida que recuse senha legítima. */
  const BOA = 'Carvalho#7Trilha';
  const okBoa = await fetch(`${API}/auth/perfil/senha`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenDev}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ senha_atual: SENHA, senha_nova: BOA })
  });

  if (okBoa.ok) {
    console.log('    [ok]    aceitou senha forte');

    /*
     * A restauração é feita pelo banco, e não pela rota.
     *
     * A senha de demonstração é "jabcar123", que contém o nome do sistema e
     * agora é recusada pela própria política — devolvê-la pela rota de troca
     * falharia, e com razão. O seed a grava direto como hash, pela mesma
     * razão: é credencial de carga de exemplo, não senha escolhida por
     * alguém, e precisa ser a mesma em todas as contas para a demonstração
     * fazer sentido.
     *
     * Deixar a conta com a senha forte quebraria as verificações seguintes,
     * que entram com a senha de demonstração.
     */
    const conexao = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'jabcar'
    });
    /*
     * O hash vem de outra conta de demonstração, e não de uma cifragem nova.
     *
     * Todas as contas de exemplo compartilham a mesma senha, de modo que o
     * hash de qualquer uma delas valida a senha de qualquer outra. Copiá-lo
     * evita trazer a biblioteca de cifragem para cá — ela vive nas
     * dependências do servidor, e não nas da raiz, de onde este script roda.
     */
    const [[modelo]] = await conexao.execute(
      'SELECT senha_hash FROM usuarios WHERE email = ? LIMIT 1', [CONTAS.COORDENACAO]);
    if (!modelo) throw new Error('conta de referência não encontrada para restaurar a senha');
    await conexao.execute('UPDATE usuarios SET senha_hash = ? WHERE email = ?',
      [modelo.senha_hash, CONTAS.DESENVOLVEDOR || CONTAS.ADMIN]);
    await conexao.end();
    console.log('            senha de demonstração restaurada no banco');
  } else {
    aceitasIndevidamente.push(`a senha forte "${BOA}" foi recusada — HTTP ${okBoa.status}`);
    console.log('    [FALHA] recusou senha forte');
  }

  console.log(`\n    ${recusadas} de ${FRACAS.length} senhas fracas recusadas.`);

  /* ---- resultado ---- */
  const total = MATRIZ.length * perfis.length;
  console.log('\n  ' + '-'.repeat(68));
  console.log(`  ${total} combinações verificadas: ${permitidos} acessos permitidos e ${negados} negados conferidos.`);
  console.log(`  ${recusadas} de ${FRACAS.length} senhas fracas recusadas pela política.`);

  divergencias.push(...aceitasIndevidamente);

  if (divergencias.length || semToken.length) {
    console.log(`\n  ${divergencias.length + semToken.length} divergência(s):`);
    for (const d of [...semToken, ...divergencias]) console.log(`    - ${d}`);
    console.log('');
    process.exitCode = 1;
  } else {
    console.log('  Nenhuma divergência: 100% das rotas sensíveis respeitam o controle por papéis.\n');
  }
} catch (erro) {
  console.error(`\n  Falha ao executar: ${erro.message}`);
  console.error('  A API precisa estar no ar para esta verificação.\n');
  process.exitCode = 1;
}
