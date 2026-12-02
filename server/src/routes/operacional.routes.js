import { Router } from 'express';
import { SolicitacaoController, PassageiroFrequenteController } from '../controllers/SolicitacaoController.js';
import { ViagemController } from '../controllers/ViagemController.js';
import { permitir, exigirRecurso, PERFIS_GESTAO } from '../middlewares/autenticacao.js';
import { PERFIS_TOTAIS } from '../utils/constantes.js';
import { rota } from '../utils/apoio.js';

/** Solicitações, viagens e ocorrências (RF011 a RF013, RF031 a RF035, RF044 a RF051). */
const rotas = Router();

// ---- Solicitações ----
/*
 * RF030 - busca de endereços para os campos de local.
 *
 * Fica entre as rotas autenticadas porque consome um serviço externo: aberta,
 * seria um encaminhador anônimo que qualquer um poderia usar para consultar
 * o Photon pelo nosso endereço, e a conta de uso indevido chegaria aqui.
 */
rotas.get('/lugares', rota(SolicitacaoController.buscarLugares));

rotas.get('/solicitacoes', rota(SolicitacaoController.listar));
rotas.get('/solicitacoes/opcoes', rota(SolicitacaoController.opcoes));
rotas.get('/solicitacoes/:id', rota(SolicitacaoController.mostrar));
rotas.post('/solicitacoes', rota(SolicitacaoController.criar));
rotas.put('/solicitacoes/:id', rota(SolicitacaoController.atualizar));
rotas.post('/solicitacoes/:id/cancelar', rota(SolicitacaoController.cancelar));
rotas.post('/solicitacoes/:id/decidir', permitir(...PERFIS_GESTAO), exigirRecurso('operacional'), rota(SolicitacaoController.decidir));
rotas.post('/reverter/:tipo/:id', permitir(...PERFIS_TOTAIS), rota(SolicitacaoController.reverter));

// ---- Viagens ----
rotas.get('/viagens', rota(ViagemController.listar));
rotas.get('/viagens/opcoes', rota(ViagemController.opcoes));
rotas.get('/viagens/:id', rota(ViagemController.mostrar));
rotas.post('/viagens', permitir(...PERFIS_GESTAO), exigirRecurso('operacional'), rota(ViagemController.criar));
rotas.put('/viagens/:id', permitir(...PERFIS_GESTAO), exigirRecurso('operacional'), rota(ViagemController.atualizar));
/*
 * RF031 - escala do motorista numa viagem agendada sem ele.
 *
 * Rota própria, e não um PUT na viagem, por três razões: a permissão é a da
 * gestão e não se confunde com a edição geral; o registro de auditoria sai
 * como ESCALAR, e não como EDITAR, o que torna a escala legível no histórico;
 * e a tela pode oferecer a ação sem abrir o formulário inteiro de edição.
 */
rotas.put('/viagens/:id/motorista', permitir(...PERFIS_GESTAO), exigirRecurso('operacional'),
  rota(ViagemController.definirMotorista));
rotas.get('/viagens/pendentes/motorista', permitir(...PERFIS_GESTAO),
  rota(ViagemController.pendentesDeMotorista));
rotas.post('/viagens/:id/cancelar', permitir(...PERFIS_GESTAO), exigirRecurso('operacional'), rota(ViagemController.cancelar));
rotas.post('/viagens/:id/nao-recolhimento', permitir(...PERFIS_GESTAO), rota(ViagemController.registrarNaoRecolhimento));
rotas.post('/viagens/:id/reemitir-token', permitir(...PERFIS_GESTAO), rota(ViagemController.reemitirToken));

// Ciclo operacional confirmado pelo motorista
rotas.post('/viagens/:id/chegada', (req, res, next) => { req.params.etapa = 'chegada'; next(); },
  rota(ViagemController.confirmarEtapa));
rotas.post('/viagens/:id/inicio', (req, res, next) => { req.params.etapa = 'inicio'; next(); },
  rota(ViagemController.confirmarEtapa));
rotas.post('/viagens/:id/fim', (req, res, next) => { req.params.etapa = 'fim'; next(); },
  rota(ViagemController.confirmarEtapa));

// ---- Ocorrências ----
rotas.post('/viagens/:id/ocorrencias', rota(ViagemController.registrarOcorrencia));

// RF033 - aprovação posterior do deslocamento não previsto, restrita ao perfil administrativo
rotas.get('/viagens/deslocamentos/pendentes', permitir(...PERFIS_TOTAIS),
  rota(ViagemController.deslocamentosPendentes));
rotas.post('/viagens/:id/deslocamento', permitir(...PERFIS_TOTAIS),
  rota(ViagemController.decidirDeslocamento));

// RF032 - trechos percorridos; o motorista da viagem e a gestão registram
rotas.get('/viagens/:id/trechos', rota(ViagemController.listarTrechos));
rotas.post('/viagens/:id/trechos', rota(ViagemController.registrarTrecho));
rotas.delete('/viagens/:id/trechos/:trechoId', rota(ViagemController.removerTrecho));
rotas.get('/ocorrencias', permitir(...PERFIS_GESTAO), rota(ViagemController.listarOcorrencias));

// ---- Passageiros frequentes ----
rotas.get('/passageiros-frequentes', rota(PassageiroFrequenteController.listar));
rotas.post('/passageiros-frequentes', rota(PassageiroFrequenteController.criar));
rotas.delete('/passageiros-frequentes/:id', rota(PassageiroFrequenteController.remover));

export default rotas;
