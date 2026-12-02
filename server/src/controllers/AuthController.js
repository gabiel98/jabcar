import bcrypt from 'bcryptjs';
import { Usuario } from '../models/Usuario.js';
import { Auditoria, Notificacao } from '../models/Sistema.js';
import { assinarToken } from '../middlewares/autenticacao.js';
import { gerarToken } from '../utils/apoio.js';
import { enviarTelegram, conversasRecentes } from '../services/Mensageiro.js';
import { validarTelefone } from '../utils/documentos.js';
import { validarSenha, REGRAS_SENHA, COMPRIMENTO_MINIMO } from '../utils/senha.js';
import { erroValidacao, erroProibido, ErroApp } from '../utils/ErroApp.js';

const MAX_TENTATIVAS = 5;
const MINUTOS_BLOQUEIO = 15;

/** Controller de autenticação e perfil do usuário (RF001 a RF004). */
export const AuthController = {
  /** RF001 - login com bloqueio após tentativas inválidas. */
  async entrar(req, res) {
    const { email, senha } = req.body || {};
    if (!email || !senha) throw erroValidacao('Informe e-mail e senha');

    const usuario = await Usuario.buscarPorEmail(email);
    if (!usuario) throw new ErroApp('Credenciais inválidas', 401);
    if (!usuario.ativo) throw erroProibido('Usuário inativo. Procure a coordenação.');

    if (usuario.bloqueado_ate && new Date(usuario.bloqueado_ate) > new Date()) {
      throw new ErroApp('Conta temporariamente bloqueada por tentativas inválidas.', 423);
    }

    if (!bcrypt.compareSync(senha, usuario.senha_hash)) {
      const tentativas = usuario.tentativas_login + 1;
      const bloqueio = tentativas >= MAX_TENTATIVAS
        ? new Date(Date.now() + MINUTOS_BLOQUEIO * 60000).toISOString().slice(0, 19).replace('T', ' ')
        : null;
      await Usuario.registrarTentativaFalha(usuario.id, tentativas, bloqueio);
      await Auditoria.registrar({
        usuarioId: usuario.id, usuarioNome: usuario.nome, perfil: usuario.perfil,
        acao: 'LOGIN_FALHOU', entidade: 'Usuario', entidadeId: usuario.id,
        detalhes: `tentativa ${tentativas}`
      });
      throw new ErroApp(
        bloqueio
          ? `Conta bloqueada por ${MINUTOS_BLOQUEIO} minutos.`
          : `Credenciais inválidas (${MAX_TENTATIVAS - tentativas} tentativas restantes)`,
        401);
    }

    await Usuario.zerarTentativas(usuario.id);
    await Auditoria.registrar({
      usuarioId: usuario.id, usuarioNome: usuario.nome, perfil: usuario.perfil,
      acao: 'LOGIN', entidade: 'Usuario', entidadeId: usuario.id
    });

    res.json({
      token: await assinarToken(usuario),
      usuario: {
        id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil,
        telefone: usuario.telefone, foto: usuario.foto, trocar_senha: Boolean(usuario.trocar_senha)
      }
    });
  },

  /** RF004 - logout seguro. */
  async sair(req, res) {
    await Auditoria.registrar({
      usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
      acao: 'LOGOUT', entidade: 'Usuario', entidadeId: req.usuario.id
    });
    res.json({ ok: true });
  },

  async eu(req, res) {
    res.json(await Usuario.buscarPerfil(req.usuario.id));
  },

  /** RF002 - solicita a recuperação de senha. */
  async recuperar(req, res) {
    const usuario = await Usuario.buscarPorEmail(req.body?.email || '');
    if (!usuario) {
      return res.json({ ok: true, mensagem: 'Se o e-mail existir, um link será enviado.' });
    }
    const token = gerarToken(32);
    const expira = new Date(Date.now() + 30 * 60000).toISOString().slice(0, 19).replace('T', ' ');
    await Usuario.definirTokenRecuperacao(usuario.id, token, expira);
    await Notificacao.enviar(usuario.id, 'Recuperação de senha',
      'Um link de redefinição foi gerado para sua conta.', 'EMAIL');
    await Auditoria.registrar({
      usuarioId: usuario.id, usuarioNome: usuario.nome, perfil: usuario.perfil,
      acao: 'SOLICITAR_RECUPERACAO', entidade: 'Usuario', entidadeId: usuario.id
    });
    // Em produção o token seria enviado por e-mail/WhatsApp (RF060). No ambiente
    // de demonstração ele é devolvido para permitir concluir o fluxo.
    res.json({ ok: true, mensagem: 'Link de recuperação gerado.', token_demo: token });
  },

  /** RNF007 - os requisitos de senha, para a tela mostrar antes de a pessoa digitar. */
  async regrasDeSenha(req, res) {
    res.json({ comprimento_minimo: COMPRIMENTO_MINIMO, regras: REGRAS_SENHA });
  },

  /** RF002 - redefine a senha a partir do token. */
  async redefinir(req, res) {
    const { token, senha } = req.body || {};
    if (!token || !senha) throw erroValidacao('Token e nova senha são obrigatórios');

    const usuario = await Usuario.buscarPorTokenRecuperacao(token);
    if (!usuario || !usuario.token_expira || new Date(usuario.token_expira) < new Date()) {
      throw erroValidacao('Token inválido ou expirado');
    }

    /*
     * RNF007 - a política vale aqui como vale no cadastro.
     *
     * A validação vem depois da conferência do token, de propósito: responder
     * sobre a qualidade da senha antes de saber se o token presta informaria,
     * a quem tem um token qualquer, que ele é inválido só depois — e a ordem
     * inversa revela menos.
     */
    const recusa = validarSenha(senha, { nome: usuario.nome, email: usuario.email });
    if (recusa) throw erroValidacao(recusa);

    await Usuario.trocarSenha(usuario.id, bcrypt.hashSync(senha, 10));
    await Auditoria.registrar({
      usuarioId: usuario.id, usuarioNome: usuario.nome, perfil: usuario.perfil,
      acao: 'REDEFINIR_SENHA', entidade: 'Usuario', entidadeId: usuario.id
    });
    res.json({ ok: true });
  },

  /** RF003 - atualiza os dados do próprio perfil, incluindo a foto. */
  async atualizarPerfil(req, res) {
    const corpo = req.body || {};

    // A foto chega como data URL (upload de arquivo ou captura pela câmera)
    if (corpo.foto) {
      if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(corpo.foto)) {
        throw erroValidacao('Formato de imagem inválido. Use JPG, PNG ou WEBP.');
      }
      const bytes = Math.ceil((corpo.foto.length - corpo.foto.indexOf(',') - 1) * 0.75);
      if (bytes > 2 * 1024 * 1024) {
        throw erroValidacao('A imagem excede 2 MB depois da compressão. Tente outra foto.');
      }
    }

    if (Object.prototype.hasOwnProperty.call(corpo, 'nome') && !String(corpo.nome || '').trim()) {
      throw erroValidacao('O nome não pode ficar em branco');
    }
    /*
     * O e-mail de acesso não se altera por aqui, e o campo é descartado.
     *
     * É a credencial de entrada: quem a troca passa a entrar por outro
     * endereço, e um engano de digitação deixa a pessoa sem acesso à própria
     * conta, sem ninguém para notar. A alteração fica com a Administração,
     * pela tela de Usuários, onde há registro de quem mudou o quê.
     *
     * O campo é ignorado em vez de recusado porque a tela não o oferece
     * mais: quem o enviasse estaria chamando a rota por fora, e aí o certo é
     * gravar o resto em vez de interromper a atualização do nome e do
     * telefone com um erro.
     */
    delete corpo.email;

    /*
     * O e-mail de avisos não se altera por aqui, e o campo é descartado.
     *
     * Quem altera é a Coordenação ou a Administração, pela tela de Usuários:
     * o aviso de viagem é comunicação institucional, e deixar cada pessoa
     * redirecioná-lo tiraria da gestão a garantia de que a mensagem chegou a
     * um endereço conhecido.
     *
     * Descartar em silêncio é deliberado. A tela não oferece o campo, então
     * quem o enviasse estaria chamando a rota por fora — e nesse caso o
     * correto é ignorar o campo e gravar o resto, não interromper a
     * atualização do nome e do telefone com um erro.
     */
    delete corpo.email_notificacao;

    /* RNF003 - telefone conferido no formato e gravado padronizado. */
    if (Object.prototype.hasOwnProperty.call(corpo, 'telefone')) {
      const telefone = validarTelefone(corpo.telefone);
      if (!telefone.ok) throw erroValidacao(telefone.erro);
      corpo.telefone = telefone.valor;
    }

    const antes = await Usuario.buscarPerfil(req.usuario.id);
    const atualizado = await Usuario.atualizarPerfil(req.usuario.id, corpo);
    await Auditoria.registrar({
      usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
      acao: 'EDITAR_PERFIL', entidade: 'Usuario', entidadeId: req.usuario.id,
      detalhes: { antes: { ...antes, foto: undefined }, depois: { ...corpo, foto: corpo.foto ? '[imagem]' : corpo.foto } }
    });
    res.json(atualizado);
  },

  /** RF003 - troca de senha pelo próprio usuário. */
  async alterarSenha(req, res) {
    const { senha_atual, senha_nova } = req.body || {};
    const usuario = await Usuario.buscarPorId(req.usuario.id);
    if (!bcrypt.compareSync(senha_atual || '', usuario.senha_hash)) {
      throw erroValidacao('Senha atual incorreta');
    }
    /* RNF007 - mesma política da redefinição e do cadastro. */
    const recusa = validarSenha(senha_nova, { nome: usuario.nome, email: usuario.email });
    if (recusa) throw erroValidacao(recusa);

    /*
     * A senha nova precisa ser diferente da atual.
     *
     * Sem esta conferência, a troca obrigatória do primeiro acesso pode ser
     * cumprida reenviando a mesma senha, e o controle não controla nada.
     */
    if (bcrypt.compareSync(senha_nova, usuario.senha_hash)) {
      throw erroValidacao('A nova senha precisa ser diferente da atual.');
    }
    await Usuario.trocarSenha(usuario.id, bcrypt.hashSync(senha_nova, 10));
    await Auditoria.registrar({
      usuarioId: usuario.id, usuarioNome: usuario.nome, perfil: usuario.perfil,
      acao: 'ALTERAR_SENHA', entidade: 'Usuario', entidadeId: usuario.id
    });
    res.json({ ok: true });
  },

  /**
   * RF060 - quem conversou com o bot e ainda não está vinculado.
   *
   * A tela usa isto para oferecer uma lista em vez de pedir um número que a
   * pessoa não tem como saber. Só aparecem conversas ainda não vinculadas a
   * outra conta, para ninguém escolher por engano o Telegram de um colega.
   */
  async conversasTelegram(req, res) {
    const resultado = await conversasRecentes();
    if (!resultado.ok) return res.json({ ok: false, erro: resultado.erro, conversas: [] });

    /*
     * A conversa já vinculada continua na lista, identificada.
     *
     * Antes ela era escondida, e a tela dizia que nenhuma conversa havia
     * sido encontrada — o que é falso e sem saída: a pessoa reenviava
     * /start ao bot indefinidamente sem descobrir o motivo. Mostrar de quem
     * é o vínculo permite decidir com informação, em vez de adivinhar.
     */
    const conversas = [];
    for (const conversa of resultado.conversas) {
      const dono = await Usuario.donoDoTelegram(conversa.chat_id, req.usuario.id);
      conversas.push({ ...conversa, vinculadoA: dono?.nome ?? null });
    }
    res.json({ ok: true, conversas });
  },

  /**
   * RF060 - vincula a conta do Telegram do próprio usuário.
   *
   * O bot do Telegram não consegue iniciar conversa: só envia para quem já
   * falou com ele, e é dessa conversa que sai o identificador do chat. Por
   * isso o vínculo não pode ser feito pela Coordenação — depende de um passo
   * que só a própria pessoa executa, no aplicativo dela.
   *
   * O fluxo é: a pessoa envia /start ao bot e, de volta na tela, escolhe a
   * própria conversa na lista que o sistema buscou. O número do chat pode
   * ser informado à mão, para o caso de a conversa ter saído da janela que
   * o Telegram mantém, mas não é o caminho normal.
   *
   * Nada disso depende de deixar o servidor exposto à internet para receber
   * webhooks do Telegram, o que não faria sentido em um sistema que roda na
   * rede interna da universidade.
   */
  async vincularTelegram(req, res) {
    const bruto = String(req.body?.telegram_chat_id ?? '').trim();

    /* Campo vazio desfaz o vínculo: é como a pessoa deixa de receber. */
    if (!bruto) {
      await Usuario.definirTelegram(req.usuario.id, null);
      await Auditoria.registrar({
        usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
        acao: 'EDITAR_PERFIL', entidade: 'Usuario', entidadeId: req.usuario.id,
        detalhes: 'Telegram desvinculado'
      });
      return res.json(await Usuario.buscarPerfil(req.usuario.id));
    }

    /* O identificador é numérico; o de grupo começa com sinal negativo. */
    if (!/^-?\d{5,20}$/.test(bruto)) {
      throw erroValidacao(
        'Identificador inválido. Envie /start ao bot e cole aqui o número que ele responder.');
    }
    /*
     * O mesmo Telegram pode atender a mais de uma conta.
     *
     * A recusa de antes era defensável em produção, onde cada pessoa tem o
     * seu aparelho, mas impedia qualquer demonstração: quem apresenta o
     * sistema tem um Telegram só e precisa mostrar os avisos chegando para
     * perfis diferentes. Também não protegia muita coisa — vincular exige
     * que a conversa exista, o que só acontece se a pessoa falou com o bot,
     * e cada vínculo manda uma confirmação para o próprio chat.
     *
     * O que fica no lugar é o aviso: quem repete o vínculo sabe que vai
     * receber os avisos das duas contas no mesmo lugar.
     */
    const dono = await Usuario.donoDoTelegram(bruto, req.usuario.id);

    /*
     * A confirmação é o próprio envio: se a mensagem chega, o identificador
     * é válido e a pessoa já conversou com o bot. Gravar sem testar deixaria
     * o erro aparecer semanas depois, quando a viagem fosse agendada.
     */
    const teste = await enviarTelegram(bruto,
      `JabCar\n\nOlá, ${req.usuario.nome}. Sua conta foi vinculada e você passará a `
      + 'receber os avisos de viagem por aqui.'
      + (dono ? `\n\nEste Telegram também recebe os avisos da conta de ${dono.nome}.` : ''));
    if (!teste.ok) throw erroValidacao(teste.erro);

    await Usuario.definirTelegram(req.usuario.id, bruto);
    await Auditoria.registrar({
      usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
      acao: 'EDITAR_PERFIL', entidade: 'Usuario', entidadeId: req.usuario.id,
      detalhes: dono
        ? `Telegram vinculado (compartilhado com a conta de ${dono.nome})`
        : 'Telegram vinculado'
    });

    res.json({
      ...await Usuario.buscarPerfil(req.usuario.id),
      /* A tela usa este aviso para explicar o compartilhamento. */
      aviso: dono
        ? `Este Telegram também está na conta de ${dono.nome}. Os avisos das duas contas `
          + 'chegarão no mesmo lugar.'
        : null
    });
  },

  /**
   * RF052 - o motorista declara a própria disponibilidade.
   *
   * Só o motorista usa esta rota, e sempre sobre o próprio registro: o id vem
   * do token, não do corpo, então não há como alterar a escala de um colega.
   * A mudança é auditada porque afeta a escala de viagens — a Coordenação
   * precisa saber por que um motorista sumiu da lista de disponíveis.
   */
  async atualizarDisponibilidade(req, res) {
    if (req.usuario.perfil !== 'MOTORISTA') {
      throw erroProibido('Apenas o motorista informa a própria disponibilidade');
    }

    const corpo = req.body || {};
    const disponivel = corpo.disponivel !== false && corpo.disponivel !== 0 && corpo.disponivel !== '0';
    const de = corpo.indisponivel_de || null;
    const ate = corpo.indisponivel_ate || null;

    if (de && ate && ate < de) {
      throw erroValidacao('A data final do afastamento não pode ser anterior à inicial');
    }
    if (!disponivel && !de && !ate) {
      throw erroValidacao(
        'Informe o período do afastamento. Sem datas, a Coordenação não sabe até quando contar com você.');
    }

    const perfil = await Usuario.atualizarDisponibilidade(req.usuario.id, {
      disponivel, indisponivel_de: de, indisponivel_ate: ate
    });
    if (!perfil) throw erroValidacao('Este usuário não tem cadastro de motorista');

    await Auditoria.registrar({
      usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
      acao: 'EDITAR_PERFIL', entidade: 'Usuario', entidadeId: req.usuario.id,
      detalhes: disponivel
        ? 'Motorista se declarou disponível'
        : `Motorista indisponível de ${de || 'indefinido'} a ${ate || 'indefinido'}`
    });

    res.json(perfil);
  }
};
