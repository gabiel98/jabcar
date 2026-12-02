import { Router } from 'express';
import {
  itemManutencaoController, manutencaoController, estabelecimentoController,
  abastecimentoController, taxaController, multaController, providenciaController,
  importarPlanilha
} from '../controllers/CustosController.js';
import {
  escritaRestrita, escritaExigeRecurso, exigirRecurso, permitir, PERFIS_GESTAO
} from '../middlewares/autenticacao.js';
import { rota } from '../utils/apoio.js';

/** Manutenção, abastecimento, taxas e multas (RF021 a RF030). */
const rotas = Router();

const RECURSOS = [
  '/itens_manutencao', '/manutencoes', '/estabelecimentos',
  '/abastecimentos', '/taxas', '/multas', '/providencias'
];
rotas.use(RECURSOS, escritaRestrita(...PERFIS_GESTAO));

// RF006 - cada grupo responde por um recurso configurável pelo Administrador
rotas.use(['/itens_manutencao', '/manutencoes'], escritaExigeRecurso('manutencao'));
rotas.use(['/estabelecimentos', '/abastecimentos'], escritaExigeRecurso('abastecimento'));
rotas.use(['/taxas', '/multas', '/providencias'], escritaExigeRecurso('licenciamento'));

/** Registra o CRUD padrão de um recurso. */
function crud(caminho, controller) {
  rotas.get(caminho, rota(controller.listar));
  rotas.get(`${caminho}/:id`, rota(controller.mostrar));
  rotas.post(caminho, rota(controller.criar));
  rotas.put(`${caminho}/:id`, rota(controller.atualizar));
  rotas.delete(`${caminho}/:id`, rota(controller.remover));
}

crud('/itens_manutencao', itemManutencaoController);
crud('/manutencoes', manutencaoController);
// RF057 - encerra a manutenção e devolve o veículo à frota
rotas.post('/manutencoes/:id/concluir', rota(manutencaoController.concluir));
crud('/estabelecimentos', estabelecimentoController);
crud('/abastecimentos', abastecimentoController);
crud('/taxas', taxaController);
crud('/multas', multaController);
crud('/providencias', providenciaController);

// RF024 / RF027 - importação de planilhas
rotas.post('/importar/:tipo', permitir(...PERFIS_GESTAO),
  (req, res, prox) => exigirRecurso(req.params.tipo === 'manutencoes' ? 'manutencao' : 'abastecimento')(req, res, prox),
  rota(importarPlanilha));

export default rotas;
