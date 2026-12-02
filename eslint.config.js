import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

/**
 * Análise estática do JabCar (RNF009).
 *
 * O requisito pede ausência de erros apontados pela análise estática. Esta
 * configuração busca o que a leitura humana não pega de forma confiável:
 * variável declarada e nunca usada, nome que não existe, promessa sem await,
 * comparação frouxa, condicional sempre verdadeira, hook de React chamado
 * fora de ordem.
 *
 * Fica de fora o que é formatação — aspas, ponto e vírgula, largura de linha.
 * Não porque não importe, mas porque é trabalho de formatador, não de
 * analisador: misturar as duas coisas produz centenas de apontamentos de
 * estilo que escondem os poucos que indicam defeito, e o relatório deixa de
 * ser lido.
 *
 * As duas pastas têm ambientes distintos. O servidor roda em Node e conhece
 * process e console; a interface roda no navegador e conhece window, document
 * e fetch. Uma configuração única trataria window como nome inexistente no
 * servidor, ou deixaria passar seu uso indevido lá.
 */
export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'web/src/components/ui/**',   // gerado pela biblioteca shadcn/ui
      'server/src/database/acentuar.js', // tabela de dados, não código
      'verificacoes/bloco3/relatorio/**',   // relatório em HTML do Playwright
      'verificacoes/bloco3/evidencias/**',  // tabelas de medição
      'verificacoes/bloco3/test-results/**', // capturas e vídeos das falhas
      'verificacoes/bloco4/relatorio/**',
      'verificacoes/bloco4/evidencias/**',
      'verificacoes/execucoes/**',  // saída de terminal das execuções
      'backups/**',
      'scripts/**',       // captura das telas da monografia, fora do repositório
      'test-results/**'
    ]
  },

  js.configs.recommended,

  /* ---------------- regras comuns às duas pastas ---------------- */
  {
    files: ['**/*.js', '**/*.jsx'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module'
    },
    rules: {
      /*
       * A regra require-await fica desligada, e vale explicar por quê.
       *
       * Ela foi ligada na primeira configuração com a intenção de pegar
       * promessa esquecida sem await — a falha mais cara que este projeto
       * poderia ter, porque a resposta sai antes de o banco confirmar e o
       * erro aparece depois, como dado que sumiu. Não é isso que ela faz:
       * ela acusa função async sem await no corpo, que é outra coisa e
       * inofensiva.
       *
       * O resultado foram 68 apontamentos sobre o padrão `async metodo() {
       * return consultar(...) }`, usado em todos os models e correto: uma
       * função async pode devolver a promessa diretamente. Pior, a correção
       * que ela sugere — acrescentar await antes do return — é justamente o
       * que a no-return-await abaixo proíbe. Duas regras em desacordo sobre
       * o mesmo trecho.
       *
       * Detectar promessa não aguardada exige saber o tipo de retorno de
       * cada chamada, o que está fora do alcance do ESLint sem TypeScript.
       */
      'no-return-await': 'error',

      /* Comparação frouxa esconde conversão implícita de tipo. */
      eqeqeq: ['error', 'smart'],

      /* Variável que sobrou costuma ser resto de refatoração pela metade. */
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrors: 'none'   // catch sem usar o erro é proposital em vários pontos
      }],

      'no-var': 'error',
      'prefer-const': 'error',
      'no-console': 'off',     // os scripts de banco e verificação falam pelo console

      /* Condições que nunca mudam de valor, atribuição dentro de if. */
      'no-constant-binary-expression': 'error',
      'no-cond-assign': ['error', 'always'],
      'no-self-compare': 'error',
      'no-unmodified-loop-condition': 'error',

      /* Duplicações que o olho passa batido. */
      'no-dupe-else-if': 'error',
      'no-duplicate-imports': 'error',

      'no-shadow-restricted-names': 'error',
      'no-unsafe-optional-chaining': 'error'
    }
  },

  /* ---------------- servidor: Node ---------------- */
  {
    files: ['server/**/*.js', 'verificacoes/**/*.js'],
    languageOptions: {
      globals: { ...globals.node }
    }
  },

  /* ---------------- interface: navegador e React ---------------- */
  {
    files: ['web/**/*.{js,jsx}'],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        ecmaFeatures: { jsx: true }
      }
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: 'detect' } },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...reactHooks.configs.recommended.rules,

      /*
       * O projeto não usa checagem de tipos de propriedade: os componentes
       * são internos e têm um só ponto de uso conhecido.
       */
      'react/prop-types': 'off',

      /* O JSX moderno não exige importar React em cada arquivo. */
      'react/react-in-jsx-scope': 'off',

      /*
       * Chave de lista é defeito de verdade: sem ela o React reaproveita o
       * elemento errado ao reordenar, e o campo de um registro aparece em
       * outro.
       */
      'react/jsx-key': 'error',

      /* Aspas e sinais soltos no texto, que podem indicar erro de digitação. */
      'react/no-unescaped-entities': 'off'
    }
  },

  /* ---------------- bloco 3: testes de navegador ---------------- */
  {
    /*
     * Os testes do Playwright rodam em Node, mas o corpo de page.evaluate()
     * roda dentro da página. Para o ESLint os dois são o mesmo arquivo, então
     * os dois ambientes precisam estar declarados aqui — sem isso, document e
     * window apareceriam como nomes inexistentes.
     */
    files: ['verificacoes/bloco3/**/*.js'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser }
    }
  },

  /* ---------------- bloco 4: testes de carga ---------------- */
  {
    /*
     * O k6 não é Node: é um executor próprio, em Go, com um motor de
     * JavaScript embutido. Ele não tem process nem require, e oferece
     * variáveis próprias — __ENV com as variáveis de ambiente, __ITER com o
     * número da iteração e __VU com o do usuário virtual. Declarar aqui é o
     * que permite analisar esses arquivos junto com o resto do projeto em vez
     * de excluí-los da verificação.
     */
    files: ['verificacoes/bloco4/rnf001-*.js', 'verificacoes/bloco4/rnf012-*.js', 'verificacoes/bloco4/comum.js'],
    languageOptions: {
      globals: {
        __ENV: 'readonly',
        __ITER: 'readonly',
        __VU: 'readonly',
        console: 'readonly'
      }
    }
  },
  {
    /* Os outros scripts do bloco 4 são Node de verdade. */
    files: ['verificacoes/bloco4/rnf005-*.js', 'verificacoes/bloco4/rnf006-*.js'],
    languageOptions: { globals: { ...globals.node } }
  },

  /* ---------------- arquivos de configuração ---------------- */
  {
    files: ['*.config.js', 'web/*.config.js', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } }
  }
];
