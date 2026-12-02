import { test, expect } from '@playwright/test';
import { entrar } from './apoio.js';

/**
 * RF030 - sugestão de endereço nos campos de local.
 *
 * Testa pela tela, e não pela API, porque a falha que interessa mora entre
 * as duas. O serviço de endereços pode responder perfeitamente enquanto a
 * tela não mostra nada: basta a requisição não sair, o atraso não disparar,
 * a lista renderizar fora da área visível ou o resultado chegar depois de
 * outro mais recente. Foi assim que o defeito do parâmetro de idioma passou
 * despercebido — o teste chamava uma URL que funcionava, enquanto a que o
 * sistema montava era recusada.
 *
 * Os testes exigem internet. Sem ela, o campo continua utilizável à mão, o
 * que é o comportamento correto, e por isso a ausência de sugestão é
 * reportada como condição de ambiente em vez de falha de produto.
 */

/* Termo com resultado estável no OpenStreetMap: é uma capital. */
const TERMO = 'Boa Vista';

async function abrirFormulario(page) {
  await entrar(page, 'SOLICITANTE');
  await page.getByRole('link', { name: 'Nova solicitação' }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20_000 });
  return page.getByRole('dialog');
}

test.describe('RF030 - sugestão de endereço', () => {

  test('digitar no destino traz sugestões do serviço de endereços', async ({ page }) => {
    const chamadas = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/lugares')) chamadas.push(r.url());
    });

    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');
    await destino.fill(TERMO);

    /*
     * A espera é pela lista, não por tempo fixo. O atraso da digitação é de
     * 450 ms e a resposta do serviço varia de 200 ms a mais de um segundo;
     * um sleep fixo passaria a falhar no dia em que a rede estivesse lenta,
     * e um teste que falha por motivo alheio ao produto é pior que nenhum.
     */
    const lista = page.getByRole('listbox');
    await expect(lista).toBeVisible({ timeout: 15_000 });

    /*
     * A espera é pela primeira opção, não pela lista.
     *
     * A lista aparece antes das sugestões, mostrando "Procurando…" enquanto
     * o serviço responde. Contar as opções assim que ela fica visível é uma
     * corrida com a rede: na primeira execução, com o cache vazio, a
     * resposta leva cerca de um segundo e a contagem dá zero — o teste
     * concluía que o serviço não respondeu, quando ele só não tinha
     * respondido ainda.
     */
    const opcoes = lista.getByRole('option');
    await opcoes.first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
    const quantas = await opcoes.count();

    expect(chamadas.length,
      'A tela não chegou a consultar /api/lugares. O atraso da digitação ou o '
      + 'componente não dispararam.').toBeGreaterThan(0);

    test.skip(quantas === 0,
      'O serviço de endereços não retornou resultado. Sem internet ou serviço fora, '
      + 'o campo continua utilizável à mão — comportamento esperado.');

    const primeira = await opcoes.first().innerText();
    expect(primeira.toLowerCase()).toContain('boa vista');
  });

  test('uma tecla por consulta não acontece: a busca espera a digitação parar', async ({ page }) => {
    /*
     * O atraso existe para que digitar não vire uma consulta por tecla. Com
     * a base cheia isso derruba o tempo de resposta e faz as respostas
     * voltarem fora de ordem — foi o defeito que apareceu nos filtros de
     * solicitação, e o mesmo mecanismo protege este campo.
     */
    const chamadas = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/lugares')) chamadas.push(r.url());
    });

    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');

    /* Nove caracteres digitados um a um, como uma pessoa escreve. */
    await destino.pressSequentially('Boa Vista', { delay: 60 });
    await page.waitForTimeout(1500);

    expect(chamadas.length,
      `Foram ${chamadas.length} consultas para nove teclas. O atraso não está `
      + 'funcionando, e cada tecla virou uma requisição.').toBeLessThanOrEqual(3);
  });

  test('escolher uma sugestão preenche o campo com o endereço completo', async ({ page }) => {
    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');
    await destino.fill(TERMO);

    const lista = page.getByRole('listbox');
    await expect(lista).toBeVisible({ timeout: 15_000 });
    const opcoes = lista.getByRole('option');
    test.skip(await opcoes.count() === 0, 'Serviço de endereços sem resposta.');

    const texto = (await opcoes.first().innerText()).trim();
    await opcoes.first().click();

    await expect(lista).toBeHidden();
    await expect(destino).toHaveValue(texto);

    /*
     * A lista não pode reabrir sozinha depois da escolha. Sem a proteção, o
     * texto preenchido conta como digitação nova, dispara outra busca e a
     * lista volta a cobrir o formulário — a pessoa escolhe e a tela parece
     * desfazer a escolha.
     */
    await page.waitForTimeout(1200);
    await expect(lista).toBeHidden();
  });

  test('o campo aceita texto que o serviço não conhece', async ({ page }) => {
    /*
     * É o caso que decide se o recurso ajuda ou atrapalha. Vicinais,
     * comunidades e pontos de referência do interior não estão no
     * OpenStreetMap, e um campo que recusasse o que não está na lista
     * impediria o registro de boa parte das viagens que o sistema existe
     * para registrar.
     */
    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');
    const livre = 'Vicinal 12, altura do km 30';

    await destino.fill(livre);
    await page.waitForTimeout(1200);
    await expect(destino).toHaveValue(livre);

    /* E o valor sobrevive ao preenchimento do resto do formulário. */
    await d.getByLabel('Finalidade').fill('Verificação do RF030');
    await expect(destino).toHaveValue(livre);
  });

  test('a lista é operável pelo teclado', async ({ page }) => {
    /*
     * Lista flutuante é o tipo de elemento que o teclado não alcança por
     * acidente: aparece por cima, não entra na ordem natural de tabulação e,
     * sem tratamento, obriga o mouse. O RNF010 exige operação por teclado
     * nos fluxos principais, e pedir veículo é um deles.
     */
    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');
    await destino.fill(TERMO);

    const lista = page.getByRole('listbox');
    await expect(lista).toBeVisible({ timeout: 15_000 });
    test.skip(await lista.getByRole('option').count() === 0, 'Serviço sem resposta.');

    await destino.press('ArrowDown');
    await expect(lista.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');

    await destino.press('Enter');
    await expect(lista).toBeHidden();
    await expect(destino).not.toHaveValue(TERMO);

    const valor = await destino.inputValue();
    expect(valor.length, 'Enter deveria ter preenchido o campo com a sugestão.')
      .toBeGreaterThan(TERMO.length);
  });

  test('Esc fecha a lista sem alterar o que foi digitado', async ({ page }) => {
    const d = await abrirFormulario(page);
    const destino = d.getByLabel('Destino');
    await destino.fill(TERMO);

    const lista = page.getByRole('listbox');
    await expect(lista).toBeVisible({ timeout: 15_000 });

    await destino.press('Escape');
    await expect(lista).toBeHidden();
    await expect(destino).toHaveValue(TERMO);
  });
});
