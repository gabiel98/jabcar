/**
 * RF030 - busca de endereços para os campos de local.
 *
 * Origem, destino, ponto de embarque e os trechos da viagem eram texto
 * livre. Isso produz o mesmo lugar escrito de cinco formas — "Campus
 * Cauamé", "campus cauame", "UFRR Cauamé", "Cauamé" — e o relatório de
 * movimentação passa a contar cinco destinos onde há um. Para quem preenche,
 * também é pior: ninguém sabe de cabeça o nome oficial de uma unidade ou o
 * CEP de um endereço no interior.
 *
 * A busca usa o Photon, serviço gratuito e sem cadastro mantido pela Komoot
 * sobre os dados do OpenStreetMap. A escolha entre ele e o Nominatim, que é
 * o buscador oficial do OSM, não é indiferente: a política de uso do
 * Nominatim desencoraja explicitamente a busca a cada tecla, que é
 * exatamente o que um autocompletar faz. O Photon foi construído para esse
 * caso. Os dados são os mesmos, porque a base é a mesma.
 *
 * A consulta passa pelo servidor, e não direto do navegador, por três
 * razões: o cache fica compartilhado entre todos os usuários, de modo que
 * "Campus" digitado por dez pessoas é uma chamada e não dez; o cabeçalho de
 * identificação exigido pela política é enviado de forma confiável; e o
 * endereço de quem usa o sistema não é exposto a um terceiro.
 *
 * Quando o serviço não responde, a busca devolve lista vazia em vez de erro.
 * O campo continua aceitando texto digitado à mão — o autocompletar é
 * conveniência, e perder conveniência não pode impedir o registro de uma
 * viagem.
 */

import { ambiente } from '../config/ambiente.js';


const BASE = 'https://photon.komoot.io/api';
const TEMPO_CACHE = 24 * 60 * 60 * 1000;  // 24 horas
const TEMPO_LIMITE = 5000;                // 5 segundos
const MAX_CACHE = 500;

/*
 * Centro de Boa Vista, usado para priorizar resultados próximos.
 *
 * Sem isso, "Centro" devolve o centro de São Paulo antes do centro de Boa
 * Vista, porque o serviço ordena por relevância global. A frota atende uma
 * instituição em Roraima, e o destino típico está a dezenas de quilômetros,
 * não a milhares.
 *
 * É uma preferência, não um limite: endereços distantes continuam
 * aparecendo, porque viagem interestadual existe e precisa ser registrável.
 */
const CENTRO = { lat: 2.8235, lon: -60.6758 };

const cache = new Map();

function doCache(chave) {
  const guardado = cache.get(chave);
  if (!guardado) return null;
  if (Date.now() - guardado.em > TEMPO_CACHE) { cache.delete(chave); return null; }
  return guardado.dados;
}

function guardar(chave, dados) {
  /*
   * O cache tem teto. Sem ele, um processo longo acumularia uma entrada por
   * busca distinta já feita — e como a chave inclui o texto digitado, cada
   * prefixo de cada palavra vira uma entrada. O descarte é do mais antigo,
   * que é o primeiro da ordem de inserção do Map.
   */
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(chave, { em: Date.now(), dados });
}

/**
 * Monta o texto de uma linha do resultado.
 *
 * O serviço devolve os campos separados, e a interface precisa de uma linha
 * só. A ordem vai do específico ao geral — nome, rua, bairro, cidade, estado
 * — porque é assim que se diz um endereço em voz alta, e é o começo da
 * linha que a pessoa lê antes de escolher.
 *
 * Campos repetidos são removidos: no interior é comum o nome do lugar ser
 * igual ao do bairro, e "Cauamé, Cauamé, Boa Vista" não ajuda ninguém.
 */
function montarTexto(p) {
  const partes = [
    p.name,
    [p.street, p.housenumber].filter(Boolean).join(', ') || null,
    p.district,
    p.city || p.county,
    p.state
  ].filter(Boolean);

  const vistos = new Set();
  const unicas = partes.filter((x) => {
    const chave = String(x).toLowerCase().trim();
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
  return unicas.join(' - ');
}

export const Lugares = {
  /**
   * Busca lugares por texto.
   *
   * @returns lista de { texto, latitude, longitude, tipo }, possivelmente vazia
   */
  async buscar(termo, limite = 6) {
    const consulta = String(termo || '').trim();
    /*
     * Menos de três caracteres não é busca, é o começo de uma palavra. O
     * corte evita chamar o serviço a cada letra inicial e devolver resultado
     * aleatório que só atrapalha quem ainda está escrevendo.
     */
    if (consulta.length < 3) return [];

    const chave = `${consulta.toLowerCase()}|${limite}`;
    const guardado = doCache(chave);
    if (guardado) return guardado;

    /*
     * Sem o parâmetro de idioma, e isso não é esquecimento.
     *
     * A primeira versão enviava lang=pt, que parecia o certo para um sistema
     * em português. O Photon aceita apenas um conjunto fechado de idiomas —
     * inglês, alemão, francês e italiano — e recusa os demais com HTTP 400.
     * Como a função devolve lista vazia quando a resposta não é ok, para não
     * transformar falha de serviço externo em alerta na tela de cadastro, o
     * resultado era uma busca que nunca achava nada e nunca dizia por quê.
     *
     * Sem o parâmetro, o serviço responde no idioma local de cada lugar, que
     * para endereços brasileiros já é o português.
     */
    const url = `${BASE}/?q=${encodeURIComponent(consulta)}&limit=${limite}`
      + `&lat=${CENTRO.lat}&lon=${CENTRO.lon}`;

    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), TEMPO_LIMITE);
    try {
      const resposta = await fetch(url, {
        signal: controle.signal,
        headers: {
          /*
           * A política de uso pede que a aplicação se identifique. Um
           * cliente anônimo pode ser bloqueado sem aviso, e a falha
           * apareceria como "o autocompletar parou de funcionar".
           */
          'User-Agent': `JabCar/1.0 (TCC UFRR; ${ambiente.urlApp})`,
          Accept: 'application/json'
        }
      });
      if (!resposta.ok) {
        /*
         * O status vai para o console do servidor antes de a lista vazia ser
         * devolvida. Sem isso, um erro de parâmetro na chamada fica
         * indistinguível de "não há resultado para este texto" — foi
         * exatamente o que aconteceu com o lang=pt, e custou uma rodada
         * inteira de diagnóstico procurando bloqueio de rede que não existia.
         */
        console.warn(`[Lugares] o serviço respondeu HTTP ${resposta.status} para "${consulta}"`);
        return [];
      }

      const dados = await resposta.json();
      const lista = (dados.features || [])
        .map((f) => ({
          texto: montarTexto(f.properties || {}),
          latitude: f.geometry?.coordinates?.[1] ?? null,
          longitude: f.geometry?.coordinates?.[0] ?? null,
          tipo: f.properties?.osm_value || f.properties?.type || null
        }))
        .filter((x) => x.texto);

      guardar(chave, lista);
      return lista;
    } catch {
      /*
       * Sem internet, tempo esgotado ou serviço fora: lista vazia.
       *
       * Devolver erro faria a interface mostrar um alerta vermelho sobre um
       * recurso acessório, enquanto o campo continua perfeitamente
       * utilizável à mão. O silêncio aqui é a escolha certa, e a interface
       * informa que a busca não respondeu sem bloquear nada.
       */
      return [];
    } finally {
      clearTimeout(relogio);
    }
  }
};
