import http from 'k6/http';
import { check, fail } from 'k6';

/**
 * Apoio comum aos testes de carga do bloco 4.
 *
 * A API é aberta direto, sem passar pelo servidor de desenvolvimento do
 * Vite: o proxy do Vite não foi feito para suportar carga e seria ele, não
 * a aplicação, o gargalo medido. O endereço pode ser trocado pela variável
 * de ambiente para medir contra o servidor de publicação.
 */
export const BASE = __ENV.JABCAR_API || 'http://localhost:3333/api';
export const SENHA = __ENV.JABCAR_SENHA || 'jabcar123';

/*
 * As contas vêm do módulo sem dependências, e são reexportadas daqui.
 *
 * Importa de contas-padrao.js, e não de contas.js, porque este arquivo é
 * carregado pelo k6 — que roda numa máquina JavaScript própria, sem os
 * módulos do Node. O contas.js lê o arquivo de redirecionamento de e-mails
 * com node:fs, e um único módulo do Node em qualquer ponto da cadeia de
 * importação derruba a execução inteira, com uma mensagem que não diz qual
 * arquivo trouxe a dependência.
 *
 * A perda é nenhuma para o que se mede aqui: as verificações de carga
 * aferem tempo de resposta e vazão, e não entrega de aviso, de modo que o
 * redirecionamento de e-mails não as afeta.
 *
 * O import traz o valor para uso dentro deste arquivo; o export o repassa a
 * quem já importava CONTAS deste apoio, de modo que nada precisou mudar nos
 * testes. Reexportar sem importar parece equivalente e não é: a reexportação
 * sozinha não cria o nome no escopo local, e as funções daqui deixariam de
 * enxergá-lo.
 */
import { CONTAS_PADRAO as CONTAS } from '../contas-padrao.js';
export { CONTAS };

/**
 * Faz login uma vez e devolve o token, para uso no setup().
 *
 * O login não entra no laço de carga de propósito, e a razão é importante
 * para a leitura do resultado: cada login bem-sucedido zera o contador de
 * tentativas e grava uma linha de auditoria, ou seja, duas escritas. Quinhentos
 * usuários virtuais entrando ao mesmo tempo mediriam a velocidade de escrita
 * da auditoria, não o tempo de resposta das telas que o requisito cita. O
 * token é obtido no setup e compartilhado — é também o que acontece na
 * prática, porque a sessão real dura horas.
 */
export function autenticar(perfil) {
  const r = http.post(`${BASE}/auth/login`,
    JSON.stringify({ email: CONTAS[perfil], senha: SENHA }),
    { headers: { 'Content-Type': 'application/json' } });

  if (r.status !== 200) {
    fail(`Login falhou para ${perfil}: HTTP ${r.status} — ${r.body}\n`
      + `Confira se a API está no ar em ${BASE} e se o seed foi carregado.`);
  }
  return r.json('token');
}

export const cabecalhos = (token) => ({
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
});

/** GET com verificação de status e de corpo não vazio. */
export function ler(nome, caminho, token) {
  const r = http.get(`${BASE}${caminho}`, { ...cabecalhos(token), tags: { rota: nome } });
  check(r, {
    [`${nome}: HTTP 200`]: (x) => x.status === 200,
    [`${nome}: corpo não vazio`]: (x) => x.body && x.body.length > 2
  });
  return r;
}

/** Data futura válida pelas regras de antecedência, em formato aceito pela API. */
export function dataFutura(diasAdiante, hora) {
  const d = new Date();
  d.setDate(d.getDate() + diasAdiante);
  d.setHours(hora || 9, 0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} `
    + `${p(d.getHours())}:00:00`;
}

/* Marca que identifica o que foi criado por teste de carga, para limpeza depois. */
export const MARCA = '[CARGA RNF012]';
