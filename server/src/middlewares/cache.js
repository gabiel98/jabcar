/**
 * RNF001 - cache de leitura para as rotas pesadas.
 *
 * O critério do requisito pede "implementação de caching para endpoints de
 * leitura pesada". Pesada aqui são os relatórios: cada um agrega meses de
 * viagens, abastecimentos e manutenções, com somas e agrupamentos que o banco
 * refaz do zero a cada abertura da tela — e a tela de relatórios é usada em
 * sequência, trocando um filtro de cada vez, o que repete a mesma consulta
 * pesada várias vezes em poucos minutos.
 *
 * O que NÃO é cacheado, e por quê: as rotas de solicitações, viagens e frota
 * ficam de fora. Elas são leves, e são justamente as que a Coordenação
 * precisa ver atualizadas no instante em que alguém decide uma solicitação.
 * Cache ali trocaria um ganho imperceptível por risco de decisão sobre dado
 * velho.
 */

/*
 * Trinta segundos.
 *
 * O número sai do uso, e não de uma convenção. Quem abre relatórios troca
 * filtros em sequência, e trinta segundos cobrem essa sessão de trabalho sem
 * que um lançamento feito agora demore a aparecer. Valores maiores
 * aumentariam a taxa de acerto e tornariam visível o atraso; menores não
 * sobreviveriam à troca de filtro, que é o caso que se quer atender.
 */
const VALIDADE_MS = 30 * 1000;

/*
 * Teto de entradas.
 *
 * Cada combinação de rota, filtros e perfil gera uma chave. Sem teto, um
 * processo longo acumularia uma entrada por combinação já consultada, e a
 * memória cresceria sem limite — o cache passaria a ser um vazamento com
 * nome melhor.
 */
const MAXIMO = 200;

const entradas = new Map();

let acertos = 0;
let faltas = 0;
let invalidacoes = 0;

/*
 * A chave inclui o perfil e o usuário.
 *
 * Dois usuários com perfis diferentes podem chamar a mesma rota com os mesmos
 * filtros e receber conteúdos distintos, porque parte dos relatórios respeita
 * o escopo de quem pergunta. Uma chave que ignorasse isso entregaria a um
 * perfil a resposta montada para outro — que é vazamento de dado, e não
 * desatualização.
 */
const chaveDe = (req) =>
  `${req.method} ${req.originalUrl} | ${req.usuario?.perfil || 'anonimo'} | ${req.usuario?.id || 0}`;

/**
 * Middleware de cache para rotas de leitura.
 *
 * Intercepta res.json: a primeira resposta é guardada, e as seguintes saem da
 * memória enquanto estiverem dentro da validade. A interceptação é o que
 * permite ligar o cache sem alterar nenhum controller.
 */
export function cacheDeLeitura(validadeMs = VALIDADE_MS) {
  return (req, res, proximo) => {
    /* Só leitura. Um GET com efeito colateral seria outro problema, maior. */
    if (req.method !== 'GET') return proximo();

    const chave = chaveDe(req);
    const guardado = entradas.get(chave);

    if (guardado && Date.now() - guardado.em < validadeMs) {
      acertos += 1;
      /*
       * O cabeçalho declara a origem da resposta.
       *
       * Sem ele, não há como distinguir resposta rápida por cache de resposta
       * rápida por consulta simples — e é exatamente essa distinção que a
       * verificação do RNF001 precisa medir.
       */
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('X-Cache-Age', String(Math.round((Date.now() - guardado.em) / 1000)));
      return res.json(guardado.corpo);
    }

    faltas += 1;
    res.setHeader('X-Cache', 'MISS');

    const jsonOriginal = res.json.bind(res);
    res.json = (corpo) => {
      /*
       * Só respostas bem-sucedidas entram.
       *
       * Guardar um erro faria o sistema repetir a falha por trinta segundos
       * depois de a causa ter sido resolvida, o que é pior do que não ter
       * cache: a pessoa corrige o problema e a tela continua acusando.
       */
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (entradas.size >= MAXIMO) entradas.delete(entradas.keys().next().value);
        entradas.set(chave, { em: Date.now(), corpo });
      }
      return jsonOriginal(corpo);
    };

    return proximo();
  };
}

/**
 * Descarta o que foi guardado.
 *
 * Chamada quando algo que alimenta os relatórios muda. A invalidação é total,
 * e não seletiva: mapear qual lançamento afeta quais relatórios exigiria
 * manter essa correspondência em dia a cada relatório novo, e um mapeamento
 * esquecido produz dado velho sem aviso. Com trinta segundos de validade, o
 * custo de recalcular tudo é uma consulta a mais — barato o bastante para não
 * valer a complexidade.
 */
export function invalidarCache(motivo = '') {
  if (!entradas.size) return 0;
  const quantas = entradas.size;
  entradas.clear();
  invalidacoes += 1;
  if (process.env.NODE_ENV !== 'production' && motivo) {
    console.log(`  [cache] ${quantas} entrada(s) descartada(s): ${motivo}`);
  }
  return quantas;
}

/** Middleware que invalida depois de uma escrita bem-sucedida. */
export function invalidarAposEscrita(req, res, proximo) {
  if (req.method === 'GET') return proximo();

  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      invalidarCache(`${req.method} ${req.originalUrl}`);
    }
  });
  return proximo();
}

/** Números do cache, para a verificação do RNF001 e para a tela de diagnóstico. */
export const estadoDoCache = () => ({
  entradas: entradas.size,
  maximo: MAXIMO,
  validade_s: VALIDADE_MS / 1000,
  acertos,
  faltas,
  invalidacoes,
  taxa_acerto: acertos + faltas ? Number((acertos / (acertos + faltas) * 100).toFixed(1)) : 0
});

/** Zera os contadores, para que uma medição não herde a anterior. */
export function zerarContadores() {
  acertos = 0; faltas = 0; invalidacoes = 0;
}
