import { test, expect } from '@playwright/test';
import { entrar, CONTAS, SENHA } from './apoio.js';

/**
 * RF031 - reserva de veículo com motorista "A definir".
 *
 * Percorre pela tela o caminho inteiro que o requisito promete: a
 * Coordenação reserva o veículo sem escolher motorista, a agenda mostra a
 * pendência, e a escala é feita depois, a partir dela. A API sozinha não
 * prova isso: o defeito que interessa é o da tela que grava 0 em vez de
 * vazio, ou que não oferece a ação de escalar onde a pendência aparece.
 *
 * A data fica no futuro distante e com minuto sorteado, para não esbarrar
 * em viagem do seed nem de execução anterior. A viagem criada é cancelada
 * no fim, para que o aviso de pendência não se acumule a cada execução.
 */

const API = process.env.JABCAR_API || 'http://localhost:3333/api';

async function tokenCoordenacao(request) {
  const r = await request.post(`${API}/auth/login`,
    { data: { email: CONTAS.COORDENACAO, senha: SENHA } });
  expect(r.ok(), `login da Coordenação pela API: HTTP ${r.status()}`).toBeTruthy();
  return (await r.json()).token;
}

/* Escolhe, num select da tela, a primeira opção sem impedimento na data. */
async function escolherLivre(page, campo, separadores) {
  await campo.click();
  const opcoes = page.getByRole('option');
  await opcoes.first().waitFor();
  const textos = await opcoes.allInnerTexts();
  const i = textos.findIndex((t) => t.split(' — ').length - 1 === separadores);
  expect(i, `nenhuma opção livre em: ${textos.join(' | ')}`).toBeGreaterThanOrEqual(0);
  const texto = textos[i].trim();
  await opcoes.nth(i).click();
  return texto;
}

test.describe('RF031 - motorista a definir', () => {
  let viagemId = null;

  test.afterAll(async ({ request }) => {
    if (!viagemId) return;
    const token = await tokenCoordenacao(request);
    await request.post(`${API}/viagens/${viagemId}/cancelar`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { justificativa: 'Viagem criada pela verificação automatizada do RF031.' }
    });
  });

  test('reservar com "A definir" e escalar o motorista depois pela agenda', async ({ page, request }) => {
    const minuto = String(Math.floor(Math.random() * 50) + 5).padStart(2, '0');
    const dia = String(Math.floor(Math.random() * 25) + 1).padStart(2, '0');
    const saida = `2027-11-${dia}T07:${minuto}`;
    const retorno = `2027-11-${dia}T17:${minuto}`;
    const destino = `Verificação RF031 ${dia}/${minuto}`;

    await entrar(page, 'COORDENACAO');
    await page.goto('/viagens');
    await page.waitForLoadState('networkidle');

    /* 1. Reserva sem motorista. */
    await page.getByRole('button', { name: 'Nova reserva / deslocamento' }).click();
    const form = page.getByRole('dialog');
    await expect(form).toBeVisible();

    await escolherLivre(page, form.getByLabel('Veículo'), 1);

    const motorista = form.getByLabel('Motorista');
    await expect(motorista, 'o motorista deveria vir em "A definir" por padrão')
      .toContainText('A definir');
    await expect(form.getByText('Sem motorista definido, a viagem fica reservada')).toBeVisible();

    await form.getByLabel('Saída').fill(saida);
    await form.getByLabel('Retorno previsto').fill(retorno);
    await form.getByLabel('Destino').fill(destino);
    /* Fecha a lista de sugestões de endereço sem fechar o formulário. */
    await form.getByLabel('Itinerário').click();

    const criada = page.waitForResponse((r) =>
      r.url().endsWith('/api/viagens') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Reservar' }).click();
    const resposta = await criada;
    const corpo = await resposta.json().catch(() => ({}));
    expect(resposta.ok(), `POST /viagens recusado: ${JSON.stringify(corpo)}`).toBeTruthy();
    viagemId = corpo.id ?? corpo.viagem?.id ?? corpo.viagem_id;
    expect(viagemId, `resposta sem id: ${JSON.stringify(corpo)}`).toBeTruthy();
    await expect(form).toBeHidden();

    /* 2. O banco guarda vazio, e não 0 nem um motorista qualquer. */
    const token = await tokenCoordenacao(request);
    const auth = { headers: { Authorization: `Bearer ${token}` } };
    const antes = await (await request.get(`${API}/viagens/${viagemId}`, auth)).json();
    expect(antes.motorista_id ?? null).toBeNull();

    /* 3. Sem motorista, o ciclo não pode começar. */
    const chegada = await request.post(`${API}/viagens/${viagemId}/chegada`, { ...auth, data: {} });
    expect(chegada.ok(), 'a chegada foi aceita numa viagem sem motorista').toBeFalsy();

    /* 4. A agenda mostra a pendência e leva até ela. */
    const aviso = page.getByText(/sem motorista definido/).first();
    await expect(aviso).toBeVisible();
    await page.getByRole('button', { name: new RegExp(`#${viagemId} — `) }).click();

    const ficha = page.getByRole('dialog');
    await expect(ficha).toContainText(`Viagem #${viagemId}`);
    await expect(ficha.getByText('A definir', { exact: true })).toBeVisible();

    /* 5. Escala pela ficha da viagem. */
    await ficha.getByRole('button', { name: 'Definir motorista' }).click();
    const escala = page.getByRole('dialog', { name: /Definir motorista/ });
    await expect(escala).toBeVisible();
    const nome = await escolherLivre(page, escala.getByLabel('Motorista'), 0);
    await escala.getByRole('button', { name: 'Definir e avisar' }).click();

    await expect(page.getByText('Motorista definido e avisado.')).toBeVisible();
    await expect(page.getByRole('dialog').first()).toContainText(nome);

    /* 6. Gravado, e fora da lista de pendências. */
    const depois = await (await request.get(`${API}/viagens/${viagemId}`, auth)).json();
    expect(depois.motorista_nome).toBe(nome);
    const pendentes = await (await request.get(`${API}/viagens/pendentes/motorista`, auth)).json();
    expect(pendentes.map((p) => p.id)).not.toContain(viagemId);

    await page.screenshot({ path: 'verificacoes/bloco3/evidencias/rf031-escalado.png', fullPage: true });
  });
});
