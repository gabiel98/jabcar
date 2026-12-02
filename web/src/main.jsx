/**
 * Ponto de entrada da interface.
 *
 * Monta a aplicação na página e instala os provedores que envolvem todas as
 * telas: roteamento, sessão do usuário e tema claro ou escuro.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ProvedorAuth } from './auth.jsx';
import { ProvedorTema } from './tema.jsx';
import App from './App.jsx';
import './estilo.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ProvedorTema>
        <ProvedorAuth>
          <App />
        </ProvedorAuth>
      </ProvedorTema>
    </BrowserRouter>
  </React.StrictMode>
);
