import { ErroApp } from '../utils/ErroApp.js';

/** Rota não encontrada. */
export function naoEncontrado(req, res) {
  res.status(404).json({ erro: `Rota não encontrada: ${req.method} ${req.originalUrl}` });
}

/**
 * Converte exceções em respostas JSON padronizadas.
 *
 * O quarto parâmetro não é usado, mas precisa existir: o Express reconhece
 * um middleware de erro pela quantidade de argumentos, e com três ele
 * passaria a ser tratado como middleware comum, deixando os erros sem
 * resposta. O sublinhado marca a omissão como deliberada.
 */
export function tratarErros(erro, req, res, _proximo) {
  if (erro instanceof ErroApp) {
    return res.status(erro.status).json({ erro: erro.message, ...(erro.dados || {}) });
  }

  // Erros conhecidos do MySQL traduzidos para linguagem do usuário
  const mapa = {
    ER_DUP_ENTRY: [409, 'Já existe um registro com esses dados'],
    ER_ROW_IS_REFERENCED_2: [409, 'Registro possui vínculos e não pode ser excluído. Inative-o.'],
    ER_NO_REFERENCED_ROW_2: [400, 'Referência informada não existe'],
    ECONNREFUSED: [503, 'Não foi possível conectar ao banco de dados MySQL'],
    ER_ACCESS_DENIED_ERROR: [503, 'Credenciais do banco de dados inválidas (verifique server/.env)'],
    ER_BAD_DB_ERROR: [503, 'Banco de dados não encontrado. Rode: npm run migrar --prefix server'],
    ER_NET_PACKET_TOO_LARGE: [413, 'O registro ficou grande demais para o banco. Reduza os anexos.']
  };
  const conhecido = mapa[erro.code];
  if (conhecido) return res.status(conhecido[0]).json({ erro: conhecido[1] });

  /* O driver do MySQL às vezes devolve só a mensagem, sem o código do erro. */
  if (/max_allowed_packet/i.test(erro.message || '')) {
    return res.status(413).json({
      erro: 'O registro ficou grande demais para o banco de dados. Reduza o tamanho dos anexos.'
    });
  }

  /*
   * Corpo maior que o limite do express.json. Sem este tratamento o envio de
   * anexos grandes cairia como erro interno, sem dizer o que aconteceu.
   */
  if (erro.type === 'entity.too.large' || erro.status === 413) {
    return res.status(413).json({
      erro: 'Os arquivos enviados são grandes demais. Reduza o tamanho ou envie menos anexos.'
    });
  }

  /* JSON malformado no corpo da requisição. */
  if (erro.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: 'O conteúdo enviado não é um JSON válido' });
  }

  console.error('[erro]', erro);
  res.status(500).json({ erro: 'Erro interno do servidor', detalhe: erro.message });
}
