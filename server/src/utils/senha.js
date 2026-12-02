import { SENHA_PADRAO } from './constantes.js';

/**
 * RNF007 - política de senha, num lugar só.
 *
 * A métrica do requisito pede "política de senha forte aplicada no cadastro e
 * na redefinição". Antes, a validação era `senha.length < 6` repetida em três
 * controllers e uma tela, o que tem dois problemas: seis caracteres sem
 * exigência de composição não é senha forte, e uma regra repetida em quatro
 * lugares diverge — basta alguém endurecer um ponto e esquecer os outros para
 * que exista um caminho mais frouxo, que é por onde a senha fraca entra.
 *
 * A regra vive aqui e é chamada por todos. Endurecê-la passa a ser uma edição
 * só, e a verificação do RNF007 confere os quatro caminhos contra esta mesma
 * função.
 */

/*
 * Oito caracteres, e não doze ou dezesseis.
 *
 * O comprimento é o fator que mais contribui para a resistência da senha, e
 * mais seria melhor em tese. Na prática, exigir muito de quem não escolheu
 * usar o sistema — motorista, solicitante — produz senha anotada em papel
 * colado no monitor, que é pior do que uma senha curta. Oito com exigência de
 * composição é o piso recomendado para uso administrativo interno, e é
 * verificável sem precisar de serviço externo.
 */
export const COMPRIMENTO_MINIMO = 8;

/*
 * Três das quatro classes, e não as quatro.
 *
 * Exigir as quatro empurra para o padrão previsível — inicial maiúscula,
 * número no fim, símbolo que é sempre o mesmo. Três de quatro admite
 * combinações mais variadas e continua eliminando a senha de uma classe só,
 * que é o caso que realmente importa.
 */
const CLASSES = [
  { nome: 'letra minúscula', teste: /[a-z]/ },
  { nome: 'letra maiúscula', teste: /[A-Z]/ },
  { nome: 'número',          teste: /[0-9]/ },
  { nome: 'símbolo',         teste: /[^A-Za-z0-9]/ }
];
const CLASSES_EXIGIDAS = 3;

/*
 * Sequências e repetições que anulam o comprimento.
 *
 * "Aaaaaaa1" tem oito caracteres e três classes, e não resiste a nada. O
 * mesmo vale para trechos de teclado e para sequências numéricas: elas estão
 * no começo de qualquer lista de tentativa, de modo que a senha cai na
 * primeira rodada por mais que atenda às regras de forma.
 */
const SEQUENCIAS = [
  'abcdefghijklmnopqrstuvwxyz', '0123456789',
  'qwertyuiop', 'asdfghjkl', 'zxcvbnm'
];

/*
 * Palavras que, no contexto deste sistema, são as primeiras que alguém tenta.
 *
 * A lista é curta de propósito: não substitui verificação contra base de
 * senhas vazadas, que exigiria serviço externo e está declarada como
 * limitação. Cobre o caso concreto de quem cadastra pensando no próprio
 * sistema e escreve "jabcar" ou "ufrr" com um número no fim.
 */
const PROIBIDAS = ['jabcar', 'ufrr', 'senha', 'password', 'transporte', 'frota', 'admin'];

const temSequencia = (s) => {
  const minuscula = s.toLowerCase();
  for (const seq of SEQUENCIAS) {
    for (let i = 0; i <= seq.length - 4; i++) {
      const trecho = seq.slice(i, i + 4);
      const invertido = [...trecho].reverse().join('');
      if (minuscula.includes(trecho) || minuscula.includes(invertido)) return trecho;
    }
  }
  return null;
};

/**
 * Avalia a senha e devolve a lista de problemas encontrados.
 *
 * Devolve todos de uma vez, e não o primeiro: quem está escolhendo senha
 * prefere saber tudo o que falta numa tentativa a descobrir um problema por
 * vez. É a mesma razão pela qual a tela mostra os requisitos antes de o
 * usuário digitar.
 *
 * @returns {string[]} vazio quando a senha é aceitável.
 */
export function problemasDaSenha(senha, { nome, email } = {}) {
  const s = String(senha || '');
  const problemas = [];

  if (s.length < COMPRIMENTO_MINIMO) {
    problemas.push(`ter ao menos ${COMPRIMENTO_MINIMO} caracteres`);
  }

  const atendidas = CLASSES.filter((c) => c.teste.test(s));
  if (atendidas.length < CLASSES_EXIGIDAS) {
    const faltam = CLASSES.filter((c) => !c.teste.test(s)).map((c) => c.nome);
    problemas.push(
      `combinar ao menos ${CLASSES_EXIGIDAS} tipos de caractere entre maiúscula, minúscula, `
      + `número e símbolo (faltou: ${faltam.join(', ')})`);
  }

  if (/^(.)\1+$/.test(s) || /(.)\1{3,}/.test(s)) {
    problemas.push('não repetir o mesmo caractere quatro vezes seguidas');
  }

  const seq = temSequencia(s);
  if (seq) problemas.push(`não conter sequências óbvias como "${seq}"`);

  const minuscula = s.toLowerCase();
  const proibida = PROIBIDAS.find((p) => minuscula.includes(p));
  if (proibida) problemas.push(`não conter a palavra "${proibida}"`);

  /*
   * A senha não pode ser o próprio nome ou o e-mail.
   *
   * É o caso mais comum de senha adivinhável num sistema institucional, em
   * que ambos são públicos dentro da organização.
   */
  const primeiroNome = String(nome || '').trim().split(/\s+/)[0];
  if (primeiroNome && primeiroNome.length > 2 && minuscula.includes(primeiroNome.toLowerCase())) {
    problemas.push('não conter o seu nome');
  }
  const usuarioEmail = String(email || '').split('@')[0];
  if (usuarioEmail && usuarioEmail.length > 2 && minuscula.includes(usuarioEmail.toLowerCase())) {
    problemas.push('não conter o seu e-mail');
  }

  /*
   * A senha institucional padrão não serve como senha definitiva.
   *
   * Ela é pública — está no código e na documentação — e existe para o
   * primeiro acesso. Aceitar que alguém a mantenha ao trocar de senha
   * esvaziaria a troca obrigatória que o RF002 estabelece.
   */
  if (s === SENHA_PADRAO) {
    problemas.push('ser diferente da senha institucional padrão');
  }

  return problemas;
}

/** Mensagem única, pronta para a tela, ou null quando a senha é aceitável. */
export function validarSenha(senha, dados) {
  const problemas = problemasDaSenha(senha, dados);
  if (!problemas.length) return null;
  return `A senha precisa ${problemas.join('; ')}.`;
}

/** Os requisitos em texto, para a tela exibir antes de a pessoa digitar. */
export const REGRAS_SENHA = [
  `Ao menos ${COMPRIMENTO_MINIMO} caracteres`,
  `Ao menos ${CLASSES_EXIGIDAS} tipos entre maiúscula, minúscula, número e símbolo`,
  'Sem sequências óbvias nem repetição do mesmo caractere',
  'Sem o seu nome, o seu e-mail ou o nome do sistema'
];
