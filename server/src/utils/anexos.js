import { erroValidacao } from './ErroApp.js';

/**
 * RF019 / RF029 / RF044 - validação dos anexos que chegam do navegador.
 *
 * A interface manda um JSON com a lista de arquivos já em data URL. Aqui a
 * lista é conferida antes de ir para o banco: tipo permitido, tamanho de cada
 * arquivo e tamanho somado. A checagem do navegador é conveniência; esta é a
 * que vale, porque a API pode ser chamada direto.
 */

const TIPOS_ACEITOS = [/^image\//, /^application\/pdf$/];

/*
 * Como os arquivos ficam na própria linha da tabela, o INSERT inteiro precisa
 * caber no max_allowed_packet do MySQL — 1 MB na instalação padrão, o que não
 * segura nem uma foto com um PDF. A migração eleva esse valor para 32 MB; os
 * limites abaixo ficam bem embaixo disso, de propósito, para o registro não
 * crescer sem controle e para o envio continuar funcionando mesmo em um banco
 * que não tenha passado pela migração recente.
 */
const MAXIMO_ARQUIVO = 1 * 1024 * 1024;
const MAXIMO_TOTAL = 2 * 1024 * 1024;
const MAXIMO_ARQUIVOS = 10;

const emMB = (bytes) => `${(bytes / 1024 / 1024).toFixed(0)} MB`;

/**
 * Devolve o JSON pronto para gravar, ou null quando não há anexo.
 * @param {string|Array|null} bruto conteúdo recebido no corpo da requisição
 */
export function validarAnexos(bruto) {
  if (bruto === undefined || bruto === null || bruto === '') return null;

  let lista = bruto;
  if (typeof bruto === 'string') {
    /* Cadastros antigos guardavam uma única data URL solta. */
    if (bruto.startsWith('data:')) {
      lista = [{ nome: 'anexo', tipo: bruto.slice(5, bruto.indexOf(';')), dados: bruto }];
    } else {
      try { lista = JSON.parse(bruto); } catch { throw erroValidacao('Lista de anexos inválida'); }
    }
  }
  if (!Array.isArray(lista)) throw erroValidacao('Lista de anexos inválida');
  if (!lista.length) return null;
  if (lista.length > MAXIMO_ARQUIVOS) {
    throw erroValidacao(`No máximo ${MAXIMO_ARQUIVOS} anexos por registro`);
  }

  let total = 0;
  const limpos = lista.map((item, i) => {
    const posicao = `Anexo ${i + 1}`;
    if (!item || typeof item.dados !== 'string' || !item.dados.startsWith('data:')) {
      throw erroValidacao(`${posicao}: conteúdo inválido`);
    }
    const tipo = String(item.tipo || item.dados.slice(5, item.dados.indexOf(';')));
    if (!TIPOS_ACEITOS.some((padrao) => padrao.test(tipo))) {
      throw erroValidacao(`${posicao}: só são aceitas imagens e PDF`);
    }
    const tamanho = Math.round(item.dados.length * 0.75);
    if (tamanho > MAXIMO_ARQUIVO) {
      throw erroValidacao(`${posicao}: cada arquivo pode ter até ${emMB(MAXIMO_ARQUIVO)}`);
    }
    total += tamanho;
    return {
      nome: String(item.nome || `anexo-${i + 1}`).slice(0, 120),
      tipo,
      tamanho,
      dados: item.dados
    };
  });

  if (total > MAXIMO_TOTAL) {
    throw erroValidacao(`Os anexos somam mais de ${emMB(MAXIMO_TOTAL)}`);
  }
  return JSON.stringify(limpos);
}
