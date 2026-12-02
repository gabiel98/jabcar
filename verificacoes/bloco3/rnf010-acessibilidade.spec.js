import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { entrar, TELAS, CONTAS, SENHA, urlConfirmacao } from './apoio.js';
import fs from 'node:fs';

/**
 * RNF010 - Acessibilidade.
 *
 * Critério: conformidade mínima WCAG nível A nos fluxos principais, com
 * atenção a contraste, rótulos e navegação por teclado, por auditoria
 * automatizada nas telas críticas.
 *
 * O nível A é o alvo do requisito e por isso é o que reprova o teste. O
 * contraste, que o requisito cita pelo nome, pertence ao nível AA na WCAG —
 * fica medido e relatado, mas não reprova, porque reprovar por um critério
 * acima do alvo declarado tornaria o requisito impossível de fechar por uma
 * razão que não está escrita nele. A distinção vai para a monografia: é
 * mais honesto dizer "nível A conforme, com N apontamentos de contraste
 * listados" do que silenciar o contraste ou fingir que ele era obrigatório.
 *
 * A auditoria automatizada não cobre tudo. A própria axe estima alcançar
 * algo entre um terço e metade dos problemas de acessibilidade; o resto
 * depende de julgamento humano — se o texto alternativo descreve a imagem,
 * se a ordem de leitura faz sentido. O que ela pega de forma confiável é
 * exatamente o que o requisito cita: campo sem rótulo, botão sem nome
 * acessível, contraste insuficiente, estrutura de cabeçalhos quebrada.
 */

const NIVEL_A = ['wcag2a', 'wcag21a'];
const NIVEL_AA = ['wcag2aa', 'wcag21aa'];

const resultados = [];

/** Resume uma violação da axe em uma linha legível. */
const resumir = (v) => ({
  regra: v.id,
  impacto: v.impacto ?? v.impact,
  ocorrencias: v.nodes.length,
  descricao: v.help,
  onde: v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')
});

/*
 * A lista auditada é a das telas críticas mais a de confirmação de presença.
 *
 * A de confirmação entra com endereço nulo, resolvido dentro do teste: ela
 * depende de um token de viagem, que só existe em tempo de execução. O
 * Documento de Requisitos a nomeia entre as telas críticas do RNF010 —
 * "solicitação, confirmação, calendário" — e ela é a única do sistema usada
 * por pessoas que não têm conta nem a quem recorrer se algo não funcionar.
 */
const AUDITADAS = [...TELAS, { nome: 'Confirmação de presença', url: null, perfil: null }];

test.describe('RNF010 - WCAG nível A nas telas críticas', () => {
  for (const tela of AUDITADAS) {
    test(`${tela.nome}`, async ({ page }) => {
      if (tela.perfil) await entrar(page, 'ADMIN');
      await page.goto(tela.url ?? await urlConfirmacao(page));
      await page.waitForLoadState('networkidle');
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

      const auditoria = async (tags) => {
        const r = await new AxeBuilder({ page })
          .withTags(tags)
          /*
           * Os componentes gerados pela biblioteca shadcn/ui ficam de fora da
           * análise estática (RNF009) por não serem código do projeto, mas
           * entram aqui: o usuário não distingue a origem do componente, e
           * um campo sem rótulo é inacessível venha de onde vier.
           */
          .analyze();
        return r.violations.map(resumir);
      };

      const nivelA = await auditoria(NIVEL_A);
      const nivelAA = await auditoria(NIVEL_AA);
      const contraste = nivelAA.filter((v) => v.regra === 'color-contrast');

      resultados.push({ tela: tela.nome, url: tela.url ?? '/confirmar/{token}', nivelA, nivelAA, contraste });

      const relato = nivelA.map((v) =>
        `  [${v.impacto}] ${v.regra} (${v.ocorrencias}x) — ${v.descricao}\n    em: ${v.onde}`
      ).join('\n');

      expect(nivelA.length,
        `${tela.nome}: ${nivelA.length} violação(ões) de WCAG nível A\n${relato}`
      ).toBe(0);
    });
  }
});

test.describe('RNF010 - navegação por teclado', () => {
  /*
   * A axe confere se os elementos têm nome acessível, não se dá para chegar
   * até eles sem mouse. Este teste percorre a tela de login com Tab e exige
   * que o percurso alcance os dois campos e o botão, com foco visível em
   * cada parada — a tela de login é a mais importante nesse aspecto: quem
   * não consegue passar dela não usa o sistema de forma alguma.
   */
  test('a tela de login é operável só com o teclado', async ({ page }) => {
    await page.goto('/login');
    await page.waitForLoadState('networkidle');

    const percurso = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const foco = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const estilo = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          tipo: el.getAttribute('type'),
          nome: el.getAttribute('aria-label') || el.labels?.[0]?.textContent?.trim()
                || el.textContent?.trim().slice(0, 30) || '',
          /* Contorno ou sombra de foco: sem um dos dois, o usuário se perde. */
          marcaFoco: estilo.outlineStyle !== 'none' || estilo.boxShadow !== 'none'
        };
      });
      if (foco) percurso.push(foco);
    }

    const descricao = percurso.map((f, i) =>
      `  ${i + 1}. <${f.tag}${f.tipo ? ` type=${f.tipo}` : ''}> "${f.nome}" `
      + `${f.marcaFoco ? 'foco visível' : 'SEM MARCA DE FOCO'}`).join('\n');

    expect(percurso.some((f) => f.tipo === 'email'),
      `O campo de e-mail não foi alcançado pelo Tab. Percurso:\n${descricao}`).toBe(true);
    expect(percurso.some((f) => f.tipo === 'password'),
      `O campo de senha não foi alcançado pelo Tab. Percurso:\n${descricao}`).toBe(true);
    expect(percurso.some((f) => /entrar/i.test(f.nome)),
      `O botão Entrar não foi alcançado pelo Tab. Percurso:\n${descricao}`).toBe(true);

    const semFoco = percurso.filter((f) => !f.marcaFoco);
    expect(semFoco.length,
      `Elementos focáveis sem marca de foco visível:\n${descricao}`).toBe(0);
  });

  /* O envio pelo Enter é o que uma pessoa que usa teclado espera do formulário. */
  test('o login pode ser enviado com Enter', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('E-mail').fill(CONTAS.ADMIN);
    await page.getByLabel('Senha').fill(SENHA);
    await page.keyboard.press('Enter');
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
  });

  /*
   * Os demais fluxos principais, percorridos por Tab.
   *
   * O critério do RNF010 pede navegação por teclado verificada "nos fluxos
   * principais", no plural, e a verificação cobria apenas o login. Os três
   * fluxos abaixo são os que o Documento de Requisitos nomeia como críticos:
   * a solicitação de veículo, a agenda e a confirmação do passageiro.
   *
   * O que se exige de cada um é o mesmo: que o Tab alcance os controles de
   * ação e que toda parada do percurso tenha marca de foco visível. Um
   * elemento alcançável sem marca de foco é pior do que um inalcançável —
   * quem navega por teclado perde a referência de onde está e não tem como
   * descobrir, enquanto o inalcançável ao menos se manifesta.
   */
  const percorrerComTab = async (page, paradas = 25) => {
    const percurso = [];
    for (let i = 0; i < paradas; i++) {
      await page.keyboard.press('Tab');
      const foco = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const estilo = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          tipo: el.getAttribute('type'),
          nome: el.getAttribute('aria-label') || el.labels?.[0]?.textContent?.trim()
                || el.textContent?.trim().slice(0, 30) || '',
          marcaFoco: estilo.outlineStyle !== 'none' || estilo.boxShadow !== 'none'
        };
      });
      if (foco) percurso.push(foco);
    }
    return percurso;
  };

  const descrever = (p) => p.map((f, i) =>
    `  ${i + 1}. <${f.tag}${f.tipo ? ` type=${f.tipo}` : ''}> "${f.nome}" `
    + `${f.marcaFoco ? 'foco visível' : 'SEM MARCA DE FOCO'}`).join('\n');

  const FLUXOS = [
    { nome: 'solicitação de veículo', url: '/solicitacoes', perfil: 'SOLICITANTE' },
    { nome: 'agenda de viagens', url: '/viagens', perfil: 'COORDENACAO' }
  ];

  for (const fluxo of FLUXOS) {
    test(`o fluxo de ${fluxo.nome} é percorrível pelo teclado`, async ({ page }) => {
      await entrar(page, fluxo.perfil);
      await page.goto(fluxo.url);
      await page.waitForLoadState('networkidle');
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

      const percurso = await percorrerComTab(page);
      const relato = descrever(percurso);

      expect(percurso.length,
        `Nenhum elemento foi alcançado pelo Tab em ${fluxo.url}.`).toBeGreaterThan(3);

      const semFoco = percurso.filter((f) => !f.marcaFoco);
      expect(semFoco.length,
        `Elementos focáveis sem marca de foco visível em ${fluxo.nome}:\n${relato}`).toBe(0);
    });
  }

  /*
   * A confirmação do passageiro fica à parte: é a única sem sessão, e é a de
   * maior risco. Quem a usa está no celular, muitas vezes a caminho do
   * embarque, e não tem conta nem suporte a quem recorrer.
   */
  test('a confirmação de presença é percorrível pelo teclado', async ({ page }) => {
    await page.goto(await urlConfirmacao(page));
    await page.waitForLoadState('networkidle');
    await page.locator('text=Carregando').first()
      .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

    const percurso = await percorrerComTab(page);
    const relato = descrever(percurso);

    expect(percurso.length,
      `Nenhum elemento foi alcançado pelo Tab na confirmação de presença.`).toBeGreaterThan(0);

    const semFoco = percurso.filter((f) => !f.marcaFoco);
    expect(semFoco.length,
      `Elementos focáveis sem marca de foco visível na confirmação:\n${relato}`).toBe(0);
  });
});

test.afterAll(async () => {
  if (!resultados.length) return;
  fs.mkdirSync(new URL('./evidencias', import.meta.url), { recursive: true });
  fs.writeFileSync(new URL('./evidencias/rnf010-acessibilidade.json', import.meta.url),
    JSON.stringify(resultados, null, 2), 'utf8');

  const totalA = resultados.reduce((s, r) => s + r.nivelA.length, 0);
  const totalContraste = resultados.reduce((s, r) => s + r.contraste.length, 0);

  console.log('\n--- RNF010, resumo por tela ---');
  for (const r of resultados) {
    console.log(`${r.tela.padEnd(16)} nível A: ${String(r.nivelA.length).padStart(2)}  `
      + `contraste (AA, informativo): ${r.contraste.length}`);
  }
  console.log(`\nTotal: ${totalA} violações de nível A (alvo do requisito), `
    + `${totalContraste} apontamentos de contraste.`);

  /*
   * Os apontamentos de contraste são agrupados por elemento, e não listados
   * tela por tela. Um aviso que aparece uma vez em cada tela quase sempre é o
   * mesmo elemento do layout compartilhado, contado doze vezes — e a
   * diferença importa: doze defeitos distintos pediriam revisão da paleta,
   * um elemento repetido doze vezes é uma linha de CSS.
   */
  const porElemento = new Map();
  for (const r of resultados) {
    for (const v of r.contraste) {
      const chave = v.onde;
      if (!porElemento.has(chave)) porElemento.set(chave, { telas: [], descricao: v.descricao });
      porElemento.get(chave).telas.push(r.tela);
    }
  }

  if (porElemento.size) {
    console.log('\n--- contraste (AA), agrupado por elemento ---');
    for (const [onde, { telas }] of porElemento) {
      console.log(`  ${telas.length} tela(s): ${onde}`);
      if (telas.length <= 4) console.log(`     em: ${telas.join(', ')}`);
    }
    console.log(`\n  ${porElemento.size} elemento(s) distinto(s) em ${totalContraste} apontamento(s).`);
  }
  console.log('Detalhe em evidencias/rnf010-acessibilidade.json');
});
