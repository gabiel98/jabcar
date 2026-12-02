import crypto from 'node:crypto';
import { ambiente } from '../config/ambiente.js';

/**
 * RF061 - criptografia dos dados sensíveis em repouso.
 *
 * CPF e CNH identificam uma pessoa e não precisam ficar legíveis para quem
 * tiver acesso ao arquivo do banco, a um backup esquecido em uma pasta ou a
 * um dump enviado por e-mail. O restante do cadastro — nome, telefone
 * institucional, destino da viagem — é operacional e continua em claro, para
 * o sistema poder filtrar, ordenar e agrupar sem decifrar tudo a cada
 * consulta.
 *
 * O algoritmo é AES-256-GCM, que além de cifrar autentica: alterar um byte
 * do texto cifrado faz a decifragem falhar em vez de devolver lixo silencioso.
 *
 * O valor gravado tem a forma  enc:v1:<iv>:<tag>:<dados>  — o prefixo permite
 * reconhecer o que já foi cifrado, o que torna a migração repetível e deixa o
 * sistema conviver com registros antigos ainda em claro.
 */

const PREFIXO = 'enc:v1:';
const ALGORITMO = 'aes-256-gcm';

/*
 * A chave é derivada por scrypt a partir do texto do .env.
 *
 * Assim a configuração aceita uma frase legível em vez de 32 bytes em
 * hexadecimal, sem abrir mão do tamanho que o AES-256 exige. O sal é fixo
 * de propósito: a mesma frase precisa gerar sempre a mesma chave, senão os
 * dados gravados ontem não abrem hoje.
 */
let chaveCache = null;
function chave() {
  if (chaveCache) return chaveCache;
  chaveCache = crypto.scryptSync(ambiente.chaveCripto, 'jabcar-dados-sensiveis', 32);
  return chaveCache;
}

/** Reconhece um valor já cifrado, para não cifrar duas vezes. */
export const estaCifrado = (valor) =>
  typeof valor === 'string' && valor.startsWith(PREFIXO);

export function cifrar(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  const texto = String(valor);
  if (estaCifrado(texto)) return texto;

  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv(ALGORITMO, chave(), iv);
  const dados = Buffer.concat([cifra.update(texto, 'utf8'), cifra.final()]);

  return PREFIXO
    + [iv, cifra.getAuthTag(), dados].map((b) => b.toString('base64')).join(':');
}

/**
 * Devolve o texto original.
 *
 * Um valor que não esteja no formato cifrado volta como veio: é o que
 * permite ler registros gravados antes da migração sem quebrar a tela. Se o
 * conteúdo estiver corrompido ou a chave tiver mudado, devolve null em vez
 * de derrubar a consulta inteira — uma CNH ilegível é um problema menor do
 * que a listagem de motoristas deixar de abrir.
 */
export function decifrar(valor) {
  if (!estaCifrado(valor)) return valor ?? null;

  try {
    const [iv, tag, dados] = valor.slice(PREFIXO.length).split(':')
      .map((p) => Buffer.from(p, 'base64'));
    const decifra = crypto.createDecipheriv(ALGORITMO, chave(), iv);
    decifra.setAuthTag(tag);
    return Buffer.concat([decifra.update(dados), decifra.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Impressão digital usada para procurar sem decifrar.
 *
 * O AES-GCM usa um vetor aleatório a cada gravação, então o mesmo CPF produz
 * textos cifrados diferentes e `WHERE cpf = ?` nunca encontraria nada. O
 * passageiro se identifica pelo CPF ao confirmar presença, e essa busca
 * precisa continuar funcionando — daí guardar, ao lado do valor cifrado, um
 * HMAC do documento normalizado. É determinístico, permite a comparação por
 * igualdade e não é reversível.
 *
 * Só serve para igualdade: não dá para ordenar nem buscar por trecho.
 */
export function hashBusca(valor) {
  const limpo = String(valor ?? '').replace(/\D/g, '');
  if (!limpo) return null;
  return crypto.createHmac('sha256', chave()).update(limpo).digest('hex');
}

/** Aplica decifrar a uma lista de campos de um registro. */
export function decifrarCampos(registro, campos) {
  if (!registro) return registro;
  const saida = { ...registro };
  for (const campo of campos) {
    if (campo in saida) saida[campo] = decifrar(saida[campo]);
  }
  return saida;
}

/** Mesma coisa para uma lista de registros. */
export const decifrarLista = (lista, campos) =>
  (lista || []).map((item) => decifrarCampos(item, campos));
