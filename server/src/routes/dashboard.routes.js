import { Router } from 'express';
import { DashboardController } from '../controllers/DashboardController.js';
import { rota } from '../utils/apoio.js';

/** Painel inicial por perfil (RF005). */
const rotas = Router();

rotas.get('/dashboard', rota(DashboardController.mostrar));

export default rotas;
