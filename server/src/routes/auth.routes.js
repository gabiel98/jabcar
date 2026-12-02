import { Router } from 'express';
import { AuthController } from '../controllers/AuthController.js';
import { autenticar, exigirSenhaDefinida } from '../middlewares/autenticacao.js';
import { rota } from '../utils/apoio.js';

/** Autenticação e perfil (RF001 a RF004). */
const rotas = Router();

rotas.post('/login', rota(AuthController.entrar));
rotas.post('/recuperar', rota(AuthController.recuperar));
rotas.post('/redefinir', rota(AuthController.redefinir));

/*
 * RNF007 - as regras de senha, lidas pela tela.
 *
 * A rota é pública porque as três telas que pedem senha incluem duas às quais
 * se chega sem sessão: o cadastro por convite e a redefinição por token.
 *
 * Expor as regras não enfraquece nada — elas descrevem o que o sistema exige,
 * e não o que ele guarda. O ganho é não repetir a política no código da
 * interface: a lista vem de utils/senha.js, de modo que endurecer a regra
 * continua sendo uma edição em um lugar só, e a tela acompanha sozinha.
 */
rotas.get('/regras-senha', rota(AuthController.regrasDeSenha));

/*
 * Estas três são o que a troca obrigatória precisa para acontecer, e por isso
 * não levam exigirSenhaDefinida: sair, saber quem está logado e trocar a
 * senha. Bloqueá-las deixaria a conta presa num estado sem saída — a pessoa
 * não conseguiria nem trocar a senha nem encerrar a sessão.
 */
rotas.post('/logout', autenticar, rota(AuthController.sair));
rotas.get('/me', autenticar, rota(AuthController.eu));
rotas.put('/perfil/senha', autenticar, rota(AuthController.alterarSenha));

/*
 * RF002 - as demais rotas de perfil ficam fechadas enquanto a troca estiver
 * pendente. Quem ainda não definiu uma senha pessoal não edita o próprio
 * cadastro, não vincula Telegram e não altera a própria disponibilidade.
 */
rotas.put('/perfil', autenticar, exigirSenhaDefinida, rota(AuthController.atualizarPerfil));
// RF060 - vínculo da conta do Telegram, feito pelo próprio usuário
rotas.get('/perfil/telegram/conversas', autenticar, exigirSenhaDefinida, rota(AuthController.conversasTelegram));
rotas.put('/perfil/telegram', autenticar, exigirSenhaDefinida, rota(AuthController.vincularTelegram));

// RF052 - disponibilidade declarada pelo próprio motorista
rotas.put('/perfil/disponibilidade', autenticar, exigirSenhaDefinida, rota(AuthController.atualizarDisponibilidade));

export default rotas;
