import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar } from '../config/banco.js';
import { cifrar, hashBusca, decifrarCampos, decifrarLista } from '../utils/cripto.js';

/** Model: solicitações de veículo e seus agregados (passageiros e histórico). */
/*
 * Ordenações aceitas, em tabela fechada.
 *
 * O valor vem da URL e entra direto no SQL, onde parâmetro não funciona: o
 * banco não aceita o nome da coluna como interrogação. Montar a cláusula com
 * o texto recebido seria injeção pela porta da frente — por isso a chave é
 * usada só para escolher dentro desta lista, e o que não estiver aqui cai no
 * padrão em vez de virar SQL.
 *
 * O padrão é por data de registro, da mais recente para a mais antiga,
 * porque a pergunta mais frequente de quem abre a tela é "o que entrou
 * agora". O desempate é pelo id para que a ordem seja estável entre páginas:
 * sem ele, duas solicitações registradas no mesmo segundo podem trocar de
 * lugar entre uma página e outra, e uma delas some da listagem.
 */
const ORDENACOES = {
  recentes: 's.criado_em DESC, s.id DESC',
  antigas: 's.criado_em ASC, s.id ASC',
  saida_proxima: 's.data_saida ASC, s.id ASC',
  saida_distante: 's.data_saida DESC, s.id DESC'
};

class SolicitacaoModel extends ModeloBase {
  constructor() {
    super('solicitacoes',
      ['numero', 'solicitante_id', 'data_saida', 'data_retorno', 'origem', 'destino',
       'finalidade', 'justificativa', 'qtd_passageiros', 'anexo', 'status'],
      'data_saida DESC');
  }

  /** Gera o próximo número sequencial do ano corrente (SOL-AAAA-NNNN). */
  /**
   * RF044 - número de protocolo da solicitação, no formato 0001/2026.
   *
   * É a forma como ofícios e processos são numerados no serviço público
   * brasileiro, e foi adotada para que o número dito ao telefone — "o
   * protocolo é dezessete barra vinte e seis" — seja o mesmo que aparece na
   * tela. A sequência reinicia a cada ano, como nos protocolos em papel.
   *
   * A contagem usa o maior número do ano, e não a quantidade de registros.
   * Contar linhas parece equivalente e não é: basta uma exclusão para o
   * número seguinte repetir um já usado, e duas solicitações criadas no
   * mesmo instante receberiam o mesmo valor.
   */
  /**
   * Próximo número de protocolo, no formato 0017/2026.
   *
   * A sequência é incrementada pelo banco, numa instrução só, e não lida e
   * somada aqui. A diferença importa sob concorrência: a versão anterior
   * fazia SELECT MAX(numero) + 1 e gravava no INSERT seguinte, deixando uma
   * janela entre a leitura e a gravação. Duas pessoas enviando ao mesmo
   * tempo liam o mesmo máximo, tentavam gravar o mesmo protocolo, e como a
   * coluna é UNIQUE uma das duas recebia erro e perdia o pedido preenchido.
   *
   * O teste de carga do RNF012 mediu o tamanho do problema: de 100
   * solicitações enviadas por 20 usuários simultâneos, 83 falharam. Em uso
   * manual isso quase nunca aparece, porque a janela dura milissegundos —
   * e é exatamente por isso que só um teste de concorrência o encontra.
   *
   * O LAST_INSERT_ID com argumento é o modo que o MySQL oferece para usar
   * uma linha como sequência: ele guarda o valor na conexão e devolve no
   * insertId do próprio comando, de modo que não é preciso um SELECT depois
   * — um SELECT separado poderia cair em outra conexão do pool e trazer o
   * número de outra pessoa, recriando o defeito que se quer corrigir.
   */
  async proximoNumero() {
    const ano = new Date().getFullYear();
    const r = await executar(
      `INSERT INTO contadores_protocolo (ano, ultimo) VALUES (?, LAST_INSERT_ID(1))
       ON DUPLICATE KEY UPDATE ultimo = LAST_INSERT_ID(ultimo + 1)`, [ano]);
    return `${String(r.insertId).padStart(4, '0')}/${ano}`;
  }

  /**
   * Listagem com filtros combinados e paginação.
   *
   * A busca livre procura no número da solicitação, no destino, na finalidade
   * e no nome do solicitante — os campos pelos quais a Coordenação costuma
   * procurar quando alguém liga perguntando pelo pedido.
   *
   * @returns { registros, total, pagina, paginas, por_pagina }
   */
  async listarDetalhado({
    solicitanteId, status, de, ate, busca, ordem, pagina = 1, porPagina = 20
  } = {}) {
    const condicoes = [];
    const valores = [];
    if (solicitanteId) { condicoes.push('s.solicitante_id = ?'); valores.push(solicitanteId); }
    if (status) { condicoes.push('s.status = ?'); valores.push(status); }
    if (de) { condicoes.push('DATE(s.data_saida) >= ?'); valores.push(de); }
    if (ate) { condicoes.push('DATE(s.data_saida) <= ?'); valores.push(ate); }
    if (busca) {
      condicoes.push('(s.numero LIKE ? OR s.destino LIKE ? OR s.finalidade LIKE ? OR u.nome LIKE ?)');
      const termo = `%${busca}%`;
      valores.push(termo, termo, termo, termo);
    }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';

    const tamanho = Math.min(Math.max(Number(porPagina) || 20, 1), 200);
    const contagem = await consultarUm(
      `SELECT COUNT(*) AS total FROM solicitacoes s JOIN usuarios u ON u.id = s.solicitante_id ${onde}`,
      valores);
    const total = Number(contagem.total);
    const paginas = Math.max(Math.ceil(total / tamanho), 1);
    const atual = Math.min(Math.max(Number(pagina) || 1, 1), paginas);
    const salto = (atual - 1) * tamanho;

    /*
     * A viagem vem por subconsulta, e não por LEFT JOIN: uma solicitação pode
     * ter mais de uma viagem ao longo do tempo (a primeira cancelada e outra
     * remarcada), e o JOIN repetia a solicitação uma vez por viagem. Vale a
     * viagem mais recente que não foi cancelada; não havendo, a última.
     */
    const registros = await consultar(
      `SELECT s.*, u.nome AS solicitante_nome, u.email AS solicitante_email,
              (SELECT COUNT(*) FROM passageiros WHERE solicitacao_id = s.id) AS total_passageiros,
              (SELECT COUNT(*) FROM passageiros WHERE solicitacao_id = s.id AND confirmado = 1) AS passageiros_confirmados,
              (SELECT v.id FROM viagens v WHERE v.solicitacao_id = s.id
                ORDER BY (v.status = 'CANCELADA'), v.id DESC LIMIT 1) AS viagem_id,
              (SELECT v.status FROM viagens v WHERE v.solicitacao_id = s.id
                ORDER BY (v.status = 'CANCELADA'), v.id DESC LIMIT 1) AS viagem_status
         FROM solicitacoes s
         JOIN usuarios u ON u.id = s.solicitante_id
         ${onde}
        ORDER BY ${ORDENACOES[ordem] || ORDENACOES.recentes}
        LIMIT ${tamanho} OFFSET ${salto}`, valores);
    return { registros, total, pagina: atual, paginas, por_pagina: tamanho };
  }

  /**
   * Opções e contagens para os filtros da tela.
   *
   * As contagens por situação vêm daqui, e não da lista exibida, porque com
   * paginação a tela só conhece a página atual. O escopo acompanha o do
   * usuário: o solicitante conta apenas os próprios pedidos.
   */
  async opcoesDeFiltro(solicitanteId = null) {
    const onde = solicitanteId ? 'WHERE s.solicitante_id = ?' : '';
    const valores = solicitanteId ? [solicitanteId] : [];
    const [solicitantes, contagens, total] = await Promise.all([
      consultar(`SELECT DISTINCT u.id, u.nome FROM solicitacoes s
                   JOIN usuarios u ON u.id = s.solicitante_id ORDER BY u.nome`),
      consultar(`SELECT s.status, COUNT(*) AS total FROM solicitacoes s ${onde} GROUP BY s.status`, valores),
      consultarUm(`SELECT COUNT(*) AS total FROM solicitacoes s ${onde}`, valores)
    ]);
    return {
      solicitantes,
      contagens: Object.fromEntries(contagens.map((l) => [l.status, Number(l.total)])),
      total: Number(total.total)
    };
  }

  async buscarCompleta(id) {
    const solicitacao = await consultarUm(
      `SELECT s.*, u.nome AS solicitante_nome, u.email AS solicitante_email,
              u.telefone AS solicitante_telefone, d.nome AS decisor_nome
         FROM solicitacoes s
         JOIN usuarios u ON u.id = s.solicitante_id
         LEFT JOIN usuarios d ON d.id = s.decidido_por
        WHERE s.id = ?`, [id]);
    if (!solicitacao) return null;

    const [passageiros, historico, viagem] = await Promise.all([
      this.listarPassageiros(id),
      this.listarHistorico(id),
      consultarUm(
        `SELECT v.*, ve.placa, ve.modelo, m.nome AS motorista_nome
           FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
           JOIN usuarios m ON m.id = v.motorista_id
          WHERE v.solicitacao_id = ?`, [id])
    ]);
    return { ...solicitacao, passageiros, historico, viagem };
  }

  /**
   * RF044 - procura um pedido igual feito há pouco pela mesma pessoa.
   *
   * Duas solicitações idênticas em segundos não são duas viagens: é o mesmo
   * pedido enviado duas vezes, porque a confirmação não ficou clara e a
   * pessoa clicou de novo. O caso apareceu em uso real, com catorze segundos
   * entre uma e outra.
   *
   * A janela é curta de propósito. Pedir o mesmo veículo para o mesmo
   * destino em dias diferentes é rotina — uma visita semanal à mesma
   * secretaria — e recusar isso quebraria o uso legítimo. O que não faz
   * sentido é a repetição imediata.
   */
  async duplicataRecente(solicitanteId, destino, dataSaida, segundos = 120) {
    return consultarUm(
      `SELECT id, numero, criado_em FROM solicitacoes
        WHERE solicitante_id = ?
          AND LOWER(TRIM(destino)) = LOWER(TRIM(?))
          AND data_saida = ?
          AND status NOT IN ('CANCELADA', 'RECUSADA')
          AND criado_em >= DATE_SUB(NOW(), INTERVAL ? SECOND)
        ORDER BY id DESC LIMIT 1`,
      [solicitanteId, destino, dataSaida, segundos]);
  }

  async alterarStatus(id, status) {
    await executar('UPDATE solicitacoes SET status = ? WHERE id = ?', [status, id]);
  }

  async registrarDecisao(id, status, usuarioId, justificativa) {
    await executar(
      `UPDATE solicitacoes
          SET status = ?, decidido_por = ?, decidido_em = NOW(), justificativa_decisao = ?
        WHERE id = ?`, [status, usuarioId, justificativa ?? null, id]);
  }

  async reverterDecisao(id, justificativa) {
    await executar(
      `UPDATE solicitacoes
          SET status = 'PENDENTE', decidido_por = NULL, decidido_em = NULL, justificativa_decisao = ?
        WHERE id = ?`, [justificativa, id]);
  }

  /**
   * RF046 - edição dos dados da solicitação.
   *
   * O anexo é tratado à parte dos demais campos (RF044): só é tocado quando
   * a chave vem no objeto. Entrasse na lista comum, uma edição que mexesse
   * apenas no destino apagaria os documentos já enviados, porque o valor
   * ausente chegaria como nulo.
   */
  async atualizarDados(id, d) {
    const trocaAnexo = Object.prototype.hasOwnProperty.call(d, 'anexo');
    await executar(
      `UPDATE solicitacoes
          SET data_saida = COALESCE(?, data_saida), data_retorno = ?, origem = ?,
              destino = COALESCE(?, destino), finalidade = ?, justificativa = ?,
              qtd_passageiros = COALESCE(?, qtd_passageiros)
              ${trocaAnexo ? ', anexo = ?' : ''}
        WHERE id = ?`,
      [d.data_saida ?? null, d.data_retorno ?? null, d.origem ?? null, d.destino ?? null,
       d.finalidade ?? null, d.justificativa ?? null, d.qtd_passageiros ?? null,
       ...(trocaAnexo ? [d.anexo ?? null] : []), id]);
  }

  // ---------- passageiros ----------

  async listarPassageiros(solicitacaoId) {
    const linhas = await consultar(
      'SELECT * FROM passageiros WHERE solicitacao_id = ?', [solicitacaoId]);
    /* RF061 - o CPF fica cifrado na tabela e volta legível para a gestão. */
    return decifrarLista(linhas, ['cpf']);
  }

  /*
   * RF061 - o CPF entra cifrado, acompanhado da sua impressão digital.
   *
   * O passageiro se identifica pelo CPF ao confirmar presença, e o AES usa um
   * vetor aleatório a cada gravação: o mesmo documento vira um texto cifrado
   * diferente toda vez, e a comparação direta nunca acharia nada. A coluna
   * cpf_hash guarda um HMAC do documento só com dígitos, que é estável e
   * serve para a busca por igualdade sem precisar decifrar a tabela inteira.
   */
  async adicionarPassageiro(solicitacaoId, p) {
    await executar(
      `INSERT INTO passageiros (solicitacao_id, nome, cpf, cpf_hash, telefone, email, necessidades)
       VALUES (?,?,?,?,?,?,?)`,
      [solicitacaoId, p.nome, cifrar(p.cpf), hashBusca(p.cpf),
       p.telefone ?? null, p.email ?? null, p.necessidades ?? null]);
  }

  async removerPassageirosNaoConfirmados(solicitacaoId) {
    await executar('DELETE FROM passageiros WHERE solicitacao_id = ? AND confirmado = 0', [solicitacaoId]);
  }

  /** Localiza o passageiro pela impressão digital do CPF ou pelo nome completo. */
  async localizarPassageiro(solicitacaoId, cpf, nome) {
    const linha = await consultarUm(
      `SELECT * FROM passageiros
        WHERE solicitacao_id = ?
          AND ((cpf_hash IS NOT NULL AND cpf_hash = ?) OR LOWER(nome) = LOWER(?))`,
      [solicitacaoId, hashBusca(cpf), nome]);
    return decifrarCampos(linha, ['cpf']);
  }

  async confirmarPresenca(passageiroId, presenca, ip) {
    await executar(
      'UPDATE passageiros SET confirmado = ?, confirmado_em = NOW(), ip_confirmacao = ? WHERE id = ?',
      [presenca ? 1 : 0, ip, passageiroId]);
  }

  async atualizarContatoPassageiro(passageiroId, { telefone, email, necessidades }) {
    await executar(
      `UPDATE passageiros
          SET telefone = COALESCE(?, telefone), email = COALESCE(?, email),
              necessidades = COALESCE(?, necessidades)
        WHERE id = ?`, [telefone ?? null, email ?? null, necessidades ?? null, passageiroId]);
  }

  // ---------- histórico ----------

  async registrarHistorico(solicitacaoId, usuarioId, acao, detalhes = null) {
    await executar(
      'INSERT INTO solicitacao_historico (solicitacao_id, usuario_id, acao, detalhes) VALUES (?,?,?,?)',
      [solicitacaoId, usuarioId ?? null, acao, detalhes]);
  }

  async listarHistorico(solicitacaoId) {
    return consultar(
      `SELECT h.*, u.nome AS usuario
         FROM solicitacao_historico h LEFT JOIN usuarios u ON u.id = h.usuario_id
        WHERE h.solicitacao_id = ? ORDER BY h.id DESC`, [solicitacaoId]);
  }

  // ---------- indicadores ----------

  async contarPorStatus(status, solicitanteId = null) {
    const condicao = solicitanteId ? 'status = ? AND solicitante_id = ?' : 'status = ?';
    const valores = solicitanteId ? [status, solicitanteId] : [status];
    return this.contar(condicao, valores);
  }

  async recentesDoSolicitante(solicitanteId, limite = 8) {
    return consultar(
      `SELECT id, numero, destino, data_saida, status FROM solicitacoes
        WHERE solicitante_id = ? ORDER BY id DESC LIMIT ?`, [solicitanteId, limite]);
  }

  async pendentesResumo(limite = 10) {
    return consultar(
      `SELECT s.id, s.numero, s.destino, s.data_saida, s.qtd_passageiros, u.nome AS solicitante
         FROM solicitacoes s JOIN usuarios u ON u.id = s.solicitante_id
        WHERE s.status = 'PENDENTE' ORDER BY s.data_saida LIMIT ?`, [limite]);
  }
}

/** Model: lista de passageiros frequentes do solicitante (RF047). */
class PassageiroFrequenteModel extends ModeloBase {
  constructor() {
    super('passageiros_frequentes',
      ['solicitante_id', 'nome', 'cpf', 'telefone', 'email', 'necessidades'], 'nome ASC');
  }

  /*
   * RF061 - a lista reutilizável guarda CPF, e ele também é cifrado.
   *
   * Aqui não há busca por documento: o solicitante escolhe o passageiro pelo
   * nome, na própria tela. Sem consulta por igualdade, não é preciso a
   * impressão digital que os passageiros da viagem usam.
   */
  async criar(dados) {
    return super.criar({ ...dados, cpf: cifrar(dados.cpf) });
  }

  async listar(filtros, ordem) {
    return decifrarLista(await super.listar(filtros, ordem), ['cpf']);
  }

  async buscarPorId(id) {
    return decifrarCampos(await super.buscarPorId(id), ['cpf']);
  }

  async removerDoSolicitante(id, solicitanteId) {
    const { affectedRows } = await executar(
      'DELETE FROM passageiros_frequentes WHERE id = ? AND solicitante_id = ?', [id, solicitanteId]);
    return affectedRows;
  }
}

export const Solicitacao = new SolicitacaoModel();
export const PassageiroFrequente = new PassageiroFrequenteModel();
