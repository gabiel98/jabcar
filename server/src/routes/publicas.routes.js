import { Router } from 'express';
import { PublicoController } from '../controllers/PublicoController.js';
import { rota } from '../utils/apoio.js';

/** Rotas abertas: acesso do Passageiro por link/QR Code (RF053) e convites (RF037). */
const rotas = Router();

rotas.get('/viagem/:token', rota(PublicoController.mostrarViagem));
rotas.post('/viagem/:token/confirmar', rota(PublicoController.confirmarPresenca));
rotas.get('/convite/:token', rota(PublicoController.mostrarConvite));
rotas.post('/convite/:token', rota(PublicoController.cadastrarPorConvite));

export default rotas;
