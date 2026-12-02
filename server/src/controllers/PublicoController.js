import bcrypt from 'bcryptjs';
import { Viagem } from '../models/Viagem.js';
import { Solicitacao } from '../models/Solicitacao.js';
import { Usuario } from '../models/Usuario.js';
import { Auditoria, Notificacao, Convite } from '../models/Sistema.js';
import { PERFIS_GESTAO } from '../utils/constantes.js';
import { validarCPF, validarCNH, validarTelefone } from '../utils/documentos.js';
import { validarSenha } from '../utils/senha.js';
import { erroValidacao, erroNaoEncontrado, erroConflito, ErroApp } from '../utils/ErroApp.js';

/**
 * Controller das rotas públicas, acessadas sem autenticação.
 * Atende o ator Passageiro, que entra por link ou QR Code (RF053 a RF055).
 */
export const PublicoController = {
  async mostrarViagem(req, res) {
    const viagem = await Viagem.buscarPorToken(req.params.token);
    if (!viagem) throw erroNaoEncontrado('Link inválido ou expirado');
    if (viagem.status === 'CANCELADA') throw new ErroApp('Esta viagem foi cancelada', 410);
    res.json(viagem);
  },

  /** RF053 - o passageiro se identifica por nome completo e CPF. */
  async confirmarPresenca(req, res) {
    const viagem = await Viagem.buscarPorToken(req.params.token);
    if (!viagem) throw erroNaoEncontrado('Link inválido');
    if (viagem.status === 'CANCELADA') throw new ErroApp('Viagem cancelada', 410);

    const nome = (req.body?.nome || '').trim();
    const presenca = req.body?.presenca !== false;

    /*
     * RNF003 - o CPF do passageiro é conferido pelos dígitos verificadores.
     *
     * Antes bastavam onze dígitos quaisquer. A diferença importa aqui mais
     * do que em outros campos: é este CPF que localiza a pessoa na viagem,
     * e um número inventado produzia a mensagem de "passageiro não
     * localizado", que faz pensar em erro do sistema e não de digitação.
     */
    if (!nome) throw erroValidacao('Informe o nome completo');
    const documento = validarCPF(req.body?.cpf);
    if (!documento.ok) throw erroValidacao(documento.erro);
    const cpf = documento.valor;

    const passageiro = await Solicitacao.localizarPassageiro(viagem.solicitacao_id, cpf, nome);
    if (!passageiro) {
      throw erroNaoEncontrado('Passageiro não localizado nesta viagem. Procure o responsável.');
    }

    /*
     * RF053 - endereço de quem confirmou, para a trilha de auditoria.
     *
     * O X-Forwarded-For traz a cadeia de endereços por onde a requisição
     * passou, da origem até o último proxy. O primeiro item é quem de fato
     * confirmou; os demais são a infraestrutura no caminho. O req.ip do
     * Express já faz essa leitura quando o servidor está configurado para
     * confiar no proxy, e o restante aqui é reserva para quando não está.
     */
    const encaminhado = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = req.ip || encaminhado || req.socket.remoteAddress || '';
    await Solicitacao.confirmarPresenca(passageiro.id, presenca, String(ip));

    // RF055 - o passageiro pode atualizar contato e preferências no ato
    if (req.body?.telefone || req.body?.email || req.body?.necessidades) {
      await Solicitacao.atualizarContatoPassageiro(passageiro.id, req.body);
    }

    const solicitacao = await Solicitacao.buscarPorId(viagem.solicitacao_id);
    const acao = presenca ? 'PRESENCA_CONFIRMADA' : 'PRESENCA_CANCELADA';
    await Solicitacao.registrarHistorico(viagem.solicitacao_id, null, acao, passageiro.nome);

    const titulo = presenca ? 'Presença confirmada' : 'Presença cancelada';
    await Notificacao.enviar(viagem.motorista_id, titulo, `${passageiro.nome} - viagem #${viagem.id}`);
    if (solicitacao) {
      await Notificacao.enviar(solicitacao.solicitante_id,
        presenca ? 'Passageiro confirmou presença' : 'Passageiro cancelou presença',
        `${passageiro.nome} - ${solicitacao.numero}`);
    }

    await Auditoria.registrar({
      usuarioNome: passageiro.nome, perfil: 'PASSAGEIRO',
      acao: presenca ? 'CONFIRMAR_PRESENCA' : 'CANCELAR_PRESENCA',
      entidade: 'Viagem', entidadeId: viagem.id, detalhes: passageiro.nome
    });

    res.json({ ok: true, passageiro: passageiro.nome, presenca });
  },

  /** RF037 - validação do convite de cadastro. */
  async mostrarConvite(req, res) {
    const convite = await Convite.valido(req.params.token);
    if (!convite) throw erroNaoEncontrado('Convite inválido ou expirado');
    res.json({ perfil: convite.perfil, email: convite.email });
  },

  /**
   * RF037 - cadastro do próprio usuário a partir do convite.
   *
   * O perfil vem do convite, nunca do formulário: é o que o critério chama de
   * permissões pré-definidas. Aceitar o perfil enviado pela tela deixaria
   * qualquer pessoa com um link de solicitante se cadastrar como motorista,
   * ou coisa pior, já que a rota é pública.
   *
   * Quando a Coordenação preencheu o e-mail ao gerar o convite, o cadastro
   * fica preso a ele. O convite nominal é para uma pessoa específica, e um
   * link repassado a terceiros não deve virar conta de outra pessoa.
   */
  async cadastrarPorConvite(req, res) {
    const convite = await Convite.valido(req.params.token);
    if (!convite) throw erroNaoEncontrado('Convite inválido ou expirado');

    const corpo = req.body || {};
    const nome = String(corpo.nome || '').trim();
    const email = String(corpo.email || '').trim().toLowerCase();
    const senha = String(corpo.senha || '');

    /* Identidade básica: nome completo, e-mail utilizável e senha própria. */
    if (nome.split(/\s+/).length < 2) {
      throw erroValidacao('Informe o nome completo, com sobrenome');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw erroValidacao('Informe um e-mail válido');
    }
    /* RNF007 - mesma política do primeiro acesso em diante. */
    const recusa = validarSenha(senha, { nome, email });
    if (recusa) throw erroValidacao(recusa);
    if (convite.email && convite.email.trim().toLowerCase() !== email) {
      throw erroValidacao(
        `Este convite foi enviado para ${convite.email}. Use esse e-mail ou peça um novo convite.`);
    }
    if (await Usuario.buscarPorEmail(email)) {
      throw erroConflito('Já existe uma conta com este e-mail');
    }

    /* O motorista só entra na escala com a habilitação registrada (RF014). */
    if (convite.perfil === 'MOTORISTA') {
      for (const [campo, rotulo] of [['cnh', 'número da CNH'],
        ['categoria_cnh', 'categoria da CNH'], ['validade_cnh', 'validade da CNH']]) {
        if (!corpo[campo]) throw erroValidacao(`Informe o ${rotulo}`);
      }
      const cnh = validarCNH(corpo.cnh);
      if (!cnh.ok) throw erroValidacao(cnh.erro);
      corpo.cnh = cnh.valor;
      if (String(corpo.validade_cnh).slice(0, 10) < new Date().toISOString().slice(0, 10)) {
        throw erroValidacao('A CNH informada está vencida');
      }
    }

    /*
     * O convite é queimado antes da conta nascer.
     *
     * Entre validar e gravar cabe um segundo envio do formulário — clique
     * duplo, reenvio da página. Com a marcação depois, as duas requisições
     * passariam pela validação e criariam duas contas com um convite só. O
     * UPDATE condicional só deixa a primeira seguir.
     */
    if (!(await Convite.marcarUsado(convite.id))) {
      throw erroConflito('Este convite acabou de ser utilizado');
    }

    const telefone = validarTelefone(corpo.telefone);
    if (!telefone.ok) throw erroValidacao(telefone.erro);

    const id = await Usuario.criar({
      nome,
      email,
      telefone: telefone.valor,
      perfil: convite.perfil,
      senha_hash: bcrypt.hashSync(senha, 10),
      /* Senha escolhida pela própria pessoa: não há troca obrigatória. */
      trocar_senha: 0
    });

    if (convite.perfil === 'MOTORISTA') await Usuario.criarMotorista(id, corpo);

    await Auditoria.registrar({
      usuarioId: id, usuarioNome: nome, perfil: convite.perfil,
      acao: 'CADASTRO_POR_CONVITE', entidade: 'Usuario', entidadeId: id,
      detalhes: `Cadastro concluído pelo convite criado por #${convite.criado_por ?? '-'}`
    });

    const gestores = await Usuario.idsPorPerfis(PERFIS_GESTAO);
    await Notificacao.enviarVarios(gestores, 'Novo cadastro por convite',
      `${nome} concluiu o cadastro como ${convite.perfil.toLowerCase()}.`);

    res.status(201).json({ ok: true, nome, email, perfil: convite.perfil });
  }
};
