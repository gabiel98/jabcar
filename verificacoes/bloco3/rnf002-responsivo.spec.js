import { test, expect } from '@playwright/test';
import { entrar, TELAS, urlConfirmacao } from './apoio.js';
import fs from 'node:fs';

/**
 * RNF002 - Interface Responsiva.
 *
 * Critério: layout adaptável para resoluções comuns a partir de 320 px, com
 * os componentes chave funcionais, validado em telas principais.
 *
 * O que se mede aqui é o transbordo horizontal. É o defeito que a largura
 * pequena produz e que o olho não pega no monitor: um elemento mais largo
 * que a janela empurra a página para o lado, e o usuário de celular passa a
 * precisar de rolagem lateral para ler uma linha de tabela. A medição
 * compara a largura do conteúdo com a da janela, em cada tela e em cada
 * resolução, e aponta qual elemento é o responsável.
 */

/*
 * As quatro resoluções cobrem o intervalo declarado pelo requisito, de ponta
 * a ponta.
 *
 * O piso de 320 px e o teto de 1920 px são os dois extremos que o critério
 * nomeia, e por isso não podem faltar: medir só o miolo prova adaptação onde
 * ninguém duvidava e deixa sem resposta justamente os limites. O 1920 foi
 * acrescentado depois das três primeiras, quando a conferência mostrou que o
 * critério citava uma largura que nenhuma medição alcançava.
 *
 * As duas intermediárias não são decoração: 768 px é o ponto em que a maioria
 * dos sistemas de layout troca de arranjo, e 1366 px ainda é a resolução de
 * notebook mais comum no parque institucional. Defeito de adaptação costuma
 * aparecer na troca de arranjo, e não nos extremos.
 */
const RESOLUCOES = [
  { nome: '320x568 (piso do requisito)',   width: 320,  height: 568 },
  { nome: '768x1024 (tablet)',             width: 768,  height: 1024 },
  { nome: '1366x768 (notebook)',           width: 1366, height: 768 },
  { nome: '1920x1080 (teto do requisito)', width: 1920, height: 1080 }
];

/*
 * Dois pixels de tolerância.
 *
 * Borda de meio pixel e arredondamento de escala produzem diferença de um a
 * dois pixels que não é transbordo: não causa rolagem lateral perceptível
 * nem esconde conteúdo. Acima disso há elemento largo demais de fato.
 */
const TOLERANCIA = 2;

const medicoes = [];

/** Mede o transbordo e identifica o elemento mais largo que a janela. */
async function medirTransbordo(page) {
  return page.evaluate(() => {
    const janela = document.documentElement.clientWidth;
    const conteudo = Math.max(
      document.documentElement.scrollWidth,
      document.body.scrollWidth
    );

    /*
     * Procura o culpado só quando há transbordo. Varrer todos os elementos
     * em toda tela e resolução custaria tempo sem acrescentar informação
     * quando o resultado já está dentro do alvo.
     */
    let culpado = null;
    if (conteudo > janela + 2) {
      let pior = 0;
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const excesso = Math.round(r.right - janela);
        if (excesso > pior) {
          pior = excesso;
          culpado = {
            excesso,
            tag: el.tagName.toLowerCase(),
            classe: (el.className || '').toString().slice(0, 90),
            texto: (el.textContent || '').trim().slice(0, 50)
          };
        }
      }
    }
    return { janela, conteudo, transbordo: conteudo - janela, culpado };
  });
}

test.describe('RNF002 - layout adaptável a partir de 320 px', () => {
  for (const r of RESOLUCOES) {
    test.describe(r.nome, () => {
      test.use({ viewport: { width: r.width, height: r.height } });

      /*
       * Entra como ADMIN, que alcança todas as telas. O requisito é de
       * layout, não de autorização — essa parte já foi conferida no bloco 1,
       * na matriz de rotas por perfil, e repeti-la aqui triplicaria o tempo
       * de execução sem produzir evidência nova.
       */
      test('todas as telas principais sem transbordo horizontal', async ({ page }) => {
        const falhas = [];

        await page.setViewportSize({ width: r.width, height: r.height });
        await page.goto('/login');
        await page.waitForLoadState('networkidle');
        let m = await medirTransbordo(page);
        medicoes.push({ resolucao: r.nome, tela: 'Login', ...m });
        if (m.transbordo > TOLERANCIA) falhas.push(['Login', m]);

        await entrar(page, 'ADMIN');

        for (const tela of TELAS.filter((t) => t.perfil)) {
          await page.goto(tela.url);
          await page.waitForLoadState('networkidle');
          await page.locator('text=Carregando').first()
            .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

          m = await medirTransbordo(page);
          medicoes.push({ resolucao: r.nome, tela: tela.nome, ...m });
          if (m.transbordo > TOLERANCIA) falhas.push([tela.nome, m]);
        }

        /*
         * A tela de confirmação do passageiro, por último e sem sessão.
         *
         * O critério do RNF002 a nomeia textualmente, e ela é a única do
         * sistema usada por quem não tem conta — tipicamente no celular, a
         * caminho do embarque, que é a situação em que a largura de 320 px
         * deixa de ser hipótese. Fica por último porque limpar a sessão
         * invalidaria as medições anteriores se viesse antes.
         */
        await page.context().clearCookies();
        await page.evaluate(() => { try { localStorage.clear(); } catch { /* vazio */ } });
        await page.goto(await urlConfirmacao(page));
        await page.waitForLoadState('networkidle');
        await page.locator('text=Carregando').first()
          .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

        m = await medirTransbordo(page);
        medicoes.push({ resolucao: r.nome, tela: 'Confirmação de presença', ...m });
        if (m.transbordo > TOLERANCIA) falhas.push(['Confirmação de presença', m]);

        const relato = falhas.map(([tela, m]) =>
          `${tela}: conteúdo de ${m.conteudo}px numa janela de ${m.janela}px `
          + `(${m.transbordo}px a mais). Elemento mais largo: <${m.culpado?.tag}> `
          + `classe "${m.culpado?.classe}" texto "${m.culpado?.texto}"`
        ).join('\n');

        expect(falhas.length, `Transbordo horizontal em ${r.nome}:\n${relato}`).toBe(0);
      });

      /*
       * O menu lateral some abaixo de 1024 px e passa a depender do botão
       * "Abrir menu". Se esse botão não funcionar, a navegação inteira fica
       * inalcançável no celular — e nenhuma medição de largura detectaria
       * isso, porque o layout estaria perfeitamente dentro da janela.
       */
      test('navegação alcançável na resolução', async ({ page }) => {
        await page.setViewportSize({ width: r.width, height: r.height });
        await entrar(page, 'ADMIN');

        const botao = page.getByRole('button', { name: 'Abrir menu' });
        if (await botao.isVisible()) {
          await botao.click();
        }
        await expect(
          page.getByRole('link', { name: /Solicita/ }).first()
        ).toBeVisible({ timeout: 10_000 });
      });
    });
  }
});

/* Grava a tabela de medições para transcrever na monografia. */
test.afterAll(async () => {
  if (!medicoes.length) return;
  fs.mkdirSync(new URL('./evidencias', import.meta.url), { recursive: true });
  const destino = new URL('./evidencias/rnf002-medicoes.csv', import.meta.url);
  const linhas = ['resolucao;tela;janela_px;conteudo_px;transbordo_px;elemento']
    .concat(medicoes.map((m) =>
      [m.resolucao, m.tela, m.janela, m.conteudo, m.transbordo,
       m.culpado ? `<${m.culpado.tag}> ${m.culpado.classe}` : '-'].join(';')));
  fs.writeFileSync(destino, linhas.join('\n'), 'utf8');
  console.log(`\nMedições do RNF002 em evidencias/rnf002-medicoes.csv (${medicoes.length} linhas)`);
});
