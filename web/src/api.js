/**
 * Cliente da API e formatações compartilhadas pela interface.
 *
 * Concentra o token da sessão, o tratamento de erro das requisições e as
 * funções de formatação de data, moeda e número. As regras de negócio não
 * moram aqui: o que existe neste arquivo são resumos para a tela antecipar
 * ao usuário o que o servidor responderia, como a indisponibilidade de um
 * motorista ou de um veículo.
 */
import { rotuloStatus } from './rotulos.js';
const CHAVE = 'jabcar_token';

export const token = {
  get: () => localStorage.getItem(CHAVE),
  set: (t) => localStorage.setItem(CHAVE, t),
  limpar: () => localStorage.removeItem(CHAVE)
};

export async function api(caminho, opcoes = {}) {
  const cabecalhos = { 'Content-Type': 'application/json', ...(opcoes.headers || {}) };
  const t = token.get();
  if (t) cabecalhos.Authorization = `Bearer ${t}`;

  const resp = await fetch(`/api${caminho}`, {
    ...opcoes,
    headers: cabecalhos,
    body: opcoes.body ? JSON.stringify(opcoes.body) : undefined
  });

  if (resp.status === 401 && !caminho.startsWith('/auth/login')) {
    token.limpar();
    if (!location.pathname.startsWith('/confirmar')) location.href = '/login';
    throw new Error('Sessão expirada');
  }

  const texto = await resp.text();
  const dados = texto ? JSON.parse(texto) : null;
  if (!resp.ok) {
    /*
     * RF002 - o servidor avisa que a troca de senha está pendente.
     *
     * Acontece quando a tela e o servidor discordam sobre o estado da conta:
     * o caso real é o Administrador redefinir a senha de alguém que está com
     * o sistema aberto. A sessão continua válida, mas toda ação passa a ser
     * recusada, e sem este aviso a pessoa veria "acesso negado" em tudo o que
     * tentasse, sem nada indicando o motivo.
     *
     * O evento é a forma de avisar o contexto de autenticação sem que este
     * arquivo precise conhecê-lo — api.js é importado por todas as telas, e
     * importar o contexto aqui criaria um ciclo.
     */
    if (resp.status === 403 && dados?.trocar_senha) {
      window.dispatchEvent(new CustomEvent('jabcar:trocar-senha'));
    }
    /* O detalhe só vem em erro inesperado (500) e diz o que realmente falhou. */
    const mensagem = dados?.erro || `Erro ${resp.status}`;
    const erro = new Error(dados?.detalhe ? `${mensagem} — ${dados.detalhe}` : mensagem);
    erro.status = resp.status;
    erro.dados = dados;
    throw erro;
  }
  return dados;
}

export const get = (c) => api(c);
export const post = (c, body) => api(c, { method: 'POST', body });
export const put = (c, body) => api(c, { method: 'PUT', body });
export const del = (c, body) => api(c, { method: 'DELETE', body });

/* ---------- utilitários de formatação ---------- */
export const fmtData = (v) => {
  if (!v) return '-';
  const d = new Date(String(v).length <= 10 ? `${v}T00:00:00` : v);
  return isNaN(d) ? v : d.toLocaleDateString('pt-BR');
};
export const fmtDataHora = (v) => {
  if (!v) return '-';
  const d = new Date(String(v).includes('T') ? v : String(v).replace(' ', 'T'));
  return isNaN(d) ? v : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export const fmtMoeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtNum = (v, casas = 0) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
export const rotulo = (s) => String(s || '').replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const classeSelo = (s) => String(s || 'neutro').toLowerCase();

/**
 * Soma um campo numérico de uma lista vinda da API.
 *
 * As colunas DECIMAL do MySQL chegam como texto ("3100.00"), e somar texto
 * com o operador + concatena em vez de adicionar: sete manutenções viravam
 * "03100.001420.00..." e, ao formatar, davam R$ 0,00 na tela. O total
 * aparecia zerado ao lado dos valores individuais corretos, que é o jeito
 * mais discreto de um número errado passar despercebido.
 */
export const somar = (lista, campo) =>
  (lista || []).reduce((soma, item) => soma + (Number(item?.[campo]) || 0), 0);

/**
 * RF049 - posição do aparelho no momento de confirmar a etapa da viagem.
 *
 * Nunca rejeita: o motorista pode ter negado a permissão, estar sem sinal ou
 * usar um navegador sem suporte, e nenhuma dessas situações pode impedir o
 * registro da chegada ou do início da viagem. Quando a posição não vem, o
 * motivo volta no lugar dela e é isso que fica gravado, de modo que a
 * ausência apareça explicada no histórico.
 *
 * O tempo de espera é curto de propósito: parado na garagem, esperando o GPS
 * fixar, o motorista desiste e a confirmação atrasa.
 */
export function posicaoAtual(esperaMs = 8000) {
  if (!navigator.geolocation) {
    return Promise.resolve('indisponível: navegador sem suporte a localização');
  }

  return new Promise((resolve) => {
    const motivos = {
      1: 'não informada: permissão negada pelo motorista',
      2: 'indisponível: sem sinal de localização',
      3: 'indisponível: tempo de espera esgotado'
    };
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        latitude: coords.latitude,
        longitude: coords.longitude,
        precisao: coords.accuracy
      }),
      (erro) => resolve(motivos[erro?.code] || 'indisponível'),
      { enableHighAccuracy: true, timeout: esperaMs, maximumAge: 30000 }
    );
  });
}

/** Mostra a posição gravada de forma legível, ou o motivo da ausência. */
export function descreverLocal(valor) {
  if (!valor) return 'não registrada';
  const partes = String(valor).split(',');
  const lat = Number(partes[0]);
  const lon = Number(partes[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return valor;

  const precisao = Number(partes[2]);
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}`
    + (Number.isFinite(precisao) ? ` (±${Math.round(precisao)} m)` : '');
}

/**
 * RF014 - resume a indisponibilidade do motorista para mostrar na escala.
 *
 * A regra que vale é a do servidor; isto existe para que quem escala veja o
 * impedimento antes de tentar salvar.
 */
export function situacaoMotorista(m, dataSaida) {
  if (!m) return null;
  const dia = String(dataSaida || '').slice(0, 10);

  /* Mesma precedência do servidor: havendo período declarado, é ele que vale. */
  const temPeriodo = Boolean(m.indisponivel_de || m.indisponivel_ate);
  if (Number(m.disponivel) === 0 && !temPeriodo) return 'indisponível';

  if (temPeriodo) {
    const de = String(m.indisponivel_de || '0001-01-01').slice(0, 10);
    const ate = String(m.indisponivel_ate || '9999-12-31').slice(0, 10);
    if (!dia) return `indisponível de ${fmtData(de)} a ${fmtData(ate)}`;
    if (de <= dia && ate >= dia) return `indisponível até ${fmtData(ate)}`;
  }
  if (dia && m.validade_cnh && m.validade_cnh < dia) return `CNH vence em ${fmtData(m.validade_cnh)}`;
  return null;
}

/**
 * RF015 - resume a indisponibilidade do veículo para mostrar na reserva.
 *
 * Assim como no motorista, a regra que vale é a do servidor; isto serve para
 * quem reserva enxergar o impedimento antes de tentar salvar.
 */
export function situacaoVeiculo(v, dataSaida) {
  if (!v) return null;
  const dia = String(dataSaida || '').slice(0, 10);
  if (Number(v.ativo) === 0) return 'inativo';
  if (v.situacao && v.situacao !== 'DISPONIVEL') return rotuloStatus(v.situacao).toLowerCase();
  if (v.indisponivel_de || v.indisponivel_ate) {
    const de = v.indisponivel_de || '0001-01-01';
    const ate = v.indisponivel_ate || '9999-12-31';
    if (!dia) return `indisponível de ${fmtData(de)} a ${fmtData(ate)}`;
    if (de <= dia && ate >= dia) return `indisponível até ${fmtData(ate)}`;
  }
  return null;
}
