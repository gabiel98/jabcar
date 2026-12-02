import { Router } from 'express';
import { RelatorioController } from '../controllers/RelatorioController.js';
import { permitir, exigirRecurso, PERFIS_GESTAO, PERFIS_TOTAIS } from '../middlewares/autenticacao.js';
import { rota } from '../utils/apoio.js';
import { cacheDeLeitura } from '../middlewares/cache.js';

/** Relatórios gerenciais (RF010, RF038 a RF042). Acesso restrito a gestão. */
const rotas = Router();

rotas.use(permitir(...PERFIS_GESTAO));
// RF006 - a emissão de relatórios é um recurso configurável
rotas.use(exigirRecurso('relatorios'));

/*
 * RNF001 - cache de leitura.
 *
 * Vem depois das duas verificações acima, e não antes: cachear antes de
 * conferir o perfil e o recurso habilitado entregaria resposta guardada a
 * quem não tem permissão de obtê-la. A ordem dos middlewares é, aqui, uma
 * questão de autorização.
 */
rotas.use(cacheDeLeitura());

rotas.get('/consumo', rota(RelatorioController.consumo));
rotas.get('/pendencias', rota(RelatorioController.pendencias));
rotas.get('/frota', rota(RelatorioController.frota));
rotas.get('/manutencao', rota(RelatorioController.manutencao));
rotas.get('/movimentacao', rota(RelatorioController.movimentacao));
// RF010 - dashboard exclusivo do Administrador (documento de requisitos, 5.2.5)
rotas.get('/supervisao', permitir(...PERFIS_TOTAIS), rota(RelatorioController.supervisao));

export default rotas;
