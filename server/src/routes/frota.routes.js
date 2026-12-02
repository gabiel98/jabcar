import { Router } from 'express';
import {
  veiculoController, garagemController, acessorioController, eventoVeiculoController, fipeController
} from '../controllers/FrotaController.js';
import { escritaRestrita, escritaExigeRecurso, PERFIS_GESTAO } from '../middlewares/autenticacao.js';
import { rota } from '../utils/apoio.js';

/** Gestão de frota (RF015 a RF020). Leitura livre, escrita restrita a gestão. */
const rotas = Router();

const RECURSOS_FROTA = ['/veiculos', '/garagens', '/acessorios', '/eventos_veiculo'];
rotas.use(RECURSOS_FROTA, escritaRestrita(...PERFIS_GESTAO), escritaExigeRecurso('frota'));

// RF016 - consulta FIPE (só leitura, e antes de /veiculos/:id para não ser confundida com um id)
rotas.get('/fipe/marcas', rota(fipeController.marcas));
rotas.get('/fipe/marcas/:marca/modelos', rota(fipeController.modelos));
rotas.get('/fipe/marcas/:marca/modelos/:modelo/anos', rota(fipeController.anos));
rotas.get('/fipe/marcas/:marca/modelos/:modelo/anos/:ano', rota(fipeController.detalhe));

rotas.get('/veiculos', rota(veiculoController.listar));
rotas.get('/veiculos/:id', rota(veiculoController.mostrar));
rotas.post('/veiculos', rota(veiculoController.criar));
rotas.put('/veiculos/:id', rota(veiculoController.atualizar));
rotas.delete('/veiculos/:id', rota(veiculoController.remover));
rotas.post('/veiculos/:id/km', rota(veiculoController.atualizarKm));
rotas.get('/veiculos/:id/km-historico', rota(veiculoController.historicoKm));
rotas.get('/veiculos/:id/ficha', rota(veiculoController.ficha));

rotas.get('/garagens', rota(garagemController.listar));
rotas.get('/garagens/:id', rota(garagemController.mostrar));
rotas.post('/garagens', rota(garagemController.criar));
rotas.put('/garagens/:id', rota(garagemController.atualizar));
rotas.delete('/garagens/:id', rota(garagemController.remover));

rotas.get('/acessorios', rota(acessorioController.listar));
rotas.post('/acessorios', rota(acessorioController.criar));
rotas.put('/acessorios/:id', rota(acessorioController.atualizar));
rotas.delete('/acessorios/:id', rota(acessorioController.remover));

rotas.get('/eventos_veiculo', rota(eventoVeiculoController.listar));
rotas.post('/eventos_veiculo', rota(eventoVeiculoController.criar));
rotas.put('/eventos_veiculo/:id', rota(eventoVeiculoController.atualizar));
rotas.delete('/eventos_veiculo/:id', rota(eventoVeiculoController.remover));

export default rotas;
