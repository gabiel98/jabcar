/**
 * Máscaras de digitação para documentos e identificadores.
 *
 * A validação que vale é a do servidor, em utils/documentos.js: a API pode
 * ser chamada direto, sem passar por tela nenhuma. O que estas funções
 * fazem é outra coisa — ajudar quem digita a acertar de primeira, mostrando
 * a pontuação conforme o campo é preenchido.
 *
 * Todas trabalham sobre o que já foi digitado e recortam o excesso, de modo
 * que colar um texto maior que o campo não produz lixo: o CPF para em onze
 * dígitos, a placa em sete caracteres.
 */

const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');

/** 000.000.000-00 */
export function mascararCPF(valor) {
  const d = digitos(valor).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** 00.000.000/0000-00 */
export function mascararCNPJ(valor) {
  const d = digitos(valor).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/**
 * (00) 00000-0000 para celular, (00) 0000-0000 para fixo.
 *
 * O formato só se decide no décimo primeiro dígito, então até lá o número
 * é exibido como fixo. Quem digita um celular vê o hífen andar uma casa ao
 * completar — é o comportamento que os formulários brasileiros têm, e
 * tentar adivinhar antes erraria com números fixos.
 */
export function mascararTelefone(valor) {
  const d = digitos(valor).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/**
 * Placa em maiúsculas, sem pontuação.
 *
 * Os dois padrões têm sete caracteres e diferem só na quinta posição —
 * letra no Mercosul, número no antigo. Como não dá para saber qual é antes
 * de terminar, a máscara apenas limpa e sobe a caixa, sem inserir hífen.
 */
export function mascararPlaca(valor) {
  return String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
}

/** CNH: onze dígitos, sem pontuação. */
export const mascararCNH = (valor) => digitos(valor).slice(0, 11);

/** Mapa usado pelo campo de formulário, pelo nome da máscara. */
export const MASCARAS = {
  cpf: mascararCPF,
  cnpj: mascararCNPJ,
  telefone: mascararTelefone,
  placa: mascararPlaca,
  cnh: mascararCNH
};

/** Dica de preenchimento exibida como texto de exemplo no campo. */
export const EXEMPLOS = {
  cpf: '000.000.000-00',
  cnpj: '00.000.000/0000-00',
  telefone: '(00) 00000-0000',
  placa: 'ABC1D23',
  cnh: '00000000000'
};
