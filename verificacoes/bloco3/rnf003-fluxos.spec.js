import { test, expect } from '@playwright/test';
import { entrar } from './apoio.js';
import fs from 'node:fs';

/**
 * RNF003 - Interface Simples / Usabilidade.
 *
 * Critério: fluxos principais completáveis em até três ações, com tempo
 * estimado de execução, comprovados por execução automatizada que registre
 * o número de ações.
 *
 * O requisito não diz o que conta como ação, e a resposta muda o resultado
 * por completo: contando cada tecla, criar uma solicitação passa de cem
 * ações e nenhum sistema do mundo cumpriria o limite. A contagem adotada
 * aqui é de passos de interação — cada clique que troca de tela, abre um
 * formulário, confirma ou decide. Preencher os campos de um mesmo
 * formulário conta como uma ação, porque é o conteúdo do pedido e não
 * caminho percorrido: o usuário não escolhe digitar menos o destino da
 * viagem, mas escolhe quantas telas atravessa até chegar ao campo.
 *
 * Essa é a leitura usual de contagem de passos em avaliação de interface, e
 * é a única que torna o limite de três ações uma medida de desenho em vez
 * de uma medida de quanto dado o formulário pede. Fica declarada aqui para
 * que a monografia possa defendê-la, e para que quem repetir a medição
 * chegue ao mesmo número.
 *
 * O tempo registrado é de execução automatizada, e serve de piso, não de
 * estimativa de pessoa: o teste não lê a tela nem decide o que escrever.
 * Vale como limite inferior e como detector de lentidão.
 */

const LIMITE_ACOES = 3;
const relatorio = [];

/** Conta passos de interação e mede o tempo de um fluxo. */
function contador(fluxo, comparacao = false) {
  const passos = [];
  const inicio = Date.now();
  return {
    /** Registra um passo de interação e executa o que ele faz. */
    async acao(descricao, fn) {
      const t = Date.now();
      await fn();
      passos.push({ n: passos.length + 1, descricao, ms: Date.now() - t });
    },
    /**
     * Preenchimento de campos de um mesmo formulário: conta como um passo,
     * independente de quantos campos. Separado da acao() para que a leitura
     * do teste deixe a decisão visível.
     */
    async preencher(descricao, fn) {
      return this.acao(`preencher: ${descricao}`, fn);
    },
    fechar() {
      const total = Date.now() - inicio;
      const registro = { fluxo, comparacao, acoes: passos.length, ms: total, passos };
      relatorio.push(registro);
      console.log(`\n${fluxo}: ${passos.length} ação(ões), ${(total / 1000).toFixed(1)}s`);
      for (const p of passos) console.log(`   ${p.n}. ${p.descricao} (${p.ms}ms)`);
      return registro;
    }
  };
}

/* Data futura dentro do horário permitido, para passar pelas regras de antecedência. */
function dataFutura(diasAdiante, hora = 9) {
  const d = new Date();
  d.setDate(d.getDate() + diasAdiante);
  d.setHours(hora, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}

const MARCA = '[RNF003] Verificacao automatizada';

test.describe('RNF003 - fluxos essenciais em até três ações', () => {

  test('Solicitante cria uma solicitação de veículo', async ({ page }) => {
    await entrar(page, 'SOLICITANTE');
    const c = contador('Criar solicitação (Solicitante, pelo atalho do painel)');

    /*
     * O caminho medido é o do atalho no painel, porque é onde o solicitante
     * chega ao entrar e o pedido de veículo é a tarefa pela qual ele entrou.
     *
     * A primeira execução deste teste media o caminho pelo menu e dava quatro
     * ações, acima do limite. O que faltava não era no formulário: era o
     * painel não oferecer a tarefa principal de quem estava olhando para ele.
     * O atalho foi acrescentado, e o caminho longo continua medido no teste
     * seguinte — os dois números juntos é que dizem algo sobre o desenho.
     */
    await c.acao('clicar em "Nova solicitação" no painel', async () => {
      await page.getByRole('link', { name: 'Nova solicitação' }).click();
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20_000 });
    });

    await c.preencher('dados da viagem e passageiro', async () => {
      const d = page.getByRole('dialog');
      await d.getByLabel('Data e hora de saída').fill(dataFutura(10));
      await d.getByLabel('Data e hora de retorno').fill(dataFutura(10, 17));
      await d.getByLabel('Destino').fill(MARCA);
      await d.getByLabel('Finalidade').fill('Medição do RNF003');
      await d.getByLabel('Nome completo 1').fill('Ana Paula Ribeiro');
    });

    await c.acao('clicar em "Enviar solicitação"', async () => {
      await page.getByRole('button', { name: 'Enviar solicitação' }).click();
      await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 });
    });

    const r = c.fechar();
    expect(r.acoes, `O fluxo levou ${r.acoes} ações, acima do limite de ${LIMITE_ACOES}`)
      .toBeLessThanOrEqual(LIMITE_ACOES);
  });

  /*
   * O mesmo pedido pelo caminho longo, para comparação.
   *
   * Este teste não impõe o limite de três ações, e é deliberado: ele existe
   * para registrar quanto custa o caminho que não foi otimizado, e um limite
   * aqui só faria a medição se calar. É o contraste entre os dois números que
   * sustenta a afirmação de que o atalho melhorou o desenho, e não apenas que
   * o requisito foi cumprido.
   */
  test('Solicitante cria solicitação pelo menu (comparação, sem limite)', async ({ page }) => {
    await entrar(page, 'SOLICITANTE');
    const c = contador('Criar solicitação (caminho longo, pelo menu)', true);

    await c.acao('clicar em "Solicitações" no menu', async () => {
      await page.getByRole('link', { name: 'Solicitações' }).click();
      await page.waitForURL(/solicitacoes/);
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
    });

    await c.acao('clicar em "Nova solicitação"', async () => {
      await page.getByRole('button', { name: /Nova solicita|Solicitar em nome/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20_000 });
    });

    await c.preencher('dados da viagem e passageiro', async () => {
      const d = page.getByRole('dialog');
      await d.getByLabel('Data e hora de saída').fill(dataFutura(12));
      await d.getByLabel('Destino').fill(`${MARCA} caminho longo`);
      await d.getByLabel('Nome completo 1').fill('Ana Paula Ribeiro');
    });

    await c.acao('clicar em "Enviar solicitação"', async () => {
      await page.getByRole('button', { name: 'Enviar solicitação' }).click();
      await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 });
    });

    const r = c.fechar();
    console.log(`   (caminho longo: ${r.acoes} ações — registrado para comparação, `
      + 'sem imposição de limite)');
  });

  test('Coordenação decide uma solicitação pendente', async ({ page }) => {
    await entrar(page, 'COORDENACAO');
    const c = contador('Aprovar solicitação (Coordenação)');

    /*
     * A lista de pendentes já aparece no painel inicial (RF005). Chegar à
     * decisão pela tela de solicitações é o caminho mais longo, e é esse que
     * se mede: se o caminho longo cabe no limite, o curto também.
     */
    await c.acao('abrir a tela de Solicitações', async () => {
      await page.getByRole('link', { name: 'Solicitações' }).click();
      await page.waitForURL(/solicitacoes/);
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
    });

    const aprovar = page.getByRole('button', { name: 'Aprovar' }).first();
    test.skip(!(await aprovar.isVisible().catch(() => false)),
      'Nenhuma solicitação pendente na base. Rode "npm run seed" e repita.');

    await c.acao('clicar em "Aprovar"', async () => {
      await aprovar.click();
      await expect(page.getByRole('dialog')).toBeVisible();
    });

    await c.acao('confirmar a decisão', async () => {
      const d = page.getByRole('dialog');
      const campo = d.getByRole('textbox').first();
      if (await campo.isVisible().catch(() => false)) await campo.fill('Aprovado — medição do RNF003');
      await d.getByRole('button', { name: /Aprovar|Confirmar|Salvar/ }).last().click();
      await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 });
    });

    const r = c.fechar();
    expect(r.acoes).toBeLessThanOrEqual(LIMITE_ACOES);
  });

  test('Motorista consulta a agenda do dia', async ({ page }) => {
    await entrar(page, 'MOTORISTA');
    const c = contador('Consultar agenda do dia (Motorista)');
    /*
     * Zero ações é o resultado esperado e o melhor possível: a agenda do
     * motorista é o próprio painel inicial. O teste existe para provar que
     * continua assim — uma mudança no painel que empurrasse a agenda para
     * outra tela passaria despercebida sem esta medição.
     */
    await expect(page.getByText(/Viagens hoje/i).first()).toBeVisible({ timeout: 15_000 });
    const r = c.fechar();
    expect(r.acoes).toBeLessThanOrEqual(LIMITE_ACOES);
  });

  test('Coordenação consulta o calendário de viagens', async ({ page }) => {
    await entrar(page, 'COORDENACAO');
    const c = contador('Abrir calendário de viagens (Coordenação)');

    await c.acao('clicar em "Viagens"', async () => {
      await page.getByRole('link', { name: 'Agenda de viagens' }).click();
      await page.waitForURL(/viagens/);
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
    });

    const r = c.fechar();
    expect(r.acoes).toBeLessThanOrEqual(LIMITE_ACOES);
  });

  test('Coordenação consulta a situação da frota', async ({ page }) => {
    await entrar(page, 'COORDENACAO');
    const c = contador('Abrir situação da frota (Coordenação)');

    await c.acao('clicar em "Frota"', async () => {
      await page.getByRole('link', { name: 'Veículos e garagens' }).click();
      await page.waitForURL(/frota/);
      await page.locator('text=Carregando').first()
        .waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
    });

    const r = c.fechar();
    expect(r.acoes).toBeLessThanOrEqual(LIMITE_ACOES);
  });
});

test.afterAll(async () => {
  if (!relatorio.length) return;
  fs.mkdirSync(new URL('./evidencias', import.meta.url), { recursive: true });

  const csv = ['fluxo;acoes;limite;tempo_s;situacao']
    .concat(relatorio.map((r) =>
      [r.fluxo, r.acoes, r.comparacao ? '-' : LIMITE_ACOES, (r.ms / 1000).toFixed(1),
       r.comparacao ? 'comparação, sem limite aplicado'
         : r.acoes <= LIMITE_ACOES ? 'dentro do limite' : 'ACIMA DO LIMITE'].join(';')));
  fs.writeFileSync(new URL('./evidencias/rnf003-fluxos.csv', import.meta.url),
    csv.join('\n'), 'utf8');
  fs.writeFileSync(new URL('./evidencias/rnf003-fluxos.json', import.meta.url),
    JSON.stringify({ limite: LIMITE_ACOES, fluxos: relatorio }, null, 2), 'utf8');

  console.log('\n--- RNF003, resumo ---');
  for (const r of relatorio) {
    console.log(`${String(r.acoes).padStart(2)} ação(ões)  ${(r.ms / 1000).toFixed(1)}s  ${r.fluxo}`);
  }
  console.log('\nTabela em evidencias/rnf003-fluxos.csv');
  console.log(`A solicitação criada pelo teste tem destino "${MARCA}" e pode ser localizada pela busca.`);
});
