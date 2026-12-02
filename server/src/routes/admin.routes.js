import { Router } from 'express';
import {
  UsuarioController, ConviteController, PermissaoController, AuditoriaController,
  RegraController, NotificacaoController, SistemaController, CanalController,
  cadastroAuxiliarController
} from '../controllers/AdminController.js';
import {
  permitir, escritaRestrita, escritaExigeRecurso, exigirRecurso, PERFIS_GESTAO
} from '../middlewares/autenticacao.js';
import { PERFIS_TOTAIS } from '../utils/constantes.js';
import { rota } from '../utils/apoio.js';

/** Administração: usuários, permissões, auditoria e configurações (RF006 a RF009, RF014, RF036, RF037, RF043). */
const rotas = Router();

// ---- Usuários e motoristas ----
rotas.get('/usuarios', permitir(...PERFIS_GESTAO), rota(UsuarioController.listar));
rotas.post('/usuarios', permitir(...PERFIS_GESTAO), exigirRecurso('usuarios'), rota(UsuarioController.criar));
rotas.put('/usuarios/:id', permitir(...PERFIS_GESTAO), exigirRecurso('usuarios'), rota(UsuarioController.atualizar));
/*
 * RF002 - a redefinição de senha fica com a Administração, e não com a gestão.
 *
 * A Coordenação administra o cadastro de usuários — nome, telefone, situação,
 * endereço de avisos — mas redefinir a senha de alguém é diferente em espécie:
 * quem o faz passa a conhecer a credencial de entrada de outra pessoa e pode
 * entrar na conta dela antes que ela perceba. Tudo o que esse usuário fizer
 * ficará registrado na auditoria com o nome de quem teve a senha redefinida.
 *
 * É a mesma razão pela qual o e-mail de acesso já era exclusivo da
 * Administração (UsuarioController.atualizar): credencial fica com quem
 * responde pelo acesso.
 *
 * Quem esqueceu a senha não depende disso. O autoatendimento do RF002
 * continua aberto em POST /auth/recuperar, sem passar por ninguém.
 */
rotas.post('/usuarios/:id/resetar-senha', permitir(...PERFIS_TOTAIS), exigirRecurso('usuarios'), rota(UsuarioController.resetarSenha));

// ---- Convites de cadastro ----
rotas.get('/convites', permitir(...PERFIS_GESTAO), rota(ConviteController.listar));
rotas.post('/convites', permitir(...PERFIS_GESTAO), exigirRecurso('usuarios'), rota(ConviteController.criar));

// ---- Permissões e auditoria (exclusivo do Administrador) ----
rotas.get('/minhas-permissoes', rota(PermissaoController.minhas));
rotas.get('/permissoes', permitir(...PERFIS_TOTAIS), rota(PermissaoController.listar));
rotas.put('/permissoes', permitir(...PERFIS_TOTAIS), rota(PermissaoController.definir));
rotas.get('/auditoria/opcoes', permitir(...PERFIS_TOTAIS), rota(AuditoriaController.opcoes));
rotas.get('/auditoria', permitir(...PERFIS_TOTAIS), rota(AuditoriaController.listar));

// ---- Regras e cadastros auxiliares ----
rotas.get('/regras', rota(RegraController.listar));
// RF009 - definir politicas globais e atribuicao do Administrador (documento de requisitos, 5.2.4)
rotas.put('/regras', permitir(...PERFIS_TOTAIS), exigirRecurso('configuracoes'), rota(RegraController.definir));

// RF036 - ativacao, exclusao e historico de versoes da regra
rotas.get('/regras/:chave/historico', rota(RegraController.historico));
rotas.put('/regras/:id/ativacao', permitir(...PERFIS_TOTAIS), exigirRecurso('configuracoes'),
  rota(RegraController.alterarAtivacao));
rotas.delete('/regras/:id', permitir(...PERFIS_TOTAIS), exigirRecurso('configuracoes'),
  rota(RegraController.remover));

rotas.use('/cadastros_auxiliares', escritaRestrita(...PERFIS_GESTAO), escritaExigeRecurso('configuracoes'));
rotas.get('/cadastros_auxiliares', rota(cadastroAuxiliarController.listar));
rotas.post('/cadastros_auxiliares', rota(cadastroAuxiliarController.criar));
rotas.put('/cadastros_auxiliares/:id', rota(cadastroAuxiliarController.atualizar));
rotas.delete('/cadastros_auxiliares/:id', rota(cadastroAuxiliarController.remover));

/*
 * RF056 a RF058 - execução imediata das rotinas do ator Sistema.
 *
 * As rotinas já rodam sozinhas a cada poucos minutos. Esta rota existe para
 * quando a Administração precisa do efeito agora — conferir se um veículo
 * voltou da manutenção antes de escalar uma viagem, por exemplo — em vez de
 * esperar o próximo ciclo.
 */
rotas.post('/sistema/rotinas', permitir(...PERFIS_TOTAIS), rota(SistemaController.executarRotinas));

/*
 * RF060 - canais externos de notificação.
 *
 * Tudo aqui é da Administração: as credenciais são do servidor, os modelos
 * valem para todo mundo e o log de envio contém o contato de outras pessoas.
 */
rotas.get('/canais', permitir(...PERFIS_TOTAIS), rota(CanalController.estado));
rotas.get('/canais/historico', permitir(...PERFIS_TOTAIS), rota(CanalController.historico));
rotas.post('/canais/testar', permitir(...PERFIS_TOTAIS), rota(CanalController.testar));
rotas.get('/canais/templates', permitir(...PERFIS_TOTAIS), rota(CanalController.listarTemplates));
rotas.put('/canais/templates/:chave', permitir(...PERFIS_TOTAIS),
  exigirRecurso('configuracoes'), rota(CanalController.atualizarTemplate));

// ---- Notificações do próprio usuário ----
rotas.get('/notificacoes', rota(NotificacaoController.listar));
// RF054 - log de envio aos passageiros, para conferência da Administração
rotas.get('/notificacoes/externas', permitir(...PERFIS_TOTAIS), rota(NotificacaoController.externas));
rotas.post('/notificacoes/ler', rota(NotificacaoController.marcarLidas));

export default rotas;
