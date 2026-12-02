import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

import { ambiente } from './config/ambiente.js';
import { testarConexao } from './config/banco.js';
import rotas from './routes/index.js';
import { naoEncontrado, tratarErros } from './middlewares/tratarErros.js';
import { agendarRotinas } from './services/RotinasSistema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

/*
 * RF061 - não anunciar a tecnologia do servidor.
 *
 * O Express envia X-Powered-By por padrão. Esconder não protege contra nada
 * sozinho, mas evita entregar de graça, a quem procura alvo, qual pilha o
 * sistema usa e, portanto, quais falhas conhecidas vale a pena tentar.
 */
app.disable('x-powered-by');

/*
 * Confia no proxy imediato para descobrir o endereço de quem chamou.
 *
 * O JabCar atende atrás de um proxy nos dois cenários previstos: o servidor
 * de desenvolvimento do Vite e, em publicação, um servidor web na frente.
 * Em ambos, o endereço visível ao Express é o do proxy, e não o de quem fez
 * a requisição — o que tornava inútil o registro de endereço na confirmação
 * de presença.
 *
 * O número 1 limita a confiança ao proxy mais próximo. Confiar na cadeia
 * inteira permitiria a qualquer um forjar o próprio endereço mandando um
 * cabeçalho X-Forwarded-For, que é o oposto do que se quer de uma trilha
 * de auditoria.
 */
app.set('trust proxy', 1);

app.use(cors());
app.use(express.json({ limit: '12mb' }));

/*
 * RF061 - cabeçalhos de proteção do tráfego.
 *
 * São quatro instruções ao navegador, todas baratas e sem dependência nova.
 * O HSTS só é enviado sob HTTPS: declarar que o site só aceita conexão segura
 * enquanto se responde em HTTP deixaria o navegador sem conseguir voltar, e
 * em desenvolvimento isso travaria o acesso por meses, já que a instrução
 * fica guardada no navegador.
 */
app.use((req, res, proximo) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  proximo();
});

// Camada Controller, exposta como API REST consumida pela View (React)
app.use('/api', rotas);

// Interface compilada (npm run build), quando disponível
const dist = path.resolve(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  app.use('/api/*', naoEncontrado);
}

app.use(tratarErros);

async function iniciar() {
  try {
    await testarConexao();
    console.log(`  Banco MySQL "${ambiente.banco.database}" conectado.`);
  } catch (erro) {
    console.error('\n  Não foi possível conectar ao banco de dados MySQL.');
    console.error(`  Detalhe: ${erro.message}\n`);
    console.error('  1) Confirme que o servidor MySQL está em execução;');
    console.error('  2) Revise as credenciais em server/.env;');
    console.error('  3) Rode: npm run banco --prefix server\n');
    process.exit(1);
  }

  /*
   * RF061 - avisa quando os segredos ainda são os de desenvolvimento.
   *
   * O sistema sobe assim mesmo, porque travar a inicialização atrapalharia
   * quem está apenas rodando o projeto para avaliá-lo. Mas o aviso aparece
   * toda vez: um segredo publicado no repositório não protege nada, e o
   * silêncio faria parecer que protege. Conectar como root é da mesma
   * natureza — funciona, e por isso ninguém troca.
   */
  const pendencias = [];
  if (ambiente.jwtSegredo === 'jabcar-dev-secret') {
    pendencias.push('JWT_SECRET está com o valor de desenvolvimento');
  }
  if (ambiente.chaveCripto === 'jabcar-dev-cripto') {
    pendencias.push('CRYPTO_KEY está com o valor de desenvolvimento');
  }
  if (ambiente.banco.user === 'root') {
    pendencias.push('o banco está sendo acessado como root, sem restrição de privilégios');
  }
  if (pendencias.length) {
    console.log('\n  Atenção — pendências de segurança para uso em produção:');
    for (const p of pendencias) console.log(`    - ${p}`);
    console.log('    Veja server/.env.example e npm run usuario-banco --prefix server');
  }

  // Ator Sistema: rotinas automáticas a cada 5 minutos (RF056 a RF059)
  agendarRotinas(5);

  /*
   * RF061 - criptografia em trânsito.
   *
   * Informado um par de certificado e chave, o servidor atende em HTTPS; sem
   * eles, continua em HTTP, que é o suficiente para desenvolvimento na
   * própria máquina. A escolha fica no arquivo de configuração e não no
   * código porque o certificado é do ambiente, não do sistema: na UFRR seria
   * o certificado institucional, e em uma instalação de teste um gerado
   * localmente.
   *
   * Em produção também é comum deixar o TLS a cargo de um servidor na frente,
   * como o Nginx. Os dois caminhos atendem ao critério; este existe para que
   * o sistema não dependa de uma peça externa para trafegar cifrado.
   */
  const { cert, chave } = ambiente.https;
  if (cert && chave) {
    if (!fs.existsSync(cert) || !fs.existsSync(chave)) {
      console.error('\n  HTTPS configurado, mas o certificado ou a chave não foram encontrados:');
      console.error(`    HTTPS_CERT=${cert}`);
      console.error(`    HTTPS_KEY=${chave}\n`);
      process.exit(1);
    }

    const servidor = https.createServer(
      { cert: fs.readFileSync(cert), key: fs.readFileSync(chave) }, app);

    servidor.listen(ambiente.porta, () => {
      console.log(`\n  JabCar API rodando em https://localhost:${ambiente.porta}`);
      console.log(`  Tráfego cifrado com o certificado em ${cert}\n`);
    });
    return;
  }

  const servidor = app.listen(ambiente.porta, () => {
    console.log(`\n  JabCar API rodando em http://localhost:${ambiente.porta}`);
    console.log(`  Health check:          http://localhost:${ambiente.porta}/api/health\n`);
  });

  /*
   * Porta ocupada é erro de ambiente, e merece texto de ambiente.
   *
   * Sem este tratamento, o Node emite o 'error' do servidor como exceção não
   * capturada: vinte linhas de pilha interna, com a causa — EADDRINUSE —
   * perdida no meio. A pilha não ajuda, porque o defeito não está no código;
   * está em outra cópia da API que continua no ar, normalmente um terminal
   * esquecido aberto de uma sessão anterior.
   */
  servidor.on('error', (erro) => {
    if (erro.code !== 'EADDRINUSE') throw erro;
    console.error(`\n  A porta ${ambiente.porta} já está em uso.`);
    console.error('  Outra cópia da API está no ar — provavelmente num terminal aberto antes.\n');
    console.error('  Para encerrá-la, no PowerShell:');
    console.error(`    Get-NetTCPConnection -LocalPort ${ambiente.porta} -State Listen |`);
    console.error('      ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }\n');
    console.error('  Ou escolha outra porta, com PORT=3334 no server/.env.\n');
    process.exit(1);
  });
}

iniciar();
