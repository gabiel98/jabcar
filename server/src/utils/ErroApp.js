/**
 * Erro de negocio com código HTTP, tratado pelo middleware de erros.
 *
 * `dados` acompanha a resposta quando a interface precisa distinguir dois
 * erros de mesmo código. O caso que motivou o campo é o 403 da troca de senha
 * pendente (RF002): sem uma marca, ele chegaria à tela como qualquer outra
 * permissão negada, e a pessoa veria "acesso negado" quando só precisava
 * definir uma senha. O campo é opcional e a maioria dos erros não o usa.
 */
export class ErroApp extends Error {
  constructor(mensagem, status = 400, dados = null) {
    super(mensagem);
    this.name = 'ErroApp';
    this.status = status;
    this.dados = dados;
  }
}

export const erroValidacao = (m) => new ErroApp(m, 400);
export const erroNaoAutorizado = (m = 'Não autenticado') => new ErroApp(m, 401);
export const erroProibido = (m = 'Você não tem permissão para esta ação', dados = null) =>
  new ErroApp(m, 403, dados);
export const erroNaoEncontrado = (m = 'Registro não encontrado') => new ErroApp(m, 404);
export const erroConflito = (m) => new ErroApp(m, 409);
