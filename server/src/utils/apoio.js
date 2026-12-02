/** Envolve um handler assincrono para encaminhar erros ao middleware. */
export const rota = (handler) => (req, res, proximo) =>
  Promise.resolve(handler(req, res, proximo)).catch(proximo);

/** Gera um token aleatório legível (sem caracteres ambiguos). */
export function gerarToken(tamanho = 24) {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let saida = '';
  for (let i = 0; i < tamanho; i++) saida += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  return saida;
}

/** Converte 'YYYY-MM-DDTHH:mm' do formulário para o formato aceito pelo MySQL. */
export function paraDataHora(valor) {
  if (!valor) return null;
  return String(valor).replace('T', ' ').slice(0, 19);
}

/** Período padrão usado pelos relatórios. */
export function periodo(req) {
  return [req.query.de || '1900-01-01', req.query.ate || '2999-12-31'];
}
