import { ModeloBase } from './ModeloBase.js';
import { consultar, consultarUm, executar } from '../config/banco.js';
import { cifrar, decifrarCampos, decifrarLista } from '../utils/cripto.js';

/** Model: usuários do sistema e dados específicos de motorista. */
class UsuarioModel extends ModeloBase {
  constructor() {
    /*
     * A lista de campos graváveis é fechada de propósito: o ModeloBase
     * descarta o que não estiver aqui, o que impede uma requisição de
     * escrever em coluna que a tela não deveria alcançar.
     *
     * O efeito colateral é que esquecer de acrescentar uma coluna nova
     * produz uma falha silenciosa — o campo chega, é descartado, e a tela
     * mostra o valor antigo sem erro nenhum.
     */
    super('usuarios',
      ['nome', 'email', 'email_notificacao', 'senha_hash', 'telefone',
       'perfil', 'foto', 'ativo', 'trocar_senha'],
      'nome ASC');
  }

  async buscarPorEmail(email) {
    return consultarUm('SELECT * FROM usuarios WHERE LOWER(email) = LOWER(?)', [email]);
  }

  async buscarPorTokenRecuperacao(token) {
    return consultarUm('SELECT * FROM usuarios WHERE token_recuperacao = ?', [token]);
  }

  /** Dados públicos do usuário (sem hash de senha). */
  /**
   * Dados que o próprio usuário vê e edita em "Meu perfil".
   *
   * O LEFT JOIN traz os campos de motorista para quem é motorista e devolve
   * nulos para os demais perfis, o que evita uma segunda consulta na tela.
   * A CNH vem junto porque o motorista precisa conferir a validade, ainda que
   * só a gestão possa alterá-la (RF052).
   */
  async buscarPerfil(id) {
    const linha = await consultarUm(
      `SELECT u.id, u.nome, u.email, u.email_notificacao, u.perfil, u.telefone, u.foto,
              u.trocar_senha, u.telegram_chat_id,
              m.cnh, m.categoria_cnh, m.validade_cnh,
              m.disponivel, m.indisponivel_de, m.indisponivel_ate, m.observacoes
         FROM usuarios u
         LEFT JOIN motoristas m ON m.usuario_id = u.id
        WHERE u.id = ?`, [id]
    );
    /* RF061 - o número da CNH é guardado cifrado. */
    return decifrarCampos(linha, ['cnh']);
  }

  /** RF060 - guarda ou apaga o chat do Telegram vinculado à conta. */
  async definirTelegram(usuarioId, chatId) {
    await executar('UPDATE usuarios SET telegram_chat_id = ? WHERE id = ?',
      [chatId || null, usuarioId]);
  }

  /**
   * Quem já usa este Telegram, fora o próprio usuário.
   *
   * Devolve o registro em vez de um sim ou não porque a tela precisa dizer
   * de quem é o vínculo: "já está na conta de Fulano" permite decidir,
   * enquanto um bloqueio silencioso só deixa a pessoa tentando de novo.
   */
  async donoDoTelegram(chatId, ignorarUsuarioId = null) {
    return consultarUm(
      'SELECT id, nome, perfil FROM usuarios WHERE telegram_chat_id = ? AND id <> ?',
      [chatId, ignorarUsuarioId ?? 0]);
  }

  /**
   * RF052 - o motorista informa a própria disponibilidade.
   *
   * O critério do requisito separa o que o motorista muda sozinho do que
   * depende de validação administrativa. Disponibilidade e período de
   * afastamento são declaração dele: quem sabe que vai estar de licença na
   * semana que vem é ele. CNH, categoria e validade são documentos e ficam
   * fora deste método de propósito, mesmo que cheguem no corpo.
   */
  async atualizarDisponibilidade(usuarioId, { disponivel, indisponivel_de, indisponivel_ate }) {
    const existe = await consultarUm('SELECT 1 AS ok FROM motoristas WHERE usuario_id = ?', [usuarioId]);
    if (!existe) return null;

    await executar(
      `UPDATE motoristas
          SET disponivel = ?, indisponivel_de = ?, indisponivel_ate = ?
        WHERE usuario_id = ?`,
      [disponivel ? 1 : 0, indisponivel_de || null, indisponivel_ate || null, usuarioId]);

    return this.buscarPerfil(usuarioId);
  }

  /** Listagem com os dados de motorista quando houver (LEFT JOIN). */
  async listarComMotorista({ perfil, ativo } = {}) {
    const condicoes = [];
    const valores = [];
    if (perfil) { condicoes.push('u.perfil = ?'); valores.push(perfil); }
    if (ativo !== undefined && ativo !== '') { condicoes.push('u.ativo = ?'); valores.push(Number(ativo)); }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const linhas = await consultar(
      /*
       * RF002 - trocar_senha vem junto para a tela sinalizar quem ainda está
       * com a senha padrão institucional. Sem isso, quem administra não tem
       * como saber que uma conta criada semanas atrás nunca foi acessada —
       * e é justamente a conta com senha conhecida que convém acompanhar.
       */
      `SELECT u.id, u.nome, u.email, u.email_notificacao, u.telefone, u.perfil, u.ativo, u.criado_em, u.foto,
              u.trocar_senha,
              m.cnh, m.categoria_cnh, m.validade_cnh, m.disponivel, m.indisponivel_de, m.indisponivel_ate
         FROM usuarios u
         LEFT JOIN motoristas m ON m.usuario_id = u.id
         ${onde}
        ORDER BY u.nome`, valores);
    /*
     * RF061 - a CNH volta legível para a tela.
     *
     * A decifragem acontece aqui, e não no banco, porque a chave fica na
     * aplicação: um dump da tabela não revela documento nenhum. O custo é
     * uma operação por linha, irrelevante para as poucas dezenas de
     * motoristas que a Coordenação administra.
     */
    return decifrarLista(linhas, ['cnh']);
  }

  /**
   * Quantos Administradores ativos existem, ignorando o usuário informado.
   *
   * A conta de desenvolvimento e técnica e não entra na conta: ela existe
   * para testes e manutenção, não para responder pela Coordenação.
   */
  async contarAdministradoresAtivos(ignorarId = null) {
    const linha = await consultarUm(
      `SELECT COUNT(*) AS total FROM usuarios
        WHERE ativo = 1 AND perfil = 'ADMIN' AND id <> COALESCE(?, -1)`, [ignorarId]);
    return Number(linha.total);
  }

  async idsPorPerfis(perfis) {
    const marcadores = perfis.map(() => '?').join(',');
    const linhas = await consultar(`SELECT id FROM usuarios WHERE perfil IN (${marcadores})`, perfis);
    return linhas.map((l) => l.id);
  }

  async registrarTentativaFalha(id, tentativas, bloqueadoAte) {
    await executar('UPDATE usuarios SET tentativas_login = ?, bloqueado_ate = ? WHERE id = ?',
      [tentativas, bloqueadoAte, id]);
  }

  async zerarTentativas(id) {
    await executar('UPDATE usuarios SET tentativas_login = 0, bloqueado_ate = NULL WHERE id = ?', [id]);
  }

  async definirTokenRecuperacao(id, token, expira) {
    await executar('UPDATE usuarios SET token_recuperacao = ?, token_expira = ? WHERE id = ?', [token, expira, id]);
  }

  /**
   * Grava a nova senha e encerra o que dependia da anterior.
   *
   * O token de recuperação e o contador de tentativas são zerados junto
   * porque a senha que eles acompanhavam deixou de existir: um token ainda
   * válido permitiria uma segunda troca sem a senha nova, e um contador em 4
   * bloquearia a conta no primeiro engano de digitação depois da troca.
   *
   * `exigirTroca` cobre a redefinição feita pela Administração (RF002): a
   * conta volta para a senha padrão institucional, e a marca de troca
   * obrigatória precisa ficar ligada em vez de desligada. Antes isso era um
   * segundo UPDATE, logo depois deste, desfazendo o que este acabara de
   * gravar — funcionava, mas dependia da ordem das duas chamadas e deixava
   * um intervalo em que a conta estava com a senha padrão e sem a exigência
   * de trocá-la.
   */
  async trocarSenha(id, senhaHash, { exigirTroca = false } = {}) {
    await executar(
      `UPDATE usuarios
          SET senha_hash = ?, token_recuperacao = NULL, token_expira = NULL,
              trocar_senha = ?, tentativas_login = 0, bloqueado_ate = NULL
        WHERE id = ?`, [senhaHash, exigirTroca ? 1 : 0, id]);
  }

  /**
   * Atualiza o próprio perfil (RF003).
   *
   * O campo `foto` distingue três situações:
   *   - ausente (undefined) ... mantem a foto atual
   *   - string vazia ou null . remove a foto
   *   - data URL ............. grava a nova foto
   */
  async atualizarPerfil(id, dados) {
    const colunas = [];
    const valores = [];
    const enviado = (campo) => Object.prototype.hasOwnProperty.call(dados, campo);

    // Cada campo só é tocado quando vem no corpo da requisição. Sem isso,
    // salvar apenas a foto apagaria o telefone, e vice-versa.
    for (const campo of ['nome', 'email', 'email_notificacao', 'telefone', 'foto']) {
      if (!enviado(campo)) continue;
      colunas.push(`${campo} = ?`);
      /*
       * Nome e e-mail de acesso não podem ficar vazios; os demais aceitam
       * remoção. No caso do e-mail de notificação, apagar tem significado
       * próprio: é voltar a receber no endereço de acesso, e por isso a
       * string vazia é convertida em nulo em vez de rejeitada.
       */
      valores.push(dados[campo] || null);
    }

    if (!colunas.length) return this.buscarPerfil(id);

    await executar(`UPDATE usuarios SET ${colunas.join(', ')} WHERE id = ?`, [...valores, id]);
    return this.buscarPerfil(id);
  }

  // ---------- motoristas ----------

  /*
   * RF061 - só o número da CNH é cifrado.
   *
   * Categoria e validade ficam em claro porque o sistema compara e filtra
   * por elas em SQL: é a validade que impede escalar um motorista com a
   * habilitação vencida e que alimenta o alerta de vencimento. Cifrá-las
   * obrigaria a trazer todos os motoristas para a memória a cada checagem,
   * sem proteger grande coisa — a categoria não identifica ninguém.
   */
  async criarMotorista(usuarioId, { cnh, categoria_cnh, validade_cnh, observacoes }) {
    await executar(
      'INSERT INTO motoristas (usuario_id, cnh, categoria_cnh, validade_cnh, observacoes) VALUES (?,?,?,?,?)',
      [usuarioId, cifrar(cnh), categoria_cnh, validade_cnh, observacoes ?? null]);
  }

  async atualizarMotorista(usuarioId, d) {
    const existe = await consultarUm('SELECT 1 AS ok FROM motoristas WHERE usuario_id = ?', [usuarioId]);
    if (!existe) return;
    await executar(
      `UPDATE motoristas
          SET cnh = COALESCE(?, cnh), categoria_cnh = COALESCE(?, categoria_cnh),
              validade_cnh = COALESCE(?, validade_cnh), disponivel = COALESCE(?, disponivel),
              indisponivel_de = ?, indisponivel_ate = ?
        WHERE usuario_id = ?`,
      [d.cnh ? cifrar(d.cnh) : null, d.categoria_cnh ?? null, d.validade_cnh ?? null,
       d.disponivel ?? null, d.indisponivel_de ?? null, d.indisponivel_ate ?? null, usuarioId]);
  }

  async cnhsVencendo(dias = 60) {
    return consultar(
      `SELECT u.nome, m.validade_cnh
         FROM motoristas m JOIN usuarios u ON u.id = m.usuario_id
        WHERE m.validade_cnh <= DATE_ADD(CURDATE(), INTERVAL ? DAY)`, [dias]);
  }

  /**
   * RF014 - impedimentos do motorista para uma viagem.
   *
   * Devolve o motivo pelo qual ele não pode ser escalado no período, ou null
   * quando está livre. São três situações: marcado como indisponível de forma
   * permanente, dentro de um período de indisponibilidade, ou com a CNH
   * vencida na data da saída.
   */
  async impedimento(usuarioId, saida, retorno) {
    const m = await consultarUm(
      `SELECT u.nome, m.disponivel, m.indisponivel_de, m.indisponivel_ate, m.validade_cnh
         FROM usuarios u LEFT JOIN motoristas m ON m.usuario_id = u.id
        WHERE u.id = ?`, [usuarioId]);
    if (!m) return 'Motorista não encontrado';

    const inicio = String(saida).slice(0, 10);
    const fim = String(retorno || saida).slice(0, 10);

    /*
     * O período declarado tem precedência sobre a marca de indisponível.
     *
     * Antes, `disponivel = 0` bloqueava qualquer data e o período nem era
     * consultado: um motorista afastado por uma semana ficava fora da escala
     * para sempre. Desde o RF052 o próprio motorista informa o afastamento e
     * a data final é obrigatória, então quando há período é ele que vale.
     * A marca sozinha, sem datas, continua sendo um bloqueio sem prazo —
     * é como a Coordenação registra um afastamento indefinido.
     */
    const temPeriodo = Boolean(m.indisponivel_de || m.indisponivel_ate);

    if (m.disponivel === 0 && !temPeriodo) {
      return `${m.nome} consta como indisponível na escala`;
    }

    /* Os períodos se sobrepõem quando um começa antes do outro terminar. */
    if (temPeriodo) {
      const de = String(m.indisponivel_de || '0001-01-01').slice(0, 10);
      const ate = String(m.indisponivel_ate || '9999-12-31').slice(0, 10);
      if (de <= fim && ate >= inicio) {
        return `${m.nome} está indisponível de ${de} a ${ate}`;
      }
    }

    if (m.validade_cnh && m.validade_cnh < inicio) {
      return `A CNH de ${m.nome} vence em ${m.validade_cnh}, antes da data da viagem`;
    }
    return null;
  }
}

export const Usuario = new UsuarioModel();
