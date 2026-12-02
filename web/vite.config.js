import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(raiz, 'src') }
  },
  server: {
    port: 5173,
    open: true,
    /*
     * Aceita conexões de outros aparelhos da rede local.
     *
     * Sem isto o servidor de desenvolvimento só atende em localhost, e o
     * celular na mesma rede recebe conexão recusada. É necessário para
     * testar o que só existe no celular: a leitura do QR Code pelo
     * passageiro (RF053) e a captura de localização na confirmação das
     * etapas da viagem (RF049), que no computador depende do navegador
     * estimar a posição pelo endereço de rede.
     *
     * Vale para desenvolvimento e demonstração em rede interna. Em
     * publicação, quem atende é o servidor da aplicação, não este.
     */
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3333',
        changeOrigin: true,
        /*
         * Repassa o endereço de origem ao servidor.
         *
         * Sem isto, toda requisição chega à API como vinda de localhost, que
         * é onde o proxy roda. A confirmação de presença (RF053) guarda o
         * endereço de quem confirmou, e registrar sempre o mesmo valor é
         * pior do que não registrar: parece um dado de auditoria e não é.
         */
        xfwd: true
      }
    }
  }
});
