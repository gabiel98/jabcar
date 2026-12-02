/**
 * Apoio comum aos testes do bloco 3.
 *
 * Reúne o que os três requisitos precisam em conjunto: entrar no sistema,
 * saber quais telas são críticas e qual perfil alcança cada uma. Fica
 * separado para que a lista de telas tenha um só lugar — quando uma tela
 * nova entrar no sistema, ela passa a ser verificada nos três requisitos de
 * uma vez.
 */

export const SENHA = 'jabcar123';

/*
 * As contas vêm do módulo compartilhado e são reexportadas daqui.
 *
 * O import traz o valor para uso dentro deste arquivo; o export o repassa a
 * quem já importava CONTAS deste apoio, de modo que nada precisou mudar nos
 * testes. Reexportar sem importar parece equivalente e não é: a reexportação
 * sozinha não cria o nome no escopo local, e as funções daqui deixariam de
 * enxergá-lo.
 */
import { CONTAS } from '../contas.js';
export { CONTAS };

/*
 * Telas críticas, com o perfil de menor privilégio que as alcança.
 *
 * "Crítica" aqui não é toda tela: é a que aparece no caminho de uma tarefa
 * que o sistema existe para resolver. A tela de login entra porque é a porta
 * de entrada obrigatória.
 *
 * A tela de confirmação de presença também é crítica, pela mesma razão, e não
 * está nesta lista: o endereço dela depende de um token de viagem e precisa
 * ser montado em tempo de execução. Ela é obtida pela função urlConfirmacao,
 * logo abaixo, e os testes a verificam à parte.
 */
export const TELAS = [
  { nome: 'Login',           url: '/login',          perfil: null },
  { nome: 'Painel',          url: '/',               perfil: 'SOLICITANTE' },
  { nome: 'Solicitações',    url: '/solicitacoes',   perfil: 'SOLICITANTE' },
  { nome: 'Viagens',         url: '/viagens',        perfil: 'MOTORISTA' },
  { nome: 'Frota',           url: '/frota',          perfil: 'COORDENACAO' },
  { nome: 'Manutenção',      url: '/manutencao',     perfil: 'COORDENACAO' },
  { nome: 'Abastecimento',   url: '/abastecimento',  perfil: 'COORDENACAO' },
  { nome: 'Licenciamento',   url: '/licenciamento',  perfil: 'COORDENACAO' },
  { nome: 'Usuários',        url: '/usuarios',       perfil: 'COORDENACAO' },
  { nome: 'Relatórios',      url: '/relatorios',     perfil: 'COORDENACAO' },
  { nome: 'Administração',   url: '/administracao',  perfil: 'ADMIN' },
  { nome: 'Perfil',          url: '/perfil',         perfil: 'SOLICITANTE' }
];

/**
 * Endereço da tela pública de confirmação de presença (RF053).
 *
 * Ela não entra na lista acima porque o endereço não é fixo: depende do token
 * de uma viagem existente, e o token é gerado a cada carga da base. Por isso
 * precisa ser descoberto em tempo de execução.
 *
 * A tela é nomeada textualmente pelo critério do RNF002 no Documento de
 * Requisitos — "checklist de responsividade aprovado (calendário, formulário
 * de solicitação, confirmação QR/link)" — e é a única do sistema usada por
 * quem não tem conta. Deixá-la de fora seria não verificar justamente a tela
 * de quem não tem como pedir ajuda a um administrador.
 *
 * A consulta é feita pela API, e não pela interface, porque aqui o token é
 * insumo do teste e não o seu objeto: percorrer a tela de viagens para copiar
 * um token acrescentaria passos que podem falhar por motivos alheios ao que
 * se quer medir.
 */
export async function urlConfirmacao(page) {
  const api = process.env.JABCAR_API || 'http://localhost:3333/api';

  const login = await page.request.post(`${api}/auth/login`, {
    data: { email: CONTAS.COORDENACAO, senha: SENHA }
  });
  if (!login.ok()) throw new Error(`login da Coordenação falhou: HTTP ${login.status()}`);
  const { token } = await login.json();

  const r = await page.request.get(`${api}/viagens?por_pagina=20`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!r.ok()) throw new Error(`listagem de viagens falhou: HTTP ${r.status()}`);

  const corpo = await r.json();
  const viagens = Array.isArray(corpo) ? corpo : (corpo.registros || []);
  const comToken = viagens.find((v) => v.token);

  if (!comToken) {
    throw new Error(
      'Nenhuma viagem com token na base. Rode "npm run seed" antes do bloco 3.');
  }
  return `/confirmar/${comToken.token}`;
}

/**
 * Entra no sistema pela própria tela de login, preenchendo os campos como
 * uma pessoa faria.
 *
 * Seria mais rápido escrever o token direto no localStorage, e é o que a
 * documentação do Playwright sugere para ganhar tempo. Aqui não serve: o
 * RNF003 mede ações de pessoa, e um login que salta a tela mediria um fluxo
 * que ninguém percorre. O custo são dois segundos por teste.
 */
export async function entrar(page, perfil) {
  const email = CONTAS[perfil];
  if (!email) throw new Error(`Perfil sem conta de demonstração: ${perfil}`);

  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();

  /*
   * A espera é pelo desaparecimento da tela de login, e não por um texto do
   * painel: o painel é personalizado por perfil (RF005) e cada um mostra
   * cartões diferentes. Esperar por conteúdo específico amarraria o apoio a
   * um perfil só.
   */
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
}

/** Abre uma tela já autenticado, quando ela exige sessão. */
export async function abrir(page, tela) {
  if (tela.perfil) await entrar(page, tela.perfil);
  await page.goto(tela.url);
  await page.waitForLoadState('networkidle');
  /* O carregamento assíncrono dos dados tem indicador próprio; espera ele sair. */
  await page.locator('text=Carregando').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
}
