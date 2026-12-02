import { Router } from 'express';
import { autenticar, exigirSenhaDefinida } from '../middlewares/autenticacao.js';
import { invalidarAposEscrita } from '../middlewares/cache.js';

import rotasPublicas from './publicas.routes.js';
import rotasAuth from './auth.routes.js';
import rotasDashboard from './dashboard.routes.js';
import rotasFrota from './frota.routes.js';
import rotasCustos from './custos.routes.js';
import rotasOperacional from './operacional.routes.js';
import rotasAdmin from './admin.routes.js';
import rotasRelatorios from './relatorios.routes.js';

/**
 * Mapa de rotas da aplicação.
 * Esta camada apenas associa cada URL ao método do Controller
 * responsável - nenhuma regra de negocio vive aqui.
 */
const rotas = Router();

/*
 * A rota de saúde informa se o processo subiu com o vigia de arquivos.
 *
 * Importa para o RNF004: o "npm run dev" usa node --watch, que reinicia a API
 * a cada alteração de arquivo. Numa pasta sincronizada em nuvem, basta a
 * sincronização tocar num arquivo para a API cair e voltar — e o monitor de
 * disponibilidade registra isso como indisponibilidade real, consumindo um
 * orçamento que é de 86 segundos em 24 horas.
 *
 * Antes, descobrir isso dependia de alguém lembrar. Agora a verificação
 * pergunta ao próprio processo, e avisa antes de começar uma observação que
 * levaria um dia para terminar errada.
 */
rotas.get('/health', (req, res) => res.json({
  ok: true,
  servico: 'JabCar API',
  versao: '1.0.0',
  vigia_de_arquivos: process.execArgv.some((a) => a.startsWith('--watch')),
  desde: new Date(Date.now() - process.uptime() * 1000).toISOString()
}));

// Sem autenticação (ator Passageiro e login)
rotas.use('/publico', rotasPublicas);
rotas.use('/auth', rotasAuth);

// Exigem sessão válida
rotas.use(autenticar);

/*
 * RF002 - nada do sistema abre enquanto a senha padrão não for trocada.
 *
 * A posição importa: tudo o que é montado abaixo desta linha fica coberto,
 * inclusive as rotas que vierem a ser criadas depois. O que ficou acima é o
 * que a troca precisa para acontecer — /auth/login, /auth/me, /auth/logout,
 * /auth/perfil/senha e as regras de senha —, e as rotas públicas do
 * Passageiro, que não dependem de conta nenhuma.
 *
 * As demais rotas de /auth, como a edição de perfil e o vínculo do Telegram,
 * aplicam o mesmo bloqueio uma a uma em auth.routes.js: quem ainda não
 * definiu senha não tem o que editar no próprio cadastro.
 */
rotas.use(exigirSenhaDefinida);

/*
 * RNF001 - qualquer escrita descarta o cache dos relatórios.
 *
 * Fica aqui, e não dentro de cada rota que escreve, porque a lista de
 * escritas que afetam relatório é longa e cresce: viagem, abastecimento,
 * manutenção, multa, taxa, licenciamento, veículo. Enganchar uma a uma
 * significaria lembrar de enganchar a próxima — e a que ficar de fora produz
 * relatório desatualizado sem nenhum sinal de que algo está errado.
 *
 * O custo de invalidar demais é uma consulta a mais; o de invalidar de menos
 * é um número errado na tela de quem decide.
 */
rotas.use(invalidarAposEscrita);

rotas.use(rotasDashboard);
rotas.use(rotasFrota);
rotas.use(rotasCustos);
rotas.use(rotasOperacional);
rotas.use(rotasAdmin);
rotas.use('/relatorios', rotasRelatorios);

export default rotas;
