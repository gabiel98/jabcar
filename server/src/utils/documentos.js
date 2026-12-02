/**
 * Validação e normalização dos documentos e identificadores do sistema.
 *
 * Vários requisitos pedem "campos obrigatórios validados". Conferir apenas
 * que o campo foi preenchido não cumpre isso: um CPF com onze uns tem onze
 * dígitos e não existe. A diferença não é cosmética — o CPF é o que
 * identifica o passageiro na confirmação por QR Code, e um documento
 * digitado errado só aparece no dia da viagem, quando a pessoa não consegue
 * confirmar presença.
 *
 * A validação de verdade mora aqui, no servidor. A máscara da tela é
 * conveniência: ajuda a digitar certo, mas não impede uma chamada direta à
 * API com qualquer conteúdo.
 *
 * Todas as funções aceitam o valor com ou sem pontuação e devolvem
 * { ok, valor, erro } — valor é a forma normalizada para gravar.
 */

const digitos = (valor) => String(valor ?? '').replace(/\D/g, '');

const recusar = (erro) => ({ ok: false, valor: null, erro });
const aceitar = (valor) => ({ ok: true, valor, erro: null });

/**
 * CPF, conferido pelos dois dígitos verificadores.
 *
 * O cálculo é o da Receita Federal: cada um dos nove primeiros dígitos é
 * multiplicado por um peso decrescente, e o resto da divisão por 11 define
 * o verificador. O mesmo cálculo roda de novo, com um dígito a mais, para
 * o segundo verificador.
 *
 * Sequências repetidas são descartadas antes: 111.111.111-11 passa na conta
 * dos verificadores, mas não é CPF de ninguém.
 */
export function validarCPF(bruto, { obrigatorio = true } = {}) {
  const cpf = digitos(bruto);

  if (!cpf) return obrigatorio ? recusar('Informe o CPF') : aceitar(null);
  if (cpf.length !== 11) return recusar('O CPF deve ter 11 dígitos');
  if (/^(\d)\1{10}$/.test(cpf)) return recusar('CPF inválido');

  for (const [ate, posicao] of [[9, 9], [10, 10]]) {
    let soma = 0;
    for (let i = 0; i < ate; i += 1) soma += Number(cpf[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    const esperado = resto === 10 ? 0 : resto;
    if (esperado !== Number(cpf[posicao])) return recusar('CPF inválido');
  }

  return aceitar(cpf);
}

/** CNPJ, com os dois verificadores calculados sobre pesos cíclicos. */
export function validarCNPJ(bruto, { obrigatorio = true } = {}) {
  const cnpj = digitos(bruto);

  if (!cnpj) return obrigatorio ? recusar('Informe o CNPJ') : aceitar(null);
  if (cnpj.length !== 14) return recusar('O CNPJ deve ter 14 dígitos');
  if (/^(\d)\1{13}$/.test(cnpj)) return recusar('CNPJ inválido');

  for (const tamanho of [12, 13]) {
    let soma = 0;
    let peso = tamanho - 7;
    for (let i = 0; i < tamanho; i += 1) {
      soma += Number(cnpj[i]) * peso;
      peso = peso - 1 < 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    const esperado = resto < 2 ? 0 : 11 - resto;
    if (esperado !== Number(cnpj[tamanho])) return recusar('CNPJ inválido');
  }

  return aceitar(cnpj);
}

/**
 * Placa, nos dois padrões que circulam no Brasil.
 *
 * O padrão Mercosul (ABC1D23) substituiu o antigo (ABC1234) a partir de
 * 2018, mas a troca só acontece quando o veículo é transferido ou emplacado
 * de novo. Uma frota pública tem veículos de várias idades, então os dois
 * precisam ser aceitos — recusar o antigo impediria cadastrar metade dela.
 */
export function validarPlaca(bruto, { obrigatorio = true } = {}) {
  const placa = String(bruto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (!placa) return obrigatorio ? recusar('Informe a placa') : aceitar(null);
  if (placa.length !== 7) return recusar('A placa deve ter 7 caracteres');

  const mercosul = /^[A-Z]{3}\d[A-Z]\d{2}$/.test(placa);
  const antiga = /^[A-Z]{3}\d{4}$/.test(placa);
  if (!mercosul && !antiga) {
    return recusar('Placa inválida. Use o padrão ABC1D23 ou ABC1234');
  }

  return aceitar(placa);
}

/**
 * Telefone fixo ou celular, com DDD.
 *
 * Onze dígitos para celular, dez para fixo. O celular tem o nono dígito
 * desde 2016 e ele é sempre 9, o que permite recusar um número de dez
 * dígitos digitado com um a mais por engano.
 */
export function validarTelefone(bruto, { obrigatorio = false } = {}) {
  const tel = digitos(bruto);

  if (!tel) return obrigatorio ? recusar('Informe o telefone') : aceitar(null);
  if (tel.length !== 10 && tel.length !== 11) {
    return recusar('O telefone deve ter 10 dígitos (fixo) ou 11 (celular), com DDD');
  }
  if (Number(tel.slice(0, 2)) < 11) return recusar('DDD inválido');
  if (tel.length === 11 && tel[2] !== '9') {
    return recusar('Celular com 11 dígitos deve começar com 9 após o DDD');
  }

  /* Guardado formatado: é como aparece nas listas e nos relatórios. */
  const formatado = tel.length === 11
    ? `(${tel.slice(0, 2)}) ${tel.slice(2, 7)}-${tel.slice(7)}`
    : `(${tel.slice(0, 2)}) ${tel.slice(2, 6)}-${tel.slice(6)}`;

  return aceitar(formatado);
}

/**
 * Número de registro da CNH.
 *
 * São onze dígitos com verificadores próprios, calculados de trás para
 * frente. O cálculo tem um detalhe: quando o primeiro verificador passa de
 * 9, ele vira zero e o segundo é calculado com um desconto de dois — regra
 * do próprio Denatran, não uma simplificação.
 */
export function validarCNH(bruto, { obrigatorio = true } = {}) {
  const cnh = digitos(bruto);

  if (!cnh) return obrigatorio ? recusar('Informe o número da CNH') : aceitar(null);
  if (cnh.length !== 11) return recusar('A CNH deve ter 11 dígitos');
  if (/^(\d)\1{10}$/.test(cnh)) return recusar('CNH inválida');

  let soma1 = 0;
  let soma2 = 0;
  for (let i = 0, peso1 = 9, peso2 = 1; i < 9; i += 1, peso1 -= 1, peso2 += 1) {
    soma1 += Number(cnh[i]) * peso1;
    soma2 += Number(cnh[i]) * peso2;
  }

  let primeiro = soma1 % 11;
  let desconto = 0;
  if (primeiro >= 10) { primeiro = 0; desconto = 2; }

  let segundo = (soma2 % 11) - desconto;
  if (segundo < 0) segundo += 11;
  if (segundo >= 10) segundo = 0;

  if (primeiro !== Number(cnh[9]) || segundo !== Number(cnh[10])) {
    return recusar('CNH inválida: o número não confere com os dígitos verificadores');
  }

  return aceitar(cnh);
}

/** Exibe o CPF pontuado, para telas e relatórios. */
export const formatarCPF = (bruto) => {
  const cpf = digitos(bruto);
  return cpf.length === 11
    ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
    : String(bruto ?? '');
};

/** Exibe o CNPJ pontuado. */
export const formatarCNPJ = (bruto) => {
  const cnpj = digitos(bruto);
  return cnpj.length === 14
    ? `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`
    : String(bruto ?? '');
};
