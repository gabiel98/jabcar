import bcrypt from 'bcryptjs';
import { ControllerBase } from './ControllerBase.js';
import { Usuario } from '../models/Usuario.js';
import {
  Auditoria, Notificacao, Regra, Permissao, CadastroAuxiliar, Convite, TemplateNotificacao
} from '../models/Sistema.js';
import { gerarToken } from '../utils/apoio.js';
import { validarCNH, validarTelefone } from '../utils/documentos.js';
import { ambiente } from '../config/ambiente.js';
import { enviarTelegram, enviarEmail, estadoProvedores } from '../services/Mensageiro.js';
import { SENHA_PADRAO, PERFIS, temAcessoTotal } from '../utils/constantes.js';
import { erroValidacao, erroProibido, erroNaoEncontrado, erroConflito } from '../utils/ErroApp.js';

/** Recursos que o Administrador pode habilitar/desabilitar por perfil (RF006). */
export const RECURSOS = [
  'frota', 'manutencao', 'abastecimento', 'licenciamento',
  'operacional', 'usuarios', 'relatorios', 'configuracoes'
];

async function auditar(req, acao, entidade, id, detalhes) {
  await Auditoria.registrar({
    usuarioId: req.usuario.id, usuarioNome: req.usuario.nome, perfil: req.usuario.perfil,
    acao, entidade, entidadeId: id, detalhes
  });
}

/** Controller de gestão de usuários e motoristas (RF014). */
export const UsuarioController = {
  async listar(req, res) {
    const lista = await Usuario.listarComMotorista({ perfil: req.query.perfil, ativo: req.query.ativo });
    // O Desenvolvedor/Tester nunca aparece para os demais tipos de usuário
    if (temAcessoTotal(req.usuario.perfil)) return res.json(lista);
    res.json(lista.filter((u) => u.perfil !== PERFIS.DESENVOLVEDOR));
  },

  async criar(req, res) {
    const corpo = req.body || {};
    if (!corpo.nome || !corpo.email || !corpo.perfil) {
      throw erroValidacao('Nome, e-mail e perfil são obrigatórios');
    }
    if (temAcessoTotal(corpo.perfil) && !temAcessoTotal(req.usuario.perfil)) {
      throw erroProibido('Apenas o Administrador cria perfis administrativos');
    }
    if (await Usuario.buscarPorEmail(corpo.email)) {
      throw erroConflito('Já existe um usuário com este e-mail');
    }
    if (corpo.perfil === 'MOTORISTA') {
      for (const campo of ['cnh', 'categoria_cnh', 'validade_cnh']) {
        if (!corpo[campo]) throw erroValidacao(`Campo obrigatório para motorista: ${campo}`);
      }
      /* RNF003 - a CNH tem dígitos verificadores e eles são conferidos. */
      const cnh = validarCNH(corpo.cnh);
      if (!cnh.ok) throw erroValidacao(cnh.erro);
      corpo.cnh = cnh.valor;
    }

    const telefone = validarTelefone(corpo.telefone);
    if (!telefone.ok) throw erroValidacao(telefone.erro);
    corpo.telefone = telefone.valor;

    /*
     * RF002 - escolher a senha inicial é privilégio da Administração.
     *
     * Sem esta linha, a restrição posta na rota de redefinição seria
     * contornável pelo cadastro: bastaria criar o usuário já com uma senha
     * conhecida. Para a Coordenação, a conta nasce sempre com a senha padrão
     * institucional, que o próprio usuário é obrigado a trocar no primeiro
     * acesso — de modo que ninguém além dele conhece a senha em uso.
     */
    const senhaEscolhida = temAcessoTotal(req.usuario.perfil) ? corpo.senha : null;
    const senha = senhaEscolhida || SENHA_PADRAO;
    const id = await Usuario.criar({
      nome: corpo.nome, email: corpo.email, telefone: corpo.telefone,
      perfil: corpo.perfil, senha_hash: bcrypt.hashSync(senha, 10), trocar_senha: 1
    });

    if (corpo.perfil === 'MOTORISTA') await Usuario.criarMotorista(id, corpo);

    await auditar(req, 'CRIAR', 'Usuário', id, { nome: corpo.nome, perfil: corpo.perfil });
    /*
     * A senha provisória volta para a tela apenas quando foi o sistema que a
     * definiu — é o único momento em que quem cadastrou precisa saber o valor
     * para repassá-lo. Quando o Administrador escolheu a senha, ele já a
     * conhece, e devolvê-la seria reescrevê-la na resposta sem necessidade.
     */
    res.status(201).json({ id, senha_provisoria: senhaEscolhida ? undefined : senha });
  },

  async atualizar(req, res) {
    const usuario = await Usuario.buscarPorId(req.params.id);
    if (!usuario) throw erroNaoEncontrado('Usuário não encontrado');
    if (temAcessoTotal(usuario.perfil) && !temAcessoTotal(req.usuario.perfil)) throw erroProibido();

    const corpo = req.body || {};
    const novoPerfil = corpo.perfil && corpo.perfil !== usuario.perfil ? corpo.perfil : null;

    if (novoPerfil) {
      // Somente perfis administrativos alteram o tipo de acesso de alguém
      if (!temAcessoTotal(req.usuario.perfil)) {
        throw erroProibido('Apenas o Administrador pode alterar o perfil de acesso');
      }
      if (!Object.values(PERFIS).includes(novoPerfil)) {
        throw erroValidacao('Perfil de acesso inválido');
      }
      // Proteção 1 - ninguém rebaixa a si mesmo e perde o próprio acesso
      if (usuario.id === req.usuario.id) {
        throw erroValidacao('Você não pode alterar o seu próprio perfil de acesso');
      }
      // Proteção 2 - o sistema não pode ficar sem Administrador
      if (usuario.perfil === PERFIS.ADMIN && novoPerfil !== PERFIS.ADMIN) {
        const restantes = await Usuario.contarAdministradoresAtivos(usuario.id);
        if (restantes === 0) {
          throw erroConflito(
            'Este é o único Administrador ativo do sistema. '
            + 'Promova outro usuário a Administrador antes de rebaixar este.');
        }
      }
      // Proteção 3 - motorista exige os dados da habilitação
      if (novoPerfil === PERFIS.MOTORISTA) {
        for (const campo of ['cnh', 'categoria_cnh', 'validade_cnh']) {
          if (!corpo[campo]) throw erroValidacao(`Campo obrigatório para motorista: ${campo}`);
        }
      }
    }

    // A mesma regra vale ao inativar: não se pode desligar o último Administrador
    const vaiInativar = corpo.ativo !== undefined && Number(corpo.ativo) === 0 && usuario.ativo;
    if (vaiInativar && usuario.perfil === PERFIS.ADMIN) {
      const restantes = await Usuario.contarAdministradoresAtivos(usuario.id);
      if (restantes === 0) {
        throw erroConflito(
          'Este é o único Administrador ativo do sistema e não pode ser inativado.');
      }
    }

    /*
     * O e-mail de acesso é credencial, e só a Administração a altera.
     *
     * A Coordenação administra o cadastro — nome, telefone, situação, e o
     * endereço para onde vão os avisos — mas trocar o e-mail de acesso é
     * trocar a credencial de entrada de outra pessoa, o que muda quem
     * consegue entrar na conta. Fica com quem responde pelo acesso.
     *
     * A comparação ignora diferença de caixa e espaço em volta: salvar o
     * formulário sem tocar no campo reenvia o mesmo valor, e um "Admin@" que
     * virou "admin@" no caminho não é uma alteração que deva ser recusada.
     */
    const emailEnviado = String(corpo.email ?? usuario.email).trim().toLowerCase();
    const emailAtual = String(usuario.email).trim().toLowerCase();
    if (emailEnviado !== emailAtual && !temAcessoTotal(req.usuario.perfil)) {
      throw erroProibido('Apenas o Administrador pode alterar o e-mail de acesso');
    }

    /*
     * RF060 - o endereço de avisos pode ser definido pela gestão.
     *
     * Cada pessoa altera o próprio em Meu perfil. Aqui a Coordenação e a
     * Administração alteram o de qualquer usuário, o que cobre dois casos
     * reais: o motorista que não acessa o sistema para configurar nada, e a
     * pessoa cujo endereço institucional mudou sem que ela tenha percebido
     * que parou de receber aviso de viagem.
     *
     * A restrição de quem pode fazer isso não está escrita aqui: a rota
     * exige perfil de gestão e o recurso "usuarios", que é o mesmo controle
     * que protege o cadastro inteiro. Repetir a regra neste ponto criaria um
     * segundo lugar para mantê-la, e dois lugares divergem com o tempo.
     *
     * Endereço mal escrito é recusado agora, enquanto alguém está olhando:
     * na entrega ele falharia em silêncio, e a pessoa deixaria de receber
     * sem saber por quê.
     */
    let emailAviso = usuario.email_notificacao ?? null;
    if (Object.prototype.hasOwnProperty.call(corpo, 'email_notificacao')) {
      const alternativo = String(corpo.email_notificacao || '').trim();
      if (alternativo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(alternativo)) {
        throw erroValidacao('O e-mail para avisos não parece um endereço válido');
      }
      emailAviso = alternativo || null;
    }

    await Usuario.atualizar(usuario.id, {
      nome: corpo.nome ?? usuario.nome,
      email: corpo.email ?? usuario.email,
      email_notificacao: emailAviso,
      telefone: corpo.telefone ?? null,
      ativo: corpo.ativo ?? usuario.ativo,
      ...(novoPerfil ? { perfil: novoPerfil } : {})
    });

    const perfilFinal = novoPerfil || usuario.perfil;
    if (perfilFinal === PERFIS.MOTORISTA) {
      // Ao virar motorista o cadastro da habilitação é criado; nos demais casos, atualizado
      const jaEra = usuario.perfil === PERFIS.MOTORISTA;
      if (jaEra) await Usuario.atualizarMotorista(usuario.id, corpo);
      else await Usuario.criarMotorista(usuario.id, corpo);
    }

    if (novoPerfil) {
      await Notificacao.enviar(usuario.id, 'Seu perfil de acesso mudou',
        `Seu acesso passou de ${usuario.perfil} para ${novoPerfil}. `
        + 'Entre novamente para que a alteração tenha efeito.');
      await auditar(req, 'ALTERAR_PERFIL', 'Usuário', usuario.id,
        { de: usuario.perfil, para: novoPerfil });
    }

    await auditar(req, 'EDITAR', 'Usuário', usuario.id,
      { antes: { nome: usuario.nome, perfil: usuario.perfil, ativo: usuario.ativo }, depois: corpo });
    res.json({ ok: true, perfil: perfilFinal });
  },

  /**
   * RF002 - redefinição pela Administração.
   *
   * A conta volta para a senha padrão institucional e o sistema passa a
   * exigir a troca no próximo acesso, em uma única gravação. Quem pode
   * chamar esta rota está declarado em admin.routes.js, onde fica o controle
   * de acesso de todas as rotas: repetir a regra aqui criaria um segundo
   * lugar para mantê-la, e dois lugares divergem com o tempo.
   *
   * A exceção abaixo não é controle de perfil, é proteção entre pares: ela
   * impede que um perfil administrativo seja redefinido por quem não tem o
   * mesmo nível de acesso. Hoje a rota já exige acesso total, de modo que a
   * condição nunca se cumpre — ela permanece porque a regra de quem acessa a
   * rota pode mudar, e a de quem pode mexer numa conta administrativa não.
   */
  async resetarSenha(req, res) {
    const usuario = await Usuario.buscarPorId(req.params.id);
    if (!usuario) throw erroNaoEncontrado('Usuário não encontrado');
    if (temAcessoTotal(usuario.perfil) && !temAcessoTotal(req.usuario.perfil)) {
      throw erroProibido();
    }
    await Usuario.trocarSenha(usuario.id, bcrypt.hashSync(SENHA_PADRAO, 10), { exigirTroca: true });
    await Notificacao.enviar(usuario.id, 'Sua senha foi redefinida',
      `A Administração redefiniu a sua senha para a padrão institucional. `
      + 'No próximo acesso o sistema vai pedir que você defina uma senha pessoal. '
      + 'Se não foi você quem solicitou, procure a Coordenação de Transporte.');
    await auditar(req, 'RESETAR_SENHA', 'Usuário', usuario.id, 'Senha redefinida para o padrão institucional');
    res.json({ senha_provisoria: SENHA_PADRAO });
  }
};

/** Controller dos convites de cadastro por link (RF037). */
export const ConviteController = {
  async listar(req, res) {
    res.json(await Convite.listar({}, 'id DESC'));
  },

  async criar(req, res) {
    const { perfil, email, dias } = req.body || {};
    if (!['SOLICITANTE', 'MOTORISTA'].includes(perfil)) throw erroValidacao('Perfil inválido para convite');

    const token = gerarToken(28);
    const expira = new Date(Date.now() + (Number(dias) || 7) * 86400000)
      .toISOString().slice(0, 19).replace('T', ' ');
    await Convite.criar({ token, perfil, email: email || null, expira_em: expira, criado_por: req.usuario.id });
    await auditar(req, 'CRIAR_CONVITE', 'Convite', null, { perfil, email });

    res.status(201).json({ token, expira_em: expira, link: `/cadastro/${token}` });
  }
};

/** Controller de permissões por perfil (RF006). */
export const PermissaoController = {
  async listar(req, res) {
    res.json(await Permissao.listar());
  },

  /**
   * Recursos liberados para o perfil de quem está logado.
   * A interface usa isso para esconder do menu o que estiver desativado.
   */
  async minhas(req, res) {
    if (temAcessoTotal(req.usuario.perfil)) {
      return res.json(Object.fromEntries(RECURSOS.map((r) => [r, true])));
    }
    const registros = await Permissao.listar({ perfil: req.usuario.perfil });
    const mapa = Object.fromEntries(RECURSOS.map((r) => [r, true]));
    for (const registro of registros) mapa[registro.recurso] = Boolean(registro.habilitado);
    res.json(mapa);
  },

  async definir(req, res) {
    const { perfil, recurso, habilitado } = req.body || {};
    if (!perfil || !recurso) throw erroValidacao('Perfil e recurso são obrigatórios');
    await Permissao.definir(perfil, recurso, habilitado);
    await auditar(req, 'ALTERAR_PERMISSAO', 'Permissão', null, { perfil, recurso, habilitado });
    res.json({ ok: true });
  }
};

/** Controller da trilha de auditoria (RF007). */
export const AuditoriaController = {
  async listar(req, res) {
    res.json(await Auditoria.filtrar(req.query));
  },

  /** Alimenta os seletores de filtro da tela. */
  async opcoes(req, res) {
    res.json(await Auditoria.opcoesDeFiltro());
  }
};

/** Controller das regras e parâmetros do sistema (RF009, RF036). */
export const RegraController = {
  async listar(req, res) {
    res.json(await Regra.listar());
  },

  async definir(req, res) {
    const { chave, valor, descricao, vigencia, motivo } = req.body || {};
    if (!chave) throw erroValidacao('Chave obrigatória');
    /* O motivo entra no histórico da regra, que é critério de aceitação. */
    if (!motivo || !String(motivo).trim()) throw erroValidacao('Informe o motivo da alteração');
    if (vigencia && !/^\d{4}-\d{2}-\d{2}$/.test(vigencia)) {
      throw erroValidacao('Data de vigência inválida');
    }

    const atual = await Regra.buscarPor('chave', chave);
    const regra = await Regra.definir(chave, valor, {
      descricao, vigencia, motivo: String(motivo).trim(), usuario: req.usuario
    });
    await auditar(req, 'ALTERAR_REGRA', 'Regra', regra.id,
      { chave, de: atual?.valor, para: regra.valor, vigencia: regra.vigencia, motivo });
    res.json(regra);
  },

  async alterarAtivacao(req, res) {
    const { ativa, motivo } = req.body || {};
    if (typeof ativa !== 'boolean') throw erroValidacao('Informe se a regra fica ativa');
    if (!motivo || !String(motivo).trim()) throw erroValidacao('Informe o motivo da alteração');

    const regra = await Regra.alterarAtivacao(req.params.id, ativa, {
      motivo: String(motivo).trim(), usuario: req.usuario
    });
    if (!regra) throw erroNaoEncontrado('Regra não encontrada');
    await auditar(req, ativa ? 'ATIVAR_REGRA' : 'INATIVAR_REGRA', 'Regra', regra.id,
      { chave: regra.chave, motivo });
    res.json(regra);
  },

  async remover(req, res) {
    const { motivo } = req.body || {};
    if (!motivo || !String(motivo).trim()) throw erroValidacao('Informe o motivo da exclusão');

    const regra = await Regra.removerComHistorico(req.params.id, {
      motivo: String(motivo).trim(), usuario: req.usuario
    });
    if (!regra) throw erroNaoEncontrado('Regra não encontrada');
    await auditar(req, 'EXCLUIR_REGRA', 'Regra', regra.id, { chave: regra.chave, motivo });
    res.json({ ok: true });
  },

  async historico(req, res) {
    res.json(await Regra.historico(req.params.chave));
  }
};

/** Controller dos cadastros auxiliares (RF043). */
class CadastroAuxiliarController extends ControllerBase {
  constructor() {
    super(CadastroAuxiliar, 'Cadastro auxiliar', ['grupo']);
    this.listar = this.listar.bind(this);
    this.atualizar = this.atualizar.bind(this);
    this.remover = this.remover.bind(this);
  }

  /** A listagem traz a contagem de uso para a tela sinalizar o que está travado. */
  async listar(req, res) {
    res.json(await CadastroAuxiliar.listarComUso(req.query.grupo || null));
  }

  /**
   * Grupo e valor são obrigatórios e vão gravados sem espaços nas pontas.
   *
   * Estes itens viram o rótulo exibido em outras telas e o conteúdo de colunas
   * de texto de veículos, taxas e eventos. Um item em branco produziria uma
   * opção invisível na lista, e " Diesel" conviveria com "Diesel" como se
   * fossem combustíveis diferentes — a comparação de uso é por texto exato.
   */
  async antesDeCriar(dados) {
    const grupo = String(dados?.grupo ?? '').trim();
    const valor = String(dados?.valor ?? '').trim();
    if (!grupo) throw erroValidacao('Informe o grupo do item');
    if (!valor) throw erroValidacao('Informe o valor do item');
    return { ...dados, grupo, valor };
  }

  /**
   * Renomear um item leva junto os registros que o utilizam.
   *
   * Sem isso, corrigir "Caminhoneta" para "Caminhonete" deixaria todo veículo
   * já cadastrado apontando para um valor que saiu da lista.
   */
  async atualizar(req, res) {
    const valor = String(req.body?.valor || '').trim();
    if (!valor) throw erroValidacao('Informe o novo valor');

    const resultado = await CadastroAuxiliar.renomear(req.params.id, valor);
    if (!resultado) throw erroNaoEncontrado('Item não encontrado');

    await auditar(req, 'EDITAR', 'Cadastro auxiliar', Number(req.params.id),
      { grupo: resultado.grupo, de: resultado.anterior, para: valor, registros_atualizados: resultado.propagados });
    res.json(resultado);
  }

  /** Item em uso não é removido: a lista perderia o rótulo de registros existentes. */
  async remover(req, res) {
    const item = await CadastroAuxiliar.buscarPorId(req.params.id);
    if (!item) throw erroNaoEncontrado('Item não encontrado');

    const usos = await CadastroAuxiliar.usos(item.grupo, item.valor);
    if (usos.length) {
      const detalhe = usos
        .map((u) => `${u.total} ${u.rotulo}${u.total > 1 ? 's' : ''}`)
        .join(' e ');
      throw erroConflito(
        `"${item.valor}" está em uso por ${detalhe}. Renomeie o item ou altere esses registros antes de excluir.`);
    }

    await CadastroAuxiliar.remover(item.id);
    await auditar(req, 'EXCLUIR', 'Cadastro auxiliar', item.id, { grupo: item.grupo, valor: item.valor });
    res.json({ ok: true });
  }
}

/**
 * Controller do ator Sistema (RF056 a RF058).
 *
 * Expõe o mesmo serviço que o agendador chama sozinho. A contagem devolvida é
 * o número de ações tomadas no ciclo, que é o que permite verificar o efeito
 * sem ir conferir tabela por tabela.
 */
export const SistemaController = {
  async executarRotinas(req, res) {
    const { executarRotinas } = await import('../services/RotinasSistema.js');
    const acoes = await executarRotinas();
    res.json({ acoes, executado_em: new Date().toISOString() });
  }
};

/**
 * Controller dos canais externos de notificação (RF060).
 *
 * Reúne as três coisas que o requisito pede: o estado das credenciais, os
 * modelos de mensagem e o log de envio. As credenciais em si não passam por
 * aqui — ficam no arquivo de configuração do servidor, e esta tela apenas
 * informa se estão presentes e permite disparar um teste.
 */
export const CanalController = {
  async estado(req, res) {
    const [resumo, falhas] = await Promise.all([
      Notificacao.resumoDeEnvios(),
      Notificacao.falhasDeEnvio(10)
    ]);
    res.json({
      provedores: estadoProvedores(),
      bot: ambiente.telegram.usuario || null,
      resumo,
      falhas
    });
  },

  async historico(req, res) {
    res.json(await Notificacao.historicoDeEnvios());
  },

  async listarTemplates(req, res) {
    res.json(await TemplateNotificacao.listar());
  },

  async atualizarTemplate(req, res) {
    const corpo = req.body || {};
    if (corpo.assunto !== undefined && !String(corpo.assunto).trim()) {
      throw erroValidacao('O assunto não pode ficar em branco');
    }
    if (corpo.corpo !== undefined && !String(corpo.corpo).trim()) {
      throw erroValidacao('O texto da mensagem não pode ficar em branco');
    }

    const modelo = await TemplateNotificacao.atualizarTexto(req.params.chave, {
      assunto: corpo.assunto,
      corpo: corpo.corpo,
      corpoTelegram: corpo.corpo_telegram,
      ativo: corpo.ativo
    });
    if (!modelo) throw erroNaoEncontrado('Modelo de mensagem não encontrado');

    await auditar(req, 'EDITAR', 'Modelo de mensagem', modelo.id, { chave: modelo.chave });
    res.json(modelo);
  },

  /**
   * Envio de teste, para conferir a configuração sem esperar um evento real.
   *
   * O destino não vem do corpo da requisição: é o contato de quem está
   * logado. Aceitar um destino arbitrário transformaria a tela de
   * administração em um disparador de mensagens para terceiros.
   */
  async testar(req, res) {
    const canal = String(req.body?.canal || '').toUpperCase();
    if (!['TELEGRAM', 'EMAIL'].includes(canal)) {
      throw erroValidacao('Canal inválido: use TELEGRAM ou EMAIL');
    }

    const usuario = await Usuario.buscarPorId(req.usuario.id);
    const destino = canal === 'TELEGRAM' ? usuario.telegram_chat_id : usuario.email;
    if (!destino) {
      throw erroValidacao(canal === 'TELEGRAM'
        ? 'Vincule sua conta do Telegram em Meu perfil antes de testar'
        : 'Seu cadastro não tem e-mail');
    }

    const texto = `Teste de configuração do JabCar, enviado por ${req.usuario.nome} `
      + `em ${new Date().toLocaleString('pt-BR')}.`;
    const resultado = canal === 'TELEGRAM'
      ? await enviarTelegram(destino, `JabCar\n\n${texto}`)
      : await enviarEmail(destino, 'JabCar — teste de configuração', texto);

    /* O teste também entra no log: é um envio como qualquer outro. */
    const id = await Notificacao.enfileirar(req.usuario.id,
      'JabCar — teste de configuração', texto, canal, destino);
    await Notificacao.registrarTentativa(id, { ok: resultado.ok, erro: resultado.erro });

    res.json({ ...resultado, canal, destino });
  }
};

/** Controller das notificações do usuário (RF056). */
export const NotificacaoController = {
  async listar(req, res) {
    res.json(await Notificacao.doUsuario(req.usuario.id));
  },

  async marcarLidas(req, res) {
    await Notificacao.marcarTodasLidas(req.usuario.id);
    res.json({ ok: true });
  },

  /** RF054 - log dos avisos enviados a passageiros, por canal externo. */
  async externas(req, res) {
    res.json(await Notificacao.externas());
  }
};

export const cadastroAuxiliarController = new CadastroAuxiliarController();
