import 'dotenv/config';

/** Configuração centralizada, lida do arquivo .env (ver .env.example). */
export const ambiente = {
  porta: Number(process.env.PORT) || 3333,
  jwtSegredo: process.env.JWT_SECRET || 'jabcar-dev-secret',
  tokenExpira: process.env.TOKEN_EXPIRA || '8h',
  /*
   * RF061 - chave de criptografia dos dados sensíveis.
   *
   * O valor padrão existe para o sistema subir em desenvolvimento sem
   * configuração extra, e é por isso mesmo que ele não protege nada: está
   * publicado no código. Trocá-lo em produção é obrigatório, e trocá-lo
   * depois de gravar dados torna ilegível o que já foi cifrado — a chave
   * precisa ser decidida antes de o sistema entrar em uso e guardada fora
   * do repositório.
   */
  chaveCripto: process.env.CRYPTO_KEY || 'jabcar-dev-cripto',
  /*
   * RF053 e RF060 - endereço pelo qual o passageiro alcança o sistema.
   *
   * Existe para montar o link de confirmação de presença dentro do e-mail.
   * Quem recebe esse aviso não tem conta e não vai digitar endereço nenhum:
   * ou o link funciona, ou a confirmação não acontece.
   *
   * O padrão aponta para o servidor de desenvolvimento. Em publicação, o
   * valor precisa ser o endereço que o usuário alcança de fora da máquina —
   * um link para localhost chega ao celular do passageiro e não abre, e a
   * falha é silenciosa: o e-mail é entregue, parece correto, e o link morre
   * na mão de quem não tem como saber por quê.
   */
  urlApp: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  /* RF061 - atende em HTTPS quando o par de arquivos é informado. */
  https: {
    cert: process.env.HTTPS_CERT || '',
    chave: process.env.HTTPS_KEY || ''
  },
  /*
   * RF060 - credenciais dos provedores de notificação.
   *
   * Ficam no arquivo de configuração, e não no banco, porque são segredos:
   * gravá-las em uma tabela as colocaria em todo backup e em qualquer dump
   * exportado. A tela de administração mostra se o canal está configurado e
   * permite disparar um envio de teste, sem exibir o token nem a senha.
   */
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    /* Nome do bot, só para a tela instruir quem vai vincular a conta. */
    usuario: process.env.TELEGRAM_BOT_USERNAME || ''
  },
  email: {
    host: process.env.SMTP_HOST || '',
    porta: Number(process.env.SMTP_PORT) || 587,
    usuario: process.env.SMTP_USER || '',
    /*
     * A senha é aceita sob os dois nomes, SMTP_PASS e SMTP_PASSWORD.
     *
     * Não é tolerância a erro de digitação: os dois são nomes corretos e de
     * uso corrente, e qualquer um deles é o que a pessoa escreve de memória.
     * Com só um aceito, o outro produz a pior falha possível de diagnosticar
     * — a senha está no arquivo, visível, e o sistema se comporta como se
     * não houvesse senha nenhuma, respondendo "autenticação recusada".
     */
    senha: process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '',
    remetente: process.env.SMTP_FROM || ''
  },
  banco: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD ?? '',
    database: process.env.DB_NAME || 'jabcar'
  }
};
