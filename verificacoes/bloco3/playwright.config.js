import { defineConfig, devices } from '@playwright/test';

/**
 * Bloco 3 do plano de verificação dos requisitos não funcionais.
 *
 * Cobre o RNF002 (interface responsiva), o RNF003 (usabilidade, com limite de
 * três ações por fluxo) e o RNF010 (acessibilidade WCAG A). Os três têm em
 * comum o tipo de evidência: só se comprovam com a interface carregada num
 * navegador de verdade, porque dependem de layout calculado, de foco e de
 * árvore de acessibilidade — coisas que não existem na resposta da API.
 *
 * O servidor NÃO é iniciado por aqui de propósito. O ambiente de
 * desenvolvimento precisa do MySQL e do seed carregados, e um webServer que
 * sobe e derruba a aplicação a cada execução esconderia justamente a falha
 * que interessa: a tela que só quebra com dado real na tela.
 */
export default defineConfig({
  testDir: '.',
  /*
   * Em série, e com um worker só. Os testes compartilham o mesmo banco de
   * desenvolvimento: dois workers criando solicitação ao mesmo tempo
   * disputariam a numeração sequencial do protocolo e produziriam falha de
   * teste que não é falha do sistema.
   */
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },

  /*
   * O relatório em HTML tem pasta própria, separada da pasta onde os testes
   * escrevem as tabelas de medição.
   *
   * Na primeira execução as duas eram a mesma, e as tabelas desapareciam: o
   * reporter de HTML limpa a pasta de saída ao gerar o relatório, depois que
   * os afterAll já escreveram. O console mostrava "medições gravadas" e o
   * arquivo não existia — falha silenciosa, do tipo que só aparece quando
   * alguém vai procurar a evidência.
   */
  reporter: [
    ['list'],
    ['html', { outputFolder: 'relatorio', open: 'never' }],
    ['json', { outputFile: 'evidencias/resultado.json' }]
  ],

  use: {
    baseURL: process.env.JABCAR_URL || 'http://localhost:5173',
    /* Evidência para a monografia: captura e vídeo apenas do que falhou. */
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
    locale: 'pt-BR',
    timezoneId: 'America/Boa_Vista'
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } }
  ]
});
