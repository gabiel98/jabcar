import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar } from '../config/banco.js';
import { erroValidacao } from '../utils/ErroApp.js';

/** Model: trilha de auditoria das ações do sistema (RF007). */
class AuditoriaModel extends ModeloBase {
  constructor() {
    super('auditoria', ['usuario_id', 'usuario_nome', 'perfil', 'acao', 'entidade', 'entidade_id', 'detalhes']);
  }

  async registrar({ usuarioId, usuarioNome, perfil, acao, entidade, entidadeId, detalhes }) {
    await executar(
      `INSERT INTO auditoria (usuario_id, usuario_nome, perfil, acao, entidade, entidade_id, detalhes)
       VALUES (?,?,?,?,?,?,?)`,
      [usuarioId ?? null, usuarioNome ?? 'Sistema', perfil ?? 'SISTEMA', acao,
       entidade ?? null, entidadeId ?? null,
       typeof detalhes === 'string' ? detalhes : (detalhes ? JSON.stringify(detalhes) : null)]);
  }

  /**
   * RF007 - consulta filtrada da trilha de auditoria.
   *
   * Devolve os registros e o total encontrado, para que a tela informe
   * quantos resultados existem além dos exibidos.
   */
  async filtrar({ usuario_id, perfil, acao, entidade, entidade_id, busca, de, ate, limite = 300 }) {
    const condicoes = [];
    const valores = [];

    if (usuario_id) { condicoes.push('usuario_id = ?'); valores.push(usuario_id); }
    if (perfil) { condicoes.push('perfil = ?'); valores.push(perfil); }
    if (acao) { condicoes.push('acao = ?'); valores.push(acao); }
    if (entidade) { condicoes.push('entidade = ?'); valores.push(entidade); }
    if (entidade_id) { condicoes.push('entidade_id = ?'); valores.push(entidade_id); }
    if (de) { condicoes.push('DATE(criado_em) >= ?'); valores.push(de); }
    if (ate) { condicoes.push('DATE(criado_em) <= ?'); valores.push(ate); }
    if (busca) {
      condicoes.push('(detalhes LIKE ? OR usuario_nome LIKE ? OR acao LIKE ?)');
      const termo = `%${busca}%`;
      valores.push(termo, termo, termo);
    }

    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const max = Math.min(Number(limite) || 300, 2000);

    const [registros, contagem] = await Promise.all([
      consultar(`SELECT * FROM auditoria ${onde} ORDER BY id DESC LIMIT ?`, [...valores, max]),
      consultarUm(`SELECT COUNT(*) AS total FROM auditoria ${onde}`, valores)
    ]);

    return { registros, total: Number(contagem.total), exibidos: registros.length, limite: max };
  }

  /** Valores distintos usados para montar os seletores de filtro (RF007). */
  async opcoesDeFiltro() {
    const [acoes, entidades, perfis, usuarios] = await Promise.all([
      consultar('SELECT DISTINCT acao FROM auditoria ORDER BY acao'),
      consultar("SELECT DISTINCT entidade FROM auditoria WHERE entidade IS NOT NULL AND entidade <> '' ORDER BY entidade"),
      consultar("SELECT DISTINCT perfil FROM auditoria WHERE perfil IS NOT NULL AND perfil <> '' ORDER BY perfil"),
      consultar(`SELECT DISTINCT a.usuario_id AS id, a.usuario_nome AS nome
                   FROM auditoria a
                  WHERE a.usuario_id IS NOT NULL
                  ORDER BY a.usuario_nome`)
    ]);
    return {
      acoes: acoes.map((a) => a.acao),
      entidades: entidades.map((e) => e.entidade),
      perfis: perfis.map((p) => p.perfil),
      usuarios
    };
  }

  async recentes(limite = 10) {
    return consultar('SELECT * FROM auditoria ORDER BY id DESC LIMIT ?', [limite]);
  }

  async porTipo(limite = 12) {
    return consultar('SELECT acao, COUNT(*) AS total FROM auditoria GROUP BY acao ORDER BY total DESC LIMIT ?', [limite]);
  }

  async contarUltimosDias(dias = 7) {
    const linha = await consultarUm(
      'SELECT COUNT(*) AS total FROM auditoria WHERE criado_em >= DATE_SUB(CURDATE(), INTERVAL ? DAY)', [dias]);
    return Number(linha.total);
  }
}

/** Model: notificações entregues aos usuários (RF056). */
class NotificacaoModel extends ModeloBase {
  constructor() { super('notificacoes', ['usuario_id', 'titulo', 'mensagem', 'canal', 'lida']); }

  async enviar(usuarioId, titulo, mensagem = '', canal = 'IN_APP') {
    if (!usuarioId) return;
    await executar('INSERT INTO notificacoes (usuario_id, titulo, mensagem, canal) VALUES (?,?,?,?)',
      [usuarioId, titulo, mensagem, canal]);
  }

  async enviarVarios(usuarioIds, titulo, mensagem = '', canal = 'IN_APP') {
    for (const id of usuarioIds) await this.enviar(id, titulo, mensagem, canal);
  }

  /**
   * RF054 / RF060 - registra um aviso para quem não tem conta no sistema.
   *
   * O passageiro é identificado por nome e contato na solicitação, não por
   * usuário. A linha fica com usuario_id nulo e guarda o canal externo e o
   * endereço de destino, o que atende ao critério de manter log de envio.
   * Nasce como PENDENTE: é a fila que o envio externo consome.
   */
  async registrarParaContato(titulo, mensagem, canal = 'EMAIL', destino = null) {
    const { insertId } = await executar(
      `INSERT INTO notificacoes (usuario_id, titulo, mensagem, canal, status, destino)
       VALUES (NULL, ?, ?, ?, 'PENDENTE', ?)`,
      [titulo, mensagem, canal, destino]);
    return insertId;
  }

  /** RF060 - enfileira um envio externo para um usuário do sistema. */
  async enfileirar(usuarioId, titulo, mensagem, canal, destino) {
    const { insertId } = await executar(
      `INSERT INTO notificacoes (usuario_id, titulo, mensagem, canal, status, destino)
       VALUES (?,?,?,?, 'PENDENTE', ?)`,
      [usuarioId ?? null, titulo, mensagem, canal, destino]);
    return insertId;
  }

  /**
   * RF060 - o que ainda não foi entregue, da mais antiga para a mais nova.
   *
   * A tentativa é contada na própria linha, e o limite evita que um destino
   * permanentemente inválido — alguém que bloqueou o bot, um e-mail que não
   * existe — seja retentado para sempre a cada ciclo da rotina.
   */
  async pendentesDeEnvio(limiteTentativas = 3, quantidade = 50) {
    return consultar(
      `SELECT * FROM notificacoes
        WHERE status = 'PENDENTE' AND canal <> 'IN_APP' AND tentativas < ?
        ORDER BY id ASC LIMIT ?`,
      [limiteTentativas, quantidade]);
  }

  /** RF060 - anota o resultado da tentativa de entrega. */
  async registrarTentativa(id, { ok, erro = null, limiteTentativas = 3 }) {
    if (ok) {
      await executar(
        `UPDATE notificacoes
            SET status = 'ENVIADA', tentativas = tentativas + 1,
                erro = NULL, enviado_em = NOW()
          WHERE id = ?`, [id]);
      return 'ENVIADA';
    }

    /*
     * Esgotadas as tentativas, a linha vira FALHA em vez de continuar
     * pendente. Sem isso ela voltaria à fila a cada ciclo e o alerta de falha
     * seria repetido indefinidamente para a Coordenação.
     */
    const [linha] = await consultar(
      'SELECT tentativas FROM notificacoes WHERE id = ?', [id]);
    const proxima = Number(linha?.tentativas ?? 0) + 1;
    const status = proxima >= limiteTentativas ? 'FALHA' : 'PENDENTE';

    await executar(
      'UPDATE notificacoes SET status = ?, tentativas = ?, erro = ? WHERE id = ?',
      [status, proxima, String(erro || '').slice(0, 255), id]);
    return status;
  }

  /** RF060 - envios que falharam em definitivo, para a tela e para o alerta. */
  async falhasDeEnvio(limite = 50) {
    return consultar(
      `SELECT id, usuario_id, titulo, canal, destino, tentativas, erro, criado_em
         FROM notificacoes WHERE status = 'FALHA'
        ORDER BY id DESC LIMIT ?`, [limite]);
  }

  /** RF060 - números do log de envio, para o painel de notificações. */
  async resumoDeEnvios() {
    const linhas = await consultar(
      `SELECT canal, status, COUNT(*) AS total
         FROM notificacoes WHERE canal <> 'IN_APP'
        GROUP BY canal, status`);
    return linhas.map((l) => ({ ...l, total: Number(l.total) }));
  }

  /** RF060 - log de envio externo, com o estado de cada tentativa. */
  async historicoDeEnvios(limite = 200) {
    return consultar(
      `SELECT n.id, n.titulo, n.mensagem, n.canal, n.status, n.destino,
              n.tentativas, n.erro, n.criado_em, n.enviado_em, u.nome AS usuario_nome
         FROM notificacoes n
         LEFT JOIN usuarios u ON u.id = n.usuario_id
        WHERE n.canal <> 'IN_APP'
        ORDER BY n.id DESC LIMIT ?`, [limite]);
  }

  /**
   * RF054 - log dos avisos destinados a quem não tem conta.
   *
   * São as linhas sem usuário, gravadas com o canal externo. Ficam separadas
   * da caixa de entrada porque ninguém as lê dentro do sistema: existem para
   * conferência, e é por elas que se verifica o que seria enviado quando o
   * RF060 ligar o envio de verdade.
   */
  async externas(limite = 200) {
    return consultar(
      `SELECT id, titulo, mensagem, canal, criado_em
         FROM notificacoes WHERE usuario_id IS NULL
        ORDER BY id DESC LIMIT ?`, [limite]);
  }

  async doUsuario(usuarioId, limite = 100) {
    return consultar('SELECT * FROM notificacoes WHERE usuario_id = ? ORDER BY id DESC LIMIT ?', [usuarioId, limite]);
  }

  async marcarTodasLidas(usuarioId) {
    await executar('UPDATE notificacoes SET lida = 1 WHERE usuario_id = ?', [usuarioId]);
  }

  async contarNaoLidas(usuarioId) {
    const linha = await consultarUm(
      'SELECT COUNT(*) AS total FROM notificacoes WHERE usuario_id = ? AND lida = 0', [usuarioId]);
    return Number(linha.total);
  }

  async jaEnviadaHoje(titulo, trechoMensagem) {
    return consultarUm(
      `SELECT 1 AS ok FROM notificacoes
        WHERE titulo = ? AND mensagem LIKE ? AND DATE(criado_em) = CURDATE()`,
      [titulo, `%${trechoMensagem}%`]);
  }
}

/** Model: regras e parâmetros operacionais versionados (RF036). */
/**
 * Validação de consistência de cada parâmetro (RF036).
 *
 * A regra é validada antes de ser gravada, e não no momento em que o sistema
 * vai usá-la: um horário invertido ou uma lotação negativa só apareceria lá na
 * frente, ao recusar uma solicitação legítima, e aí a causa já estaria longe.
 */
const VALIDACOES = {
  antecedencia_minima_horas: { tipo: 'inteiro', min: 0, max: 720, unidade: 'horas' },
  lotacao_maxima: { tipo: 'inteiro', min: 1, max: 200, unidade: 'passageiros' },
  validade_qrcode_horas: { tipo: 'inteiro', min: 1, max: 720, unidade: 'horas' },
  timeout_sessao_horas: { tipo: 'inteiro', min: 1, max: 72, unidade: 'horas' },
  horario_inicio: { tipo: 'hora' },
  horario_fim: { tipo: 'hora' },
  lembrete_horas: { tipo: 'lista_horas' },
  /*
   * RF058 - sensibilidade do alerta de consumo.
   * Abaixo de 10% o alerta dispara com a variação normal entre postos e
   * estilos de condução; acima de 80% só pegaria pane evidente.
   */
  consumo_desvio_percentual: { tipo: 'inteiro', min: 10, max: 80, unidade: '%' }
};

function validarValor(chave, valor) {
  const regra = VALIDACOES[chave];
  const texto = String(valor ?? '').trim();
  if (!texto) throw erroValidacao('Informe o valor da regra');
  if (!regra) return texto;

  if (regra.tipo === 'inteiro') {
    if (!/^\d+$/.test(texto)) throw erroValidacao(`"${chave}" espera um número inteiro`);
    const n = Number(texto);
    if (n < regra.min || n > regra.max) {
      throw erroValidacao(`"${chave}" deve ficar entre ${regra.min} e ${regra.max} ${regra.unidade}`);
    }
  }
  if (regra.tipo === 'hora' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(texto)) {
    throw erroValidacao(`"${chave}" espera um horário no formato HH:MM`);
  }
  if (regra.tipo === 'lista_horas') {
    const partes = texto.split(',').map((p) => p.trim());
    if (!partes.every((p) => /^\d+$/.test(p) && Number(p) > 0)) {
      throw erroValidacao(`"${chave}" espera horas inteiras separadas por vírgula, como "24,2"`);
    }
    const numeros = partes.map(Number);
    if (numeros.some((n, i) => i > 0 && n >= numeros[i - 1])) {
      throw erroValidacao(`"${chave}" deve listar as horas da maior para a menor`);
    }
    return numeros.join(',');
  }
  return texto;
}

class RegraModel extends ModeloBase {
  constructor() { super('regras', ['chave', 'valor', 'descricao', 'ativa', 'vigencia'], 'chave ASC'); }

  /**
   * Valor em vigor de uma regra.
   *
   * Regra inativa ou com vigência futura não vale ainda, e o sistema volta ao
   * padrão embutido no código. Assim dá para programar uma mudança sem que ela
   * passe a valer no instante em que foi salva.
   */
  async valor(chave, padrao = null) {
    const linha = await consultarUm(
      `SELECT valor FROM regras
        WHERE chave = ? AND ativa = 1 AND (vigencia IS NULL OR vigencia <= CURDATE())`, [chave]);
    return linha ? linha.valor : padrao;
  }

  async definir(chave, valor, { descricao = null, vigencia = null, motivo = null, usuario = null } = {}) {
    const atual = await consultarUm('SELECT * FROM regras WHERE chave = ?', [chave]);

    /*
     * A gravação é um "upsert" por chave, o que é o que a tela precisa para
     * reeditar um parâmetro existente. O efeito colateral é que uma chave
     * digitada errada entraria como regra nova e ficaria na configuração sem
     * ninguém consumi-la. Só são aceitas, então, as chaves que o sistema
     * conhece ou que já existem na tabela.
     */
    if (!atual && !VALIDACOES[chave]) {
      throw erroValidacao(`"${chave}" não é um parâmetro reconhecido pelo sistema`);
    }

    const limpo = validarValor(chave, valor);

    /* Coerência entre as duas pontas da janela de saída. */
    if (chave === 'horario_inicio' || chave === 'horario_fim') {
      const outra = chave === 'horario_inicio' ? 'horario_fim' : 'horario_inicio';
      const linha = await consultarUm('SELECT valor FROM regras WHERE chave = ?', [outra]);
      if (linha) {
        const inicio = chave === 'horario_inicio' ? limpo : linha.valor;
        const fim = chave === 'horario_inicio' ? linha.valor : limpo;
        if (inicio >= fim) {
          throw erroValidacao('O horário de início deve ser anterior ao horário de término');
        }
      }
    }

    await executar(
      `INSERT INTO regras (chave, valor, descricao, vigencia) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE
         valor = VALUES(valor),
         descricao = COALESCE(VALUES(descricao), regras.descricao),
         vigencia = VALUES(vigencia),
         versao = regras.versao + 1,
         atualizado_em = NOW()`,
      [chave, limpo, descricao, vigencia || null]);

    const depois = await consultarUm('SELECT * FROM regras WHERE chave = ?', [chave]);
    await this.registrarHistorico({
      regra: depois, acao: atual ? 'EDITAR' : 'CRIAR',
      valorAnterior: atual?.valor ?? null, valorNovo: limpo, motivo, usuario
    });
    return depois;
  }

  async alterarAtivacao(id, ativa, { motivo = null, usuario = null } = {}) {
    const regra = await this.buscarPorId(id);
    if (!regra) return null;
    await executar(
      'UPDATE regras SET ativa = ?, versao = versao + 1, atualizado_em = NOW() WHERE id = ?',
      [ativa ? 1 : 0, id]);
    const depois = await this.buscarPorId(id);
    await this.registrarHistorico({
      regra: depois, acao: ativa ? 'ATIVAR' : 'INATIVAR',
      valorAnterior: regra.valor, valorNovo: regra.valor, motivo, usuario
    });
    return depois;
  }

  async removerComHistorico(id, { motivo = null, usuario = null } = {}) {
    const regra = await this.buscarPorId(id);
    if (!regra) return null;
    await this.registrarHistorico({
      regra, acao: 'EXCLUIR', valorAnterior: regra.valor, valorNovo: null, motivo, usuario
    });
    await executar('DELETE FROM regras WHERE id = ?', [id]);
    return regra;
  }

  async registrarHistorico({ regra, acao, valorAnterior, valorNovo, motivo, usuario }) {
    await executar(
      `INSERT INTO regras_historico
         (regra_id, chave, versao, acao, valor_anterior, valor_novo, vigencia, motivo, usuario_id, usuario_nome)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [regra.id ?? null, regra.chave, regra.versao ?? 1, acao, valorAnterior, valorNovo,
       regra.vigencia ?? null, motivo || null, usuario?.id ?? null, usuario?.nome ?? null]);
  }

  async historico(chave) {
    return consultar(
      'SELECT * FROM regras_historico WHERE chave = ? ORDER BY id DESC LIMIT 100', [chave]);
  }
}

/** Model: permissões por perfil concedidas pelo Administrador (RF006). */
class PermissaoModel extends ModeloBase {
  constructor() { super('permissoes', ['perfil', 'recurso', 'habilitado'], 'perfil, recurso'); }

  async definir(perfil, recurso, habilitado) {
    await executar(
      `INSERT INTO permissoes (perfil, recurso, habilitado) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE habilitado = VALUES(habilitado)`,
      [perfil, recurso, habilitado ? 1 : 0]);
  }

  async habilitada(perfil, recurso) {
    const linha = await consultarUm(
      'SELECT habilitado FROM permissoes WHERE perfil = ? AND recurso = ?', [perfil, recurso]);
    return linha ? Boolean(linha.habilitado) : true;
  }
}

/**
 * Onde cada lista auxiliar é consumida (RF043).
 *
 * As listas alimentam campos de texto espalhados pelo sistema, e não chaves
 * estrangeiras, então o banco não impede remover um valor em uso. Este mapa é
 * o que torna a dependência verificável: antes de excluir, o sistema conta
 * quantos registros usam o valor; ao renomear, atualiza esses registros junto,
 * para não deixar referência órfã.
 */
const DEPENDENCIAS = {
  tipo_veiculo: [{ tabela: 'veiculos', coluna: 'categoria', rotulo: 'veículo' }],
  combustivel: [{ tabela: 'veiculos', coluna: 'combustivel', rotulo: 'veículo' }],
  tipo_uso: [{ tabela: 'veiculos', coluna: 'tipo_uso', rotulo: 'veículo' }],
  tipo_evento: [{ tabela: 'eventos_veiculo', coluna: 'tipo', rotulo: 'evento de veículo' }],
  tipo_taxa: [{ tabela: 'taxas', coluna: 'tipo', rotulo: 'taxa' }],
  orgao_transito: [{ tabela: 'multas', coluna: 'orgao', rotulo: 'multa' }]
};

/** Model: listas auxiliares reutilizadas nos formulários (RF043). */
class CadastroAuxiliarModel extends ModeloBase {
  constructor() { super('cadastros_auxiliares', ['grupo', 'valor'], 'grupo, valor'); }

  /** Quantos registros usam este valor, por tipo de dependência. */
  async usos(grupo, valor) {
    const alvos = DEPENDENCIAS[grupo] || [];
    const resultado = [];
    for (const { tabela, coluna, rotulo } of alvos) {
      const linha = await consultarUm(
        `SELECT COUNT(*) AS total FROM \`${tabela}\` WHERE \`${coluna}\` = ?`, [valor]);
      const total = Number(linha.total);
      if (total) resultado.push({ tabela, coluna, rotulo, total });
    }
    return resultado;
  }

  /** Renomeia o valor e leva junto os registros que o utilizam. */
  async renomear(id, novoValor) {
    const atual = await this.buscarPorId(id);
    if (!atual) return null;
    if (atual.valor === novoValor) return atual;

    const duplicado = await consultarUm(
      'SELECT id FROM cadastros_auxiliares WHERE grupo = ? AND valor = ? AND id <> ?',
      [atual.grupo, novoValor, id]);
    if (duplicado) throw erroValidacao(`"${novoValor}" já existe em ${atual.grupo}`);

    await executar('UPDATE cadastros_auxiliares SET valor = ? WHERE id = ?', [novoValor, id]);

    let propagados = 0;
    for (const { tabela, coluna } of DEPENDENCIAS[atual.grupo] || []) {
      const r = await executar(
        `UPDATE \`${tabela}\` SET \`${coluna}\` = ? WHERE \`${coluna}\` = ?`, [novoValor, atual.valor]);
      propagados += r?.affectedRows || 0;
    }
    return { ...atual, valor: novoValor, anterior: atual.valor, propagados };
  }

  /** Lista com a contagem de uso de cada item, para a tela mostrar. */
  async listarComUso(grupo = null) {
    const itens = grupo
      ? await consultar('SELECT * FROM cadastros_auxiliares WHERE grupo = ? ORDER BY valor', [grupo])
      : await consultar('SELECT * FROM cadastros_auxiliares ORDER BY grupo, valor');
    for (const item of itens) {
      const usos = await this.usos(item.grupo, item.valor);
      item.em_uso = usos.reduce((s, u) => s + u.total, 0);
    }
    return itens;
  }
}

/** Model: convites de cadastro com link e validade (RF037). */
class ConviteModel extends ModeloBase {
  constructor() { super('convites', ['token', 'perfil', 'email', 'expira_em', 'usado', 'criado_por']); }

  async valido(token) {
    return consultarUm(
      'SELECT * FROM convites WHERE token = ? AND usado = 0 AND (expira_em IS NULL OR expira_em > NOW())', [token]);
  }

  /**
   * RF037 - queima o convite depois do cadastro.
   *
   * A condição `usado = 0` está no UPDATE, e não apenas na consulta anterior,
   * porque entre validar e gravar cabe um segundo envio do mesmo formulário.
   * Sem ela, dois cliques rápidos criariam duas contas com um convite só.
   */
  async marcarUsado(id) {
    const resultado = await executar(
      'UPDATE convites SET usado = 1 WHERE id = ? AND usado = 0', [id]);
    return resultado.affectedRows > 0;
  }
}

/**
 * Model: modelos de mensagem dos canais externos (RF060).
 *
 * O texto fica no banco e não no código para a Administração poder corrigir
 * uma frase sem depender de nova versão do sistema — que é o que o critério
 * de templates personalizáveis pede.
 */
class TemplateNotificacaoModel extends ModeloBase {
  constructor() {
    super('templates_notificacao',
      ['chave', 'descricao', 'assunto', 'corpo', 'variaveis', 'ativo'], 'chave ASC');
  }

  async porChave(chave) {
    return consultarUm(
      'SELECT * FROM templates_notificacao WHERE chave = ? AND ativo = 1', [chave]);
  }

  /**
   * Grava o texto editado.
   *
   * A chave e a lista de variáveis não são editáveis: a chave é o que o
   * código procura, e as variáveis são as que ele tem para oferecer. Deixar
   * que fossem alteradas pela tela criaria marcadores que nunca seriam
   * substituídos e sobrariam no texto enviado.
   */
  async atualizarTexto(chave, { assunto, corpo, corpoTelegram, ativo }) {
    const atual = await consultarUm(
      'SELECT * FROM templates_notificacao WHERE chave = ?', [chave]);
    if (!atual) return null;

    /*
     * O texto do Telegram aceita ser esvaziado, e os demais não.
     *
     * Para assunto e corpo, o COALESCE preserva o valor quando o campo não
     * vem na requisição — é o que permite salvar só um deles. O texto do
     * Telegram precisa da distinção oposta: string vazia é uma escolha com
     * significado, "volte a usar o texto do e-mail neste canal", e tratá-la
     * como ausência impediria desfazer a personalização.
     */
    const telegram = corpoTelegram === undefined
      ? atual.corpo_telegram
      : (String(corpoTelegram).trim() || null);

    await executar(
      `UPDATE templates_notificacao
          SET assunto = COALESCE(?, assunto), corpo = COALESCE(?, corpo),
              corpo_telegram = ?, ativo = COALESCE(?, ativo)
        WHERE chave = ?`,
      [assunto ?? null, corpo ?? null, telegram,
       ativo === undefined ? null : (ativo ? 1 : 0), chave]);

    return consultarUm('SELECT * FROM templates_notificacao WHERE chave = ?', [chave]);
  }
}

export const Auditoria = new AuditoriaModel();
export const TemplateNotificacao = new TemplateNotificacaoModel();
export const Notificacao = new NotificacaoModel();
export const Regra = new RegraModel();
export const Permissao = new PermissaoModel();
export const CadastroAuxiliar = new CadastroAuxiliarModel();
export const Convite = new ConviteModel();
