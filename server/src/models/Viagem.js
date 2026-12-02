import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar, transacao } from '../config/banco.js';

/**
 * Condição de sobreposição de agenda, compartilhada pela consulta simples e
 * pela versão travada. Fica num lugar só porque as duas precisam responder à
 * mesma pergunta: divergindo, a conferência preventiva da tela diria uma
 * coisa e a gravação faria outra.
 */
const ONDE_CONFLITO =
  `status NOT IN ('CANCELADA','CONCLUIDA')
     AND id <> COALESCE(?, -1)
     AND (veiculo_id = ? OR motorista_id = COALESCE(?, -1))
     AND data_saida <= ?
     AND COALESCE(data_retorno, data_saida) >= ?`;

const parametrosConflito = (veiculoId, motoristaId, inicio, fim, ignorarId) =>
  [ignorarId ?? null, veiculoId, motoristaId || null, fim || inicio, inicio];

/**
 * Campos que a edição de uma viagem agendada pode alterar.
 *
 * Deliberadamente menor que a lista de campos graváveis do model: status,
 * token, aprovação e vínculo com a solicitação mudam por rotas próprias, com
 * as regras de cada uma. Deixá-los passar pela edição permitiria concluir ou
 * aprovar uma viagem pela rota errada, sem as conferências que essas
 * operações exigem.
 */
const CAMPOS_EDITAVEIS = ['veiculo_id', 'motorista_id', 'data_saida', 'data_retorno',
                          'destino', 'itinerario', 'ponto_embarque', 'justificativa'];

/** Mantém só os campos editáveis, com string vazia virando NULL. */
function somenteEditaveis(dados = {}) {
  const saida = {};
  for (const campo of CAMPOS_EDITAVEIS) {
    if (!(campo in dados)) continue;
    const valor = dados[campo];
    saida[campo] = valor === '' || valor === undefined ? null : valor;
  }
  return saida;
}

/** Model: viagens, reservas e o ciclo operacional do veículo. */
class ViagemModel extends ModeloBase {
  constructor() {
    super('viagens',
      ['solicitacao_id', 'veiculo_id', 'motorista_id', 'data_saida', 'data_retorno', 'destino',
       'itinerario', 'ponto_embarque', 'status', 'token', 'nao_previsto', 'justificativa',
       'aprovacao', 'aprovado_por', 'aprovado_em', 'parecer'],
      'data_saida DESC');
  }

  /**
   * Verifica se o veículo ou o motorista já possuem viagem no intervalo (RF031).
   *
   * O motorista é opcional: a viagem pode estar agendada com motorista a
   * definir (RF031), e nesse caso só o veículo é conferido. O COALESCE no
   * parâmetro é o que garante isso — comparar `motorista_id = NULL` resulta em
   * NULL, e não em falso, de modo que a linha simplesmente não entra no
   * resultado; mas uma viagem já gravada com motorista nulo também não pode
   * casar com o -1, e é por isso que o valor sentinela está do lado do
   * parâmetro, e não da coluna.
   *
   * @returns a viagem conflitante, ou null.
   */
  /**
   * Consulta de conflito sem trava, para conferência preventiva (RF031).
   *
   * NÃO serve para decidir se uma reserva pode ser gravada. Entre esta
   * leitura e a gravação existe um intervalo, e foi exatamente por decidir
   * aqui que duas reservas simultâneas passavam. Quem grava usa
   * criarSemConflito ou atualizarSemConflito, que conferem e gravam juntos.
   *
   * O método permanece porque a tela tem uso legítimo para ele: avisar quem
   * está agendando, antes de enviar o formulário, que aquele horário já está
   * ocupado. Errar nesse aviso não causa dano — a decisão real acontece
   * depois, no servidor, dentro da transação.
   */
  async conflito(veiculoId, motoristaId, inicio, fim, ignorarId = null) {
    return consultarUm(
      `SELECT id, destino FROM viagens WHERE ${ONDE_CONFLITO}`,
      parametrosConflito(veiculoId, motoristaId, inicio, fim, ignorarId));
  }

  /**
   * Confere o conflito e grava na mesma transação (RF031).
   *
   * A versão anterior fazia as duas coisas em operações separadas:
   *
   *     const conflito = await Viagem.conflito(...)   // lê
   *     if (conflito) throw ...
   *     const id = await Viagem.criar({...})          // grava
   *
   * Entre a leitura e a gravação havia um intervalo, e duas requisições que
   * caíssem nele liam a agenda vazia, cada uma concluía que não havia
   * conflito, e as duas gravavam. A verificação do RF031 mediu isso: em 18
   * rodadas de requisições simultâneas, 114 reservas indevidas entraram na
   * agenda — dez para o mesmo veículo no mesmo horário, sem um único erro.
   *
   * O defeito não é a falta da conferência, que funciona quando as reservas
   * chegam em sequência; é ela não ser atômica com a gravação.
   *
   * A correção tem duas partes, e as duas são necessárias:
   *
   * 1. Travar o recurso disputado. O SELECT ... FOR UPDATE sobre a linha do
   *    veículo, e sobre a do motorista quando há um, serializa as reservas
   *    que disputam o mesmo carro ou a mesma pessoa. Travar as viagens
   *    existentes não bastaria: quando a agenda está vazia não há linha
   *    alguma para travar, e é justamente esse o caso em que duas reservas
   *    passam. O veículo, por outro lado, sempre existe.
   *
   * 2. Ler o conflito com FOR UPDATE. Sob REPEATABLE READ, que é o padrão do
   *    InnoDB, uma leitura comum enxerga o retrato tirado no início da
   *    transação e não veria a viagem que a outra acabou de confirmar. A
   *    leitura travada lê a versão mais recente já confirmada, que é o que
   *    esta decisão precisa.
   *
   * A ordem das travas é sempre veículo e depois motorista, nas três rotas
   * que usam este método. Ordem fixa é o que evita o impasse em que duas
   * transações travam os mesmos dois recursos em sentidos opostos e ficam
   * cada uma esperando a outra.
   *
   * @returns { id } quando gravou, ou { conflito: { id, destino } }.
   */
  async criarSemConflito({ veiculoId, motoristaId, inicio, fim, dados }) {
    return transacao(async (conexao) => {
      await conexao.query('SELECT id FROM veiculos WHERE id = ? FOR UPDATE', [veiculoId]);
      if (motoristaId) {
        await conexao.query('SELECT id FROM usuarios WHERE id = ? FOR UPDATE', [motoristaId]);
      }

      const [choques] = await conexao.query(
        `SELECT id, destino FROM viagens WHERE ${ONDE_CONFLITO} FOR UPDATE`,
        parametrosConflito(veiculoId, motoristaId, inicio, fim, null));
      if (choques[0]) return { conflito: choques[0] };

      const registro = this.filtrarCampos(dados);
      const colunas = Object.keys(registro);
      const [resultado] = await conexao.query(
        `INSERT INTO viagens (${colunas.map((c) => `\`${c}\``).join(',')})
         VALUES (${colunas.map(() => '?').join(',')})`,
        colunas.map((c) => registro[c]));

      return { id: resultado.insertId };
    });
  }

  /**
   * Altera veículo, motorista ou datas conferindo o conflito na mesma
   * transação (RF031).
   *
   * Mesmo problema e mesma correção da criação, com uma diferença: a própria
   * viagem precisa ficar fora da busca por conflito, senão ela colide
   * consigo mesma. É para isso que serve o `ignorarId`.
   *
   * @returns { ok: true } quando gravou, ou { conflito: { id, destino } }.
   */
  async atualizarSemConflito({ id, veiculoId, motoristaId, inicio, fim, dados }) {
    return transacao(async (conexao) => {
      await conexao.query('SELECT id FROM veiculos WHERE id = ? FOR UPDATE', [veiculoId]);
      if (motoristaId) {
        await conexao.query('SELECT id FROM usuarios WHERE id = ? FOR UPDATE', [motoristaId]);
      }

      const [choques] = await conexao.query(
        `SELECT id, destino FROM viagens WHERE ${ONDE_CONFLITO} FOR UPDATE`,
        parametrosConflito(veiculoId, motoristaId, inicio, fim, id));
      if (choques[0]) return { conflito: choques[0] };

      /*
       * A gravação usa a lista estreita da edição, e não a do model inteiro:
       * a rota de edição não pode alcançar status, token nem aprovação.
       */
      const registro = somenteEditaveis(dados);
      const colunas = Object.keys(registro);
      if (colunas.length) {
        await conexao.query(
          `UPDATE viagens SET ${colunas.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
          [...colunas.map((c) => registro[c]), id]);
      }
      return { ok: true };
    });
  }

  /**
   * RF031 - viagens agendadas e ainda sem motorista, da mais próxima à mais
   * distante.
   *
   * Serve a dois chamadores com necessidades diferentes: o painel da gestão,
   * que mostra a pendência, e a rotina de avisos, que cobra quando a data se
   * aproxima. O recorte de horas é opcional justamente por isso — sem ele,
   * devolve todas as pendentes.
   */
  async semMotorista(horasMax = null) {
    const janela = horasMax
      ? 'AND v.data_saida <= DATE_ADD(NOW(), INTERVAL ? HOUR)' : '';
    return consultar(
      `SELECT v.id, v.data_saida, v.data_retorno, v.destino, v.ponto_embarque,
              ve.placa, ve.modelo, s.numero AS solicitacao
         FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
        WHERE v.motorista_id IS NULL
          AND v.status = 'AGENDADA'
          AND v.data_saida >= NOW()
          ${janela}
        ORDER BY v.data_saida`,
      horasMax ? [horasMax] : []);
  }

  /**
   * RF011 - agenda de viagens com filtros combinados e paginação.
   *
   * A busca livre procura no destino, no itinerário, na placa, no modelo,
   * no nome do motorista, no do solicitante e no número da solicitação.
   *
   * @returns { registros, total, pagina, paginas, por_pagina }
   */
  async listarDetalhado({
    motoristaId, solicitanteId, status, veiculoId, de, ate, busca,
    pagina = 1, porPagina = 20
  } = {}) {
    const condicoes = [];
    const valores = [];
    if (motoristaId) { condicoes.push('v.motorista_id = ?'); valores.push(motoristaId); }
    if (solicitanteId) { condicoes.push('s.solicitante_id = ?'); valores.push(solicitanteId); }
    if (status) { condicoes.push('v.status = ?'); valores.push(status); }
    if (veiculoId) { condicoes.push('v.veiculo_id = ?'); valores.push(veiculoId); }
    if (de) { condicoes.push('DATE(v.data_saida) >= ?'); valores.push(de); }
    if (ate) { condicoes.push('DATE(v.data_saida) <= ?'); valores.push(ate); }
    if (busca) {
      condicoes.push(`(v.destino LIKE ? OR v.itinerario LIKE ? OR ve.placa LIKE ?
                       OR ve.modelo LIKE ? OR m.nome LIKE ? OR su.nome LIKE ? OR s.numero LIKE ?)`);
      const termo = `%${busca}%`;
      valores.push(termo, termo, termo, termo, termo, termo, termo);
    }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';

    const juncoes = `FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
         LEFT JOIN usuarios su ON su.id = s.solicitante_id
         ${onde}`;

    const tamanho = Math.min(Math.max(Number(porPagina) || 20, 1), 200);
    const contagem = await consultarUm(`SELECT COUNT(*) AS total ${juncoes}`, valores);
    const total = Number(contagem.total);
    const paginas = Math.max(Math.ceil(total / tamanho), 1);
    const atual = Math.min(Math.max(Number(pagina) || 1, 1), paginas);
    const salto = (atual - 1) * tamanho;

    const registros = await consultar(
      `SELECT v.*, ve.placa, ve.modelo, ve.capacidade,
              m.nome AS motorista_nome, m.telefone AS motorista_telefone,
              s.numero AS solicitacao_numero, su.nome AS solicitante_nome,
              (SELECT COUNT(*) FROM passageiros WHERE solicitacao_id = s.id) AS total_passageiros,
              (SELECT COUNT(*) FROM passageiros WHERE solicitacao_id = s.id AND confirmado = 1) AS passageiros_confirmados
         ${juncoes}
        ORDER BY v.data_saida DESC
        LIMIT ? OFFSET ?`, [...valores, tamanho, salto]);

    return { registros, total, pagina: atual, paginas, por_pagina: tamanho };
  }

  /** Opções que alimentam os filtros da agenda (RF011). */
  async opcoesDeFiltro() {
    const [veiculos, motoristas, solicitantes] = await Promise.all([
      consultar(
        `SELECT DISTINCT ve.id, ve.placa, ve.modelo
           FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
          ORDER BY ve.placa`),
      consultar(
        `SELECT DISTINCT m.id, m.nome
           FROM viagens v JOIN usuarios m ON m.id = v.motorista_id
          ORDER BY m.nome`),
      consultar(
        `SELECT DISTINCT su.id, su.nome
           FROM viagens v
           JOIN solicitacoes s ON s.id = v.solicitacao_id
           JOIN usuarios su ON su.id = s.solicitante_id
          ORDER BY su.nome`)
    ]);
    return { veiculos, motoristas, solicitantes };
  }

  /**
   * RF033 - grava a decisão sobre o deslocamento não previsto.
   *
   * A data vem do NOW() do banco, como nas demais etapas do ciclo, para não
   * depender do relógio do processo que atendeu a requisição.
   */
  async decidirDeslocamento(id, { aprovacao, usuarioId, parecer }) {
    await executar(
      `UPDATE viagens
          SET aprovacao = ?, aprovado_por = ?, aprovado_em = NOW(), parecer = ?
        WHERE id = ?`,
      [aprovacao, usuarioId, parecer || null, id]);
  }

  /** RF033 - deslocamentos sem reserva que ainda aguardam decisão. */
  async deslocamentosPendentes() {
    return consultar(
      `SELECT v.id, v.destino, v.data_saida, v.justificativa, v.status,
              ve.placa, m.nome AS motorista_nome
         FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
        WHERE v.nao_previsto = 1 AND (v.aprovacao IS NULL OR v.aprovacao = 'PENDENTE')
        ORDER BY v.data_saida DESC`);
  }

  async buscarCompleta(id) {
    const viagem = await consultarUm(
      `SELECT v.*, ve.placa, ve.modelo, ve.km_atual,
              m.nome AS motorista_nome, m.telefone AS motorista_telefone,
              s.numero AS solicitacao_numero, s.finalidade,
              su.nome AS solicitante_nome, su.telefone AS solicitante_telefone,
              ap.nome AS aprovador_nome
         FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
         LEFT JOIN usuarios su ON su.id = s.solicitante_id
         LEFT JOIN usuarios ap ON ap.id = v.aprovado_por
        WHERE v.id = ?`, [id]);
    if (!viagem) return null;

    const [passageiros, ocorrencias] = await Promise.all([
      viagem.solicitacao_id
        ? consultar('SELECT * FROM passageiros WHERE solicitacao_id = ?', [viagem.solicitacao_id])
        : Promise.resolve([]),
      consultar(
        `SELECT o.*, u.nome AS usuario FROM ocorrencias o
         LEFT JOIN usuarios u ON u.id = o.usuario_id
          WHERE o.viagem_id = ? ORDER BY o.id DESC`, [id])
    ]);
    return { ...viagem, passageiros, ocorrencias };
  }

  /** Dados públicos exibidos ao passageiro que acessa via link/QR (RF053). */
  async buscarPorToken(token) {
    return consultarUm(
      `SELECT v.id, v.data_saida, v.data_retorno, v.destino, v.ponto_embarque, v.itinerario,
              v.status, v.token, v.motorista_id, v.solicitacao_id,
              ve.placa, ve.modelo, ve.cor,
              m.nome AS motorista, m.telefone AS motorista_telefone,
              s.numero, su.nome AS responsavel, su.telefone AS responsavel_telefone
         FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
         LEFT JOIN usuarios su ON su.id = s.solicitante_id
        WHERE v.token = ?`, [token]);
  }

  async alterarStatus(id, status) {
    await executar('UPDATE viagens SET status = ? WHERE id = ?', [status, id]);
  }

  async cancelar(id, justificativa) {
    await executar("UPDATE viagens SET status = 'CANCELADA', justificativa = ? WHERE id = ?", [justificativa, id]);
  }

  async cancelarPorSolicitacao(solicitacaoId) {
    await executar("UPDATE viagens SET status = 'CANCELADA' WHERE solicitacao_id = ?", [solicitacaoId]);
  }

  /**
   * RF012 - grava apenas os campos que vieram na requisição.
   *
   * Sem isso, editar só o destino apagaria o itinerário e o ponto de embarque.
   * Campo enviado em branco vira NULL de propósito, que é como se limpa um dado.
   */
  async atualizarDados(id, d) {
    const registro = somenteEditaveis(d);
    const colunas = Object.keys(registro);
    if (!colunas.length) return;
    await executar(
      `UPDATE viagens SET ${colunas.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...colunas.map((c) => registro[c]), id]);
  }

  /**
   * RF049 - grava a confirmação da etapa: quando e onde.
   *
   * A hora vem do NOW() do banco, não do relógio do celular do motorista, que
   * pode estar errado ou ser ajustado. A posição vem do aparelho, porque não
   * há outra fonte, e por isso fica registrada junto com a precisão informada
   * pelo navegador — uma leitura com 2 km de erro não prova o mesmo que uma
   * com 10 m, e quem for auditar precisa enxergar essa diferença.
   */
  async registrarEtapa(id, campoData, status, local = null) {
    const campoLocal = campoData.replace('_em', '_local');
    await executar(
      `UPDATE viagens SET \`${campoData}\` = NOW(), \`${campoLocal}\` = ?, status = ? WHERE id = ?`,
      [local, status, id]);
  }

  async registrarKmInicial(id, km, foto) {
    await executar('UPDATE viagens SET km_inicial = ?, foto_km_inicial = ? WHERE id = ?', [km, foto, id]);
  }

  async registrarKmFinal(id, km, foto) {
    await executar('UPDATE viagens SET km_final = ?, foto_km_final = ? WHERE id = ?', [km, foto, id]);
  }

  async marcarNaoRecolhido(id, justificativa = null) {
    await executar('UPDATE viagens SET nao_recolhido = 1, justificativa = COALESCE(?, justificativa) WHERE id = ?',
      [justificativa, id]);
  }

  async trocarToken(id, token) {
    await executar('UPDATE viagens SET token = ? WHERE id = ?', [token, id]);
  }

  // ---------- rotinas do ator Sistema (RF057, RF058) ----------

  async expirarReservas() {
    const { affectedRows } = await executar(
      `UPDATE viagens SET status = 'EXPIRADA'
        WHERE status = 'AGENDADA' AND data_retorno IS NOT NULL
          AND data_retorno < DATE_SUB(NOW(), INTERVAL 12 HOUR) AND inicio_em IS NULL`);
    return affectedRows;
  }

  async atrasadasSemRegistro() {
    return consultar(
      `SELECT v.*, ve.placa FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
        WHERE v.status = 'EM_ANDAMENTO' AND v.data_retorno IS NOT NULL
          AND v.data_retorno < DATE_SUB(NOW(), INTERVAL 2 HOUR) AND v.nao_recolhido = 0`);
  }

  async proximasEm(horasMin, horasMax) {
    return consultar(
      /* O nome do motorista entra para o lembrete do RF060 poder citá-lo. */
      `SELECT v.*, ve.placa, s.solicitante_id, m.nome AS motorista_nome
         FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
        WHERE v.status = 'AGENDADA'
          AND v.data_saida BETWEEN DATE_ADD(NOW(), INTERVAL ? HOUR) AND DATE_ADD(NOW(), INTERVAL ? HOUR)`,
      [horasMin, horasMax]);
  }

  async naoRecolhidasAbertas() {
    return consultar(
      `SELECT v.id, ve.placa FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
        WHERE v.nao_recolhido = 1 AND v.status <> 'CONCLUIDA'`);
  }

  // ---------- indicadores e relatórios ----------

  async agendaDoMotorista(motoristaId, limite = 10) {
    return consultar(
      `SELECT v.id, v.data_saida, v.destino, v.status, v.ponto_embarque, ve.placa, ve.modelo
         FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
        WHERE v.motorista_id = ? AND v.status IN ('AGENDADA','EM_ANDAMENTO')
        ORDER BY v.data_saida LIMIT ?`, [motoristaId, limite]);
  }

  async proximasResumo(limite = 10) {
    return consultar(
      `SELECT v.id, v.data_saida, v.destino, v.status, ve.placa, m.nome AS motorista
         FROM viagens v JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
        WHERE v.status IN ('AGENDADA','EM_ANDAMENTO')
        ORDER BY v.data_saida LIMIT ?`, [limite]);
  }

  async movimentacao(de, ate, veiculoId = null) {
    const condicoes = ['DATE(v.data_saida) BETWEEN ? AND ?'];
    const valores = [de, ate];
    if (veiculoId) { condicoes.push('v.veiculo_id = ?'); valores.push(veiculoId); }
    return consultar(
      `SELECT v.id, v.data_saida, v.data_retorno, v.destino, v.status,
              v.km_inicial, v.km_final,
              (COALESCE(v.km_final,0) - COALESCE(v.km_inicial,0)) AS km_percorrido,
              ve.placa, ve.modelo, m.nome AS motorista, s.numero AS solicitacao,
              (SELECT COUNT(*) FROM passageiros WHERE solicitacao_id = s.id) AS passageiros,
              /*
               * RF055 - as preferências do passageiro precisam chegar ao
               * relatório, não só à lista de embarque. Quem planeja a frota
               * olha por aqui para saber que aquela viagem levava alguém com
               * necessidade especial e, por exemplo, exigia veículo adaptado.
               */
              (SELECT COUNT(*) FROM passageiros
                WHERE solicitacao_id = s.id AND TRIM(COALESCE(necessidades, '')) <> '')
                AS passageiros_com_necessidades
         FROM viagens v
         JOIN veiculos ve ON ve.id = v.veiculo_id
         LEFT JOIN usuarios m ON m.id = v.motorista_id
         LEFT JOIN solicitacoes s ON s.id = v.solicitacao_id
        WHERE ${condicoes.join(' AND ')}
        ORDER BY v.data_saida DESC`, valores);
  }
}

/** Model: ocorrências registradas durante a viagem (RF051). */
class OcorrenciaModel extends ModeloBase {
  constructor() {
    super('ocorrencias', ['viagem_id', 'usuario_id', 'descricao', 'severidade', 'anexo'], 'id DESC');
  }

  async listarDetalhado() {
    return consultar(
      `SELECT o.*, u.nome AS usuario, v.destino, ve.placa
         FROM ocorrencias o
         LEFT JOIN usuarios u ON u.id = o.usuario_id
         JOIN viagens v ON v.id = o.viagem_id
         JOIN veiculos ve ON ve.id = v.veiculo_id
        ORDER BY o.id DESC`);
  }

  async porSeveridade() {
    return consultar('SELECT severidade, COUNT(*) AS total FROM ocorrencias GROUP BY severidade');
  }
}

/**
 * RF032 - trechos percorridos.
 *
 * Cada trecho é uma parada do roteiro real, com o destino alcançado e a leitura
 * do odômetro naquele ponto. A ordem é calculada aqui, e não enviada pela tela,
 * para a sequência não depender de quem chama.
 */
class TrechoViagemModel extends ModeloBase {
  constructor() {
    super('trechos_viagem', ['viagem_id', 'ordem', 'destino', 'km', 'observacao', 'automatico'],
      'ordem ASC');
  }

  async listarDaViagem(viagemId) {
    return consultar(
      'SELECT * FROM trechos_viagem WHERE viagem_id = ? ORDER BY ordem ASC', [viagemId]);
  }

  /** Último trecho registrado, usado para garantir quilometragem crescente. */
  async ultimo(viagemId) {
    return consultarUm(
      'SELECT * FROM trechos_viagem WHERE viagem_id = ? ORDER BY ordem DESC LIMIT 1', [viagemId]);
  }

  async registrar(viagemId, { destino, km, observacao, automatico = 0 }) {
    const ultimo = await this.ultimo(viagemId);
    return this.criar({
      viagem_id: viagemId,
      ordem: (ultimo?.ordem ?? 0) + 1,
      destino,
      km: km ?? null,
      observacao: observacao || null,
      automatico
    });
  }

  /** Renumera a sequência depois de uma remoção, para não deixar buraco. */
  async reordenar(viagemId) {
    const trechos = await this.listarDaViagem(viagemId);
    for (const [i, t] of trechos.entries()) {
      if (t.ordem !== i + 1) {
        await executar('UPDATE trechos_viagem SET ordem = ? WHERE id = ?', [i + 1, t.id]);
      }
    }
  }
}

export const Viagem = new ViagemModel();
export const Ocorrencia = new OcorrenciaModel();
export const TrechoViagem = new TrechoViagemModel();
