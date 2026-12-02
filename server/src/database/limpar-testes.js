/**
 * Remove do banco os registros criados durante os testes.
 *
 * Os testes de regra de negócio precisam gravar de verdade: uma viagem só
 * recusa o conflito de horário se existir outra viagem ocupando o veículo, e
 * uma taxa só recusa a baixa sem comprovante se a taxa existir. O efeito
 * colateral é que a base de demonstração fica com registros que não contam
 * nenhuma história — "RETESTE conflito", "Motorista Teste" — e que atrapalham
 * tanto a apresentação quanto as telas de relatório.
 *
 * A seleção é feita pelo texto do próprio registro, e não por faixa de id,
 * porque os ids dos dados de demonstração e dos de teste se intercalam. Os
 * prefixos abaixo são os que foram usados nos testes; nenhum deles aparece
 * nos dados de demonstração.
 *
 * O script é repetível: rodar duas vezes não remove nada além da primeira vez.
 *
 * O contador de protocolo não é recuado junto, e isso é proposital. Número
 * de protocolo não se reaproveita: se as solicitações 0045 a 0070 foram de
 * teste e o contador voltasse para 0044, os próximos pedidos reais
 * receberiam números que já apareceram em tela, em notificação e na trilha
 * de auditoria. Fica uma lacuna na sequência, que é o comportamento correto
 * e o mesmo de qualquer protocolo administrativo quando um registro é
 * cancelado.
 *
 * Uso: npm run limpar-testes
 */

import 'dotenv/config';
import { pool, consultar, executar } from '../config/banco.js';


/* Marcas que identificam um registro de teste em colunas de texto livre. */
const MARCAS = [
  'RETESTE', 'TESTE RF', 'REV RF', 'RNF005', 'Motorista Teste', 'Teste automatizado',
  'Passageiro Teste',
  /*
   * Marcas dos blocos 3 e 4 da verificação dos requisitos não funcionais.
   *
   * O teste de usabilidade (RNF003) cria uma solicitação para contar as ações
   * do fluxo, e o de escalabilidade (RNF012) cria até mil para medir a vazão
   * de escrita. Nenhum dos dois poderia simular: o limite de três ações só se
   * confirma se o envio chegar ao fim, e a vazão de criação é exatamente o que
   * o requisito manda medir. Em troca, os registros entram na base marcados, e
   * saem por aqui.
   */
  'CARGA RNF012', 'RNF003'
];

const condicao = (coluna) => MARCAS.map(() => `${coluna} LIKE ?`).join(' OR ');
const valores = () => MARCAS.map((m) => `%${m}%`);

/**
 * Tabelas varridas, na ordem em que podem ser apagadas.
 *
 * As filhas vêm antes das mães. Onde existe ON DELETE CASCADE a ordem não
 * importaria, mas deixá-la explícita evita depender do que foi declarado no
 * schema de cada tabela.
 */
const VARREDURA = [
  { tabela: 'trechos_viagem', coluna: 'destino' },
  { tabela: 'ocorrencias', coluna: 'descricao' },
  { tabela: 'multas', coluna: 'descricao' },
  { tabela: 'taxas', coluna: 'descricao' },
  { tabela: 'abastecimentos', coluna: 'observacao' },
  { tabela: 'manutencoes', coluna: 'descricao' },
  { tabela: 'solicitacoes', coluna: 'destino' },
  { tabela: 'cadastros_auxiliares', coluna: 'valor' },
  { tabela: 'notificacoes', coluna: 'titulo' },
  { tabela: 'notificacoes', coluna: 'mensagem' }
];

async function tabelaExiste(nome) {
  const linhas = await consultar(
    `SELECT 1 FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name = ?`, [nome]);
  return linhas.length > 0;
}

async function colunaExiste(tabela, coluna) {
  const linhas = await consultar(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
    [tabela, coluna]);
  return linhas.length > 0;
}

async function limpar() {
  const resumo = [];

  /*
   * As viagens saem primeiro, com os filhos que dependem delas.
   *
   * A viagem de teste não é apagada apenas por ela: deixar os trechos e as
   * ocorrências órfãos quebraria os relatórios de quilometragem.
   */
  const viagens = await consultar(
    `SELECT id, destino FROM viagens WHERE ${condicao('destino')}`, valores());

  for (const viagem of viagens) {
    await executar('DELETE FROM trechos_viagem WHERE viagem_id = ?', [viagem.id]);
    await executar('DELETE FROM ocorrencias WHERE viagem_id = ?', [viagem.id]);
    await executar('DELETE FROM viagens WHERE id = ?', [viagem.id]);
    resumo.push(`viagem #${viagem.id} (${viagem.destino})`);
  }

  /*
   * A viagem agendada a partir de uma solicitação de teste também sai.
   *
   * Ela pode ter um destino comum, sem nenhuma marca, e sobreviveria à
   * varredura por texto — mas apontaria para uma solicitação que deixou de
   * existir, e a exclusão da solicitação falharia por chave estrangeira.
   */
  const vinculadas = await consultar(
    `SELECT v.id, v.destino FROM viagens v
       JOIN solicitacoes s ON s.id = v.solicitacao_id
      WHERE ${condicao('s.destino')}`, valores());

  for (const viagem of vinculadas) {
    await executar('DELETE FROM trechos_viagem WHERE viagem_id = ?', [viagem.id]);
    await executar('DELETE FROM ocorrencias WHERE viagem_id = ?', [viagem.id]);
    await executar('DELETE FROM viagens WHERE id = ?', [viagem.id]);
    resumo.push(`viagem #${viagem.id} (${viagem.destino}), de solicitação de teste`);
  }

  for (const { tabela, coluna } of VARREDURA) {
    if (!(await tabelaExiste(tabela))) continue;
    if (!(await colunaExiste(tabela, coluna))) continue;

    const resultado = await executar(
      `DELETE FROM ${tabela} WHERE ${condicao(coluna)}`, valores());
    if (resultado.affectedRows) {
      resumo.push(`${resultado.affectedRows} em ${tabela} (por ${coluna})`);
    }
  }

  /*
   * Trechos que perderam a viagem.
   *
   * Mesmo apagando os filhos antes da mãe, um banco sem a chave estrangeira
   * em cascata acumula trechos órfãos de execuções anteriores. Eles não ficam
   * invisíveis: o id da viagem apagada volta a ser usado e o trecho antigo
   * reaparece dentro de uma viagem nova.
   */
  const soltos = await executar(
    `DELETE t FROM trechos_viagem t
      LEFT JOIN viagens v ON v.id = t.viagem_id
      WHERE v.id IS NULL`);
  if (soltos.affectedRows) {
    resumo.push(`${soltos.affectedRows} trecho(s) sem viagem`);
  }

  /* Regras criadas por engano em testes de chave inexistente. */
  if (await tabelaExiste('regras')) {
    const lixo = await consultar(
      "SELECT id, chave FROM regras WHERE chave LIKE '%teste%' OR chave LIKE '%nao_existe%'");
    for (const regra of lixo) {
      await executar('DELETE FROM regras_historico WHERE regra_id = ?', [regra.id]);
      await executar('DELETE FROM regras WHERE id = ?', [regra.id]);
      resumo.push(`regra "${regra.chave}"`);
    }
  }

  /* O histórico de regras guarda o motivo digitado no teste. */
  if (await tabelaExiste('regras_historico')) {
    const resultado = await executar(
      `DELETE FROM regras_historico WHERE ${condicao('motivo')}`, valores());
    if (resultado.affectedRows) {
      resumo.push(`${resultado.affectedRows} em regras_historico`);
    }
  }

  return resumo;
}

try {
  const resumo = await limpar();
  if (!resumo.length) {
    console.log('Nenhum registro de teste encontrado. O banco já está limpo.');
  } else {
    console.log('Registros de teste removidos:');
    for (const linha of resumo) console.log(`  - ${linha}`);
  }
} catch (erro) {
  console.error('Falha ao limpar os registros de teste:', erro.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
