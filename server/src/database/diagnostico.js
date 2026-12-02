import 'dotenv/config';
import { ambiente } from '../config/ambiente.js';
import { pool, consultar } from '../config/banco.js';
import { Lugares } from '../services/Lugares.js';
import { emailConfigurado, telegramConfigurado } from '../services/Mensageiro.js';

/**
 * Diagnóstico das duas funcionalidades que dependem de serviço externo:
 * a busca de endereços e o envio de avisos.
 *
 * Existe porque "não está funcionando" tem causas muito diferentes, e da
 * tela não dá para distinguir: a rede pode estar bloqueando o serviço de
 * mapas, a API pode não ter sido reiniciada depois da mudança, o aviso pode
 * estar na fila esperando despacho, ou o passageiro pode não ter e-mail
 * cadastrado. Cada uma exige uma correção diferente, e tentar a errada
 * primeiro custa tempo.
 *
 * Uso: npm run diagnostico
 */

const linha = () => console.log('-'.repeat(68));

async function mapa() {
  console.log('\n[1] Busca de endereços (Photon / OpenStreetMap)');
  linha();

  const termos = ['Campus Paricarana', 'Boa Vista', 'Rorainópolis'];
  let algumFuncionou = false;

  for (const termo of termos) {
    const t0 = Date.now();
    const r = await Lugares.buscar(termo, 3);
    const ms = Date.now() - t0;

    if (r.length) {
      algumFuncionou = true;
      console.log(`  ok      "${termo}" → ${r.length} resultado(s) em ${ms} ms`);
      console.log(`            ${r[0].texto}`);
    } else {
      console.log(`  vazio   "${termo}" (${ms} ms)`);
    }
  }

  if (!algumFuncionou) {
    /*
     * A busca engole o erro de propósito, para que falha de serviço externo
     * não vire alerta vermelho numa tela de cadastro. Isso é certo em
     * produção e inútil no diagnóstico: aqui a causa é justamente o que se
     * quer saber, então a chamada é refeita sem proteção.
     */
    console.log('\n  Refazendo a chamada sem o tratamento de erro, para ver a causa:');
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 8000);
    try {
      /*
       * A URL é a mesma que o serviço monta, com todos os parâmetros. Testar
       * uma URL simplificada foi o que atrasou o diagnóstico anterior: ela
       * respondia 200 enquanto a real respondia 400, e a conclusão apontou
       * para a rede quando o problema estava num parâmetro.
       */
      const r = await fetch('https://photon.komoot.io/api/?q=Boa+Vista&limit=2'
        + '&lat=2.8235&lon=-60.6758', {
        signal: controle.signal,
        headers: { 'User-Agent': 'JabCar/1.0 (TCC UFRR)', Accept: 'application/json' }
      });
      console.log(`    resposta HTTP ${r.status} ${r.statusText}`);
      const corpo = await r.text();
      console.log(`    corpo (200 primeiros caracteres): ${corpo.slice(0, 200)}`);
    } catch (e) {
      console.log(`    ERRO: ${e.name} — ${e.message}`);
      if (e.cause) console.log(`    causa: ${e.cause.code || ''} ${e.cause.message || e.cause}`);
      console.log('\n    Leitura do erro:');
      const m = `${e.message} ${e.cause?.code || ''}`;
      if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(m)) {
        console.log('      O nome photon.komoot.io não resolve. É DNS — a rede não');
        console.log('      traduz o endereço, o que costuma indicar bloqueio por nome.');
      } else if (/ECONNREFUSED|ECONNRESET|EPIPE/i.test(m)) {
        console.log('      A conexão foi recusada ou cortada. Firewall ou proxy no caminho.');
      } else if (/certificate|TLS|SSL|UNABLE_TO_VERIFY|SELF_SIGNED/i.test(m)) {
        console.log('      O certificado foi rejeitado. Costuma ser antivírus ou proxy');
        console.log('      corporativo que intercepta HTTPS com certificado próprio.');
      } else if (/abort|timeout/i.test(m)) {
        console.log('      Tempo esgotado sem resposta: a conexão abre e não responde.');
      } else {
        console.log('      Causa não reconhecida; o texto acima é o que o Node informou.');
      }
    } finally {
      clearTimeout(relogio);
    }

    console.log('\n  As causas possíveis, em ordem:');
    console.log('    1. A rede bloqueia photon.komoot.io. Teste no navegador:');
    console.log('       https://photon.komoot.io/api/?q=Boa+Vista&limit=3');
    console.log('       Se não abrir, é a rede — firewall, proxy ou DNS da instituição.');
    console.log('    2. O serviço está fora do ar. Raro, mas acontece.');
    console.log('    3. Sem internet na máquina.');
    console.log('\n  Em qualquer dos casos o sistema continua utilizável: os campos de');
    console.log('  local aceitam texto digitado à mão, que é como funcionavam antes.');
  } else {
    console.log('\n  O serviço responde. Se a tela ainda não mostra sugestões:');
    console.log('    - a API foi reiniciada depois da mudança? A rota /lugares é nova.');
    console.log('    - abra o console do navegador (F12) e procure erro em /api/lugares.');
    console.log('    - a busca só dispara com 3 letras ou mais, e espera meio segundo.');
  }
}

async function avisos() {
  console.log('\n[2] Canais de aviso');
  linha();
  console.log(`  E-mail:   ${emailConfigurado() ? 'configurado' : 'DESLIGADO (SMTP_HOST ou SMTP_USER vazio)'}`);
  console.log(`  Telegram: ${telegramConfigurado() ? 'configurado' : 'desligado'}`);
  console.log(`  APP_URL:  ${ambiente.urlApp}`);

  console.log('\n[3] Fila de avisos externos');
  linha();
  const fila = await consultar(
    `SELECT canal, status, COUNT(*) AS total
       FROM notificacoes
      WHERE canal IN ('EMAIL','TELEGRAM')
      GROUP BY canal, status ORDER BY canal, status`);

  if (!fila.length) {
    console.log('  Nenhum aviso externo registrado.');
    console.log('  Isso significa que nenhum evento que gera aviso aconteceu desde');
    console.log('  que a funcionalidade foi ligada — ou que a API não foi reiniciada.');
  } else {
    for (const f of fila) console.log(`  ${f.canal.padEnd(9)} ${f.status.padEnd(10)} ${f.total}`);
    const pendentes = fila.find((f) => f.status === 'PENDENTE');
    if (pendentes) {
      console.log('\n  Há avisos PENDENTES: foram registrados e ainda não despachados.');
      console.log('  A rotina despacha a cada 5 minutos, e só com a API no ar.');
    }
    const falhas = fila.find((f) => f.status === 'FALHA');
    if (falhas) {
      const ultimas = await consultar(
        `SELECT titulo, destino, erro FROM notificacoes
          WHERE status = 'FALHA' ORDER BY id DESC LIMIT 3`);
      console.log('\n  Últimas falhas de envio:');
      for (const u of ultimas) {
        console.log(`    ${u.destino || 'sem destino'}: ${u.erro || 'motivo não registrado'}`);
      }
    }
  }

  /*
   * Os últimos envios, com destino e assunto.
   *
   * A contagem por situação diz quantos saíram, e não para onde — e é
   * justamente isso que se quer saber quando chega mensagem demais, ou
   * quando um aviso parece ter ido para o endereço errado. Com todos os
   * usuários de demonstração apontando para a mesma caixa, distinguir um
   * envio do outro só é possível pelo assunto e pelo destinatário.
   */
  const ultimos = await consultar(
    `SELECT n.titulo, n.destino, n.canal, n.status, n.criado_em, u.nome AS pessoa
       FROM notificacoes n
       LEFT JOIN usuarios u ON u.id = n.usuario_id
      WHERE n.canal IN ('EMAIL','TELEGRAM')
      ORDER BY n.id DESC LIMIT 10`);

  if (ultimos.length) {
    console.log('\n[4] Últimos envios externos');
    linha();
    for (const u of ultimos) {
      const quando = String(u.criado_em).slice(5, 16).replace('T', ' ');
      console.log(`  ${quando}  ${String(u.canal).padEnd(8)} ${String(u.status).padEnd(9)} `
        + `${String(u.pessoa || 'contato externo').slice(0, 22).padEnd(24)} ${u.destino || ''}`);
      console.log(`${' '.repeat(14)}${String(u.titulo).slice(0, 80)}`);
    }
  }

  console.log('\n[5] Passageiros e e-mail nas solicitações recentes');
  linha();
  /*
   * O passageiro sem e-mail cadastrado não é avisado, e esse é o motivo mais
   * comum de "o aviso não chegou" depois que a configuração está correta. O
   * campo é opcional no cadastro, e quem preenche nem sempre percebe que
   * deixá-lo vazio significa que a pessoa não será avisada de nada.
   */
  const recentes = await consultar(
    `SELECT s.numero, s.status, s.destino,
            COUNT(p.id) AS passageiros,
            SUM(CASE WHEN p.email IS NOT NULL AND p.email <> '' THEN 1 ELSE 0 END) AS com_email
       FROM solicitacoes s
       LEFT JOIN passageiros p ON p.solicitacao_id = s.id
      GROUP BY s.id ORDER BY s.id DESC LIMIT 8`);

  for (const r of recentes) {
    const sem = Number(r.passageiros) - Number(r.com_email || 0);
    const marca = Number(r.com_email) ? 'ok   ' : 'ATEN.';
    console.log(`  ${marca} ${r.numero}  ${String(r.status).padEnd(10)} `
      + `${r.passageiros} passageiro(s), ${r.com_email || 0} com e-mail`
      + `${sem ? ` (${sem} sem)` : ''}`);
  }
  console.log('\n[6] Canal de cada usuário');
  linha();
  /*
   * Mostra por onde cada pessoa seria avisada. O Telegram exige vínculo
   * manual — procurar o bot, mandar /start, colar o identificador em Meu
   * perfil —, e quem não fez isso é avisado por e-mail. Quem não tem nenhum
   * dos dois recebe apenas no sininho, dentro do sistema.
   */
  const pessoas = await consultar(
    `SELECT nome, perfil, email, email_notificacao, telegram_chat_id FROM usuarios
      WHERE ativo = 1 ORDER BY perfil, nome`);
  for (const u of pessoas) {
    const destino = u.email_notificacao || u.email;
    const canal = u.telegram_chat_id
      ? 'Telegram'
      : (destino ? `e-mail: ${destino}` : 'SÓ no sistema');
    /*
     * Mostra o endereço de entrega, e marca quando ele difere do de acesso.
     * Sem isso, "e-mail" não diz para onde — e o caso em que alguém aponta
     * os avisos para outro endereço é justamente o que confunde na hora de
     * procurar uma mensagem que não chegou.
     */
    const marca = u.email_notificacao && u.email_notificacao !== u.email ? ' (próprio)' : '';
    console.log(`  ${String(u.perfil).padEnd(13)} ${String(u.nome).slice(0, 26).padEnd(28)} ${canal}${marca}`);
  }
  const semCanal = pessoas.filter((u) => !u.telegram_chat_id && !u.email && !u.email_notificacao).length;
  if (semCanal) {
    console.log(`\n  ${semCanal} usuário(s) sem Telegram e sem e-mail: só veem o sininho.`);
  }
}

async function principal() {
  console.log('='.repeat(68));
  console.log('JabCar — diagnóstico de mapa e avisos');
  console.log('='.repeat(68));
  await mapa();
  await avisos();
  console.log('\n' + '='.repeat(68));
  await pool.end();
}

principal().catch(async (e) => {
  console.error('\nFalha:', e.message);
  await pool.end();
  process.exit(1);
});
