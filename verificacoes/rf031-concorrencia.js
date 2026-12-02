import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { CONTAS, SENHA } from './contas.js';

/**
 * RF031 — reserva de veículo sob requisições simultâneas.
 *
 * A Seção 4.6.3 descreve a verificação de conflito de agenda, e ela funciona
 * quando as reservas chegam uma de cada vez. O que esta verificação mede é
 * outra coisa: o que acontece quando duas chegam ao mesmo tempo.
 *
 * A suspeita vem da forma do código. Em ViagemController.criar, a consulta de
 * conflito e a gravação são duas operações separadas:
 *
 *     const conflito = await Viagem.conflito(...)   // lê
 *     if (conflito) throw erroConflito(...)
 *     const id = await Viagem.criar({...})          // grava
 *
 * Entre a leitura e a gravação existe um intervalo. Duas requisições que
 * entrem nesse intervalo leem a agenda vazia, cada uma conclui que não há
 * conflito, e as duas gravam — o mesmo veículo fica reservado duas vezes para
 * o mesmo período. É o padrão conhecido como "tempo de verificação, tempo de
 * uso", e é exatamente o que ocorreu com a numeração de protocolo do RF032,
 * onde 83 de 100 criações simultâneas falharam.
 *
 * O teste não prova a ausência da falha: uma corrida pode não se manifestar
 * numa execução e manifestar-se na seguinte. Por isso ele repete o cenário
 * várias vezes e informa em quantas rodadas a duplicata apareceu — um
 * resultado limpo em poucas rodadas diz "não observado", não "não existe".
 *
 * Quatro cenários, nesta ordem:
 *   1. controle, sequencial — a verificação precisa recusar a segunda reserva
 *      quando as duas chegam em sequência. Sem isso, o resto não significa
 *      nada: estaria faltando a verificação, e não a transação.
 *   2. mesmo veículo, reservas simultâneas.
 *   3. mesmo motorista em veículos diferentes, simultâneas.
 *   4. mesma viagem "a definir", escalando o mesmo motorista simultaneamente
 *      (a rota de escala repete o mesmo padrão de leitura e gravação).
 *
 * Tudo o que é criado tem a marca [CORRIDA RF031] no destino e é removido ao
 * final, inclusive quando o teste falha no meio.
 *
 * Exige a API no ar e o banco acessível.
 * Uso: npm run rf031            (6 rodadas, 10 requisições simultâneas)
 *      npm run rf031 -- 12 20   (12 rodadas, 20 requisições)
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(RAIZ, 'server', '.env') });

const API = `http://localhost:${process.env.PORT || 3333}/api`;
const MARCA = '[CORRIDA RF031]';
const RODADAS = Number(process.argv[2]) || 6;
const SIMULTANEAS = Number(process.argv[3]) || 10;

const achados = [];
const inconclusivos = [];
const ok = (t, d) => console.log(`  [ok]    ${t}${d ? ` — ${d}` : ''}`);
const falhou = (t, d) => { achados.push(t); console.log(`  [FALHA] ${t}${d ? ` — ${d}` : ''}`); };

async function chamar(metodo, caminho, { token, corpo } = {}) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = `Bearer ${token}`;
  const r = await fetch(API + caminho, {
    method: metodo,
    headers: cabecalhos,
    body: ['POST', 'PUT'].includes(metodo) ? JSON.stringify(corpo || {}) : undefined
  });
  let dados = null;
  try { dados = await r.json(); } catch { /* sem corpo */ }
  return { status: r.status, dados };
}

async function entrar(email) {
  const r = await chamar('POST', '/auth/login', { corpo: { email, senha: SENHA } });
  if (r.status !== 200) {
    throw new Error(`login de ${email} falhou: HTTP ${r.status} — ${r.dados?.erro || ''}`);
  }
  return r.dados.token;
}

/** Data futura em formato aceito pela API, afastada da agenda de demonstração. */
function janela(diasAdiante, horaInicio = 8, duracaoHoras = 6) {
  const d = new Date();
  d.setDate(d.getDate() + diasAdiante);
  const dia = iso(d);
  return {
    saida: `${dia} ${dois(horaInicio)}:00:00`,
    retorno: `${dia} ${dois(horaInicio + duracaoHoras)}:00:00`
  };
}

/**
 * Data em AAAA-MM-DD, venha ela do banco ou de texto.
 *
 * O driver do MySQL devolve colunas DATE como objeto Date, não como string,
 * e `String(data).slice(0, 10)` sobre um Date produz "Tue Sep 19" — os dez
 * primeiros caracteres do formato longo. Passado ao construtor Date, esse
 * trecho sem ano é interpretado como 2001, e a validade da CNH aparecia
 * vencida há milhares de dias. Daí a normalização explícita, em vez de
 * confiar na conversão para texto.
 */
const dois = (n) => String(n).padStart(2, '0');
const iso = (valor) => (valor instanceof Date
  ? `${valor.getFullYear()}-${dois(valor.getMonth() + 1)}-${dois(valor.getDate())}`
  : String(valor).slice(0, 10));

/** Quantos dias faltam até a data informada. */
const diasAte = (data) =>
  Math.floor((new Date(`${iso(data)}T00:00:00`) - new Date()) / 86400000);

/**
 * Lê as mensagens distintas das recusas.
 *
 * Existe por causa de um engano da primeira versão deste teste: os cenários
 * do motorista recusaram 10 de 10 requisições e o relatório apresentou isso
 * como "nenhuma duplicata", quando na verdade nem a primeira reserva havia
 * sido aceita. As viagens estavam marcadas para além da validade da CNH, e a
 * recusa vinha do impedimento, não do conflito de agenda — o cenário nunca
 * chegou a medir o que se propunha.
 *
 * Mostrar o motivo de cada recusa impede que isso volte a passar
 * despercebido: "0 aceitas" com motivo de conflito é um resultado; com
 * qualquer outro motivo, é um teste que não rodou.
 */
const motivos = (respostas) => [...new Set(respostas
  .filter((r) => r.status >= 400)
  .map((r) => String(r.dados?.erro || `HTTP ${r.status}`)
    .replace(/#\d+/g, '#N')
    .replace(/\d{4}-\d{2}-\d{2}/g, 'DATA')))];

const ehConflitoDeAgenda = (texto) => /conflito de hor|já tem a viagem/i.test(texto);

/**
 * Dispara N requisições no mesmo instante.
 *
 * As promessas são criadas todas antes de qualquer await: `map` monta o
 * vetor inteiro e só então o Promise.all espera. Se houvesse await dentro do
 * laço, a segunda requisição sairia depois de a primeira ter respondido, e o
 * intervalo que se quer medir nunca existiria.
 */
const emParalelo = (quantidade, fabrica) =>
  Promise.all(Array.from({ length: quantidade }, (_, i) => fabrica(i)));

/* Guarda o resultado de cada rodada, já classificado. */
const relatorio = { veiculo: [], motorista: [], escala: [] };

/**
 * Imprime a rodada e classifica o que aconteceu.
 *
 * Três desfechos, e distingui-los é o que faltava na primeira versão:
 *   - mais de uma aceita ....... duplicata, o defeito que se procura;
 *   - uma aceita ............... comportamento correto nesta rodada;
 *   - nenhuma aceita ........... rodada inválida. Se nem a primeira passou,
 *     o cenário não chegou a exercitar a concorrência, e contá-la como
 *     "sem duplicata" seria registrar aprovação onde não houve teste.
 */
function relatar(chave, rodada, respostas, descricaoDuplicata, sucesso = 201) {
  const aceitas = respostas.filter((r) => r.status === sucesso).length;
  const conflitos = respostas.filter((r) => ehConflitoDeAgenda(r.dados?.erro)).length;
  const outras = respostas.length - aceitas - conflitos;
  const razoes = motivos(respostas.filter((r) => !ehConflitoDeAgenda(r.dados?.erro)));

  relatorio[chave].push({ aceitas, valida: aceitas > 0, razoes });

  let linha = `  rodada ${String(rodada).padStart(2)}  ${aceitas} aceita(s), `
    + `${conflitos} recusada(s) por conflito`;
  if (outras) linha += `, ${outras} por outro motivo`;
  if (aceitas > 1) linha += `   <-- ${aceitas} ${descricaoDuplicata}`;
  console.log(linha);

  if (aceitas === 0) {
    console.log(`            RODADA INVÁLIDA — nenhuma reserva passou: ${razoes.join(' | ')}`);
  } else if (outras) {
    console.log(`            outros motivos: ${razoes.join(' | ')}`);
  }
}

async function principal() {
  console.log('='.repeat(72));
  console.log('RF031 — conflito de agenda sob reservas concorrentes');
  console.log('='.repeat(72));
  console.log(`API: ${API}`);
  console.log(`${RODADAS} rodadas de ${SIMULTANEAS} requisições simultâneas\n`);

  const conexao = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'jabcar'
  });

  /*
   * A limpeza alcança também as notificações.
   *
   * Escalar um motorista dispara aviso, e o teste escala muitas vezes: sem
   * esta segunda remoção, o sino da pessoa ficaria com dezenas de avisos de
   * viagens que não existem mais. A marca no destino viaja junto no texto da
   * mensagem, e é por ela que os avisos são encontrados.
   */
  const limpar = async () => {
    const [viagens] = await conexao.execute(
      'DELETE FROM viagens WHERE destino LIKE ?', [`%${MARCA}%`]);
    await conexao.execute(
      'DELETE FROM notificacoes WHERE mensagem LIKE ? OR titulo LIKE ?',
      [`%${MARCA}%`, `%${MARCA}%`]);
    return viagens.affectedRows;
  };

  /* Resto de execução anterior interrompida não pode contaminar a contagem. */
  const restos = await limpar();
  if (restos) console.log(`  (${restos} registro(s) de execução anterior removidos)\n`);

  try {
    const admin = await entrar(CONTAS.ADMIN);
    const coord = await entrar(CONTAS.COORDENACAO);
    const tokens = [admin, coord];

    /* ---------------- preparação: veículo, motorista e aquecimento -------- */
    /*
     * A escolha é feita direto no banco, e não pela rota de opções da agenda:
     * aquela lista só traz veículos e motoristas que já aparecem em alguma
     * viagem, porque serve para montar filtros. Aqui é preciso qualquer
     * veículo ativo e disponível, tenha ele viajado antes ou não.
     *
     * Também se exclui quem tem indisponibilidade declarada no período: a
     * reserva seria recusada por impedimento, e a recusa não diria nada sobre
     * conflito de agenda — que é o objeto da medição.
     */
    const [veiculos] = await conexao.execute(
      `SELECT id, placa FROM veiculos
        WHERE ativo = 1 AND situacao = 'DISPONIVEL'
          AND indisponivel_de IS NULL AND indisponivel_ate IS NULL
        ORDER BY id LIMIT 2`);
    /*
     * Prefere-se o motorista sem Telegram vinculado.
     *
     * Escalar dispara aviso pelo canal externo, e o teste escala dezenas de
     * vezes em poucos minutos. Com uma conta vinculada, isso vira uma rajada
     * de mensagens no celular de alguém por viagens que serão apagadas em
     * seguida. A ordenação põe os não vinculados na frente; se todos
     * estiverem vinculados, o teste avisa antes de prosseguir.
     */
    const [motoristas] = await conexao.execute(
      `SELECT u.id, u.nome, u.telegram_chat_id, m.validade_cnh FROM usuarios u
         JOIN motoristas m ON m.usuario_id = u.id
        WHERE u.ativo = 1 AND u.perfil = 'MOTORISTA'
          AND m.disponivel = 1
          AND m.indisponivel_de IS NULL AND m.indisponivel_ate IS NULL
          AND m.validade_cnh > CURDATE()
        ORDER BY m.validade_cnh DESC, (u.telegram_chat_id IS NOT NULL), u.id
        LIMIT 1`);

    if (veiculos.length < 2) {
      throw new Error('são necessários ao menos dois veículos ativos e disponíveis');
    }
    if (!motoristas.length) throw new Error('nenhum motorista disponível na base');

    const veiculoA = veiculos[0].id;
    const veiculoB = veiculos[1].id;
    const motorista = motoristas[0].id;
    const validadeCnh = iso(motoristas[0].validade_cnh);
    console.log(`  veículos ${veiculos[0].placa} (#${veiculoA}) e ${veiculos[1].placa} (#${veiculoB})`);
    console.log(`  motorista ${motoristas[0].nome} (#${motorista}), CNH até ${validadeCnh}`);
    if (motoristas[0].telegram_chat_id) {
      console.log('  aviso: este motorista tem Telegram vinculado e vai receber as');
      console.log('         mensagens de escala geradas pelo teste.');
    }

    /*
     * As viagens com motorista precisam caber dentro da validade da CNH.
     *
     * O sistema recusa escalar alguém cuja habilitação vença antes da data da
     * viagem (Usuario.impedimento), e essa recusa também é um 409 — do mesmo
     * código HTTP do conflito de agenda. Marcar a viagem para depois da
     * validade faria o cenário recusar tudo por um motivo que nada tem a ver
     * com concorrência, e o relatório leria isso como ausência de defeito.
     *
     * A folga de dez dias evita o caso de a viagem terminar no dia exato do
     * vencimento.
     */
    const limiteCnh = diasAte(validadeCnh) - 10;
    const baseMotorista = Math.min(500, limiteCnh - RODADAS);
    const baseEscala = Math.min(600, limiteCnh - RODADAS);
    const cabeNaCnh = limiteCnh > RODADAS + 2;
    if (!cabeNaCnh) {
      console.log(`  aviso: a CNH vence em ${limiteCnh + 10} dia(s); não há janela futura`);
      console.log('         suficiente para os cenários do motorista, que serão pulados.');
    } else {
      console.log(`  janelas do motorista a partir de ${baseMotorista} e ${baseEscala} dias`);
    }

    /*
     * Aquecimento: abre as conexões antes de medir.
     *
     * Sem isso, a primeira requisição de cada rodada carregaria o custo de
     * abrir o socket, e as demais sairiam na frente dela — o disparo
     * deixaria de ser simultâneo justamente onde a simultaneidade é o objeto
     * da medição.
     */
    await emParalelo(SIMULTANEAS, () => chamar('GET', '/viagens?por_pagina=1', { token: admin }));
    console.log('  conexões aquecidas\n');

    /* ---------------- 1. Controle: as mesmas reservas, em sequência ------- */
    console.log('[1] Controle — a verificação recusa a sobreposição em sequência');
    {
      const { saida, retorno } = janela(400);
      const corpo = (n) => ({
        veiculo_id: veiculoA, data_saida: saida, data_retorno: retorno,
        destino: `${MARCA} controle ${n}`
      });

      const primeira = await chamar('POST', '/viagens', { token: admin, corpo: corpo(1) });
      if (primeira.status === 201) ok('primeira reserva aceita', `viagem #${primeira.dados.id}`);
      else falhou('primeira reserva recusada', `HTTP ${primeira.status} — ${primeira.dados?.erro}`);

      const segunda = await chamar('POST', '/viagens', { token: coord, corpo: corpo(2) });
      if (segunda.status === 409) {
        ok('segunda reserva recusada por conflito', segunda.dados?.erro);
      } else {
        falhou('a verificação de conflito não recusou a sobreposição sequencial',
          `HTTP ${segunda.status} — a falha aqui não é de concorrência, é a ausência da verificação`);
      }
      await limpar();
    }

    /* ---------------- 2. Corrida: mesmo veículo, mesmo período ------------ */
    console.log('\n[2] Corrida — mesmo veículo e mesmo período, requisições simultâneas');
    for (let rodada = 1; rodada <= RODADAS; rodada++) {
      const { saida, retorno } = janela(400 + rodada);
      const respostas = await emParalelo(SIMULTANEAS, (i) => chamar('POST', '/viagens', {
        token: tokens[i % tokens.length],
        corpo: {
          veiculo_id: veiculoA, data_saida: saida, data_retorno: retorno,
          destino: `${MARCA} veiculo r${rodada} n${i}`
        }
      }));

      relatar('veiculo', rodada, respostas, 'reservas para o mesmo veículo');
      await limpar();
    }

    /* ---------------- 3. Corrida: mesmo motorista, veículos diferentes ---- */
    console.log('\n[3] Corrida — mesmo motorista em veículos diferentes');
    for (let rodada = 1; rodada <= (cabeNaCnh ? RODADAS : 0); rodada++) {
      const { saida, retorno } = janela(baseMotorista + rodada);
      /*
       * Metade das requisições vai para cada veículo: o que precisa colidir
       * aqui é o motorista, e com um veículo só a recusa poderia vir do
       * conflito de veículo, sem dizer nada sobre a agenda da pessoa.
       */
      const respostas = await emParalelo(SIMULTANEAS, (i) => chamar('POST', '/viagens', {
        token: tokens[i % tokens.length],
        corpo: {
          veiculo_id: i % 2 === 0 ? veiculoA : veiculoB,
          motorista_id: motorista,
          data_saida: saida, data_retorno: retorno,
          destino: `${MARCA} motorista r${rodada} n${i}`
        }
      }));

      relatar('motorista', rodada, respostas, 'viagens para o mesmo motorista no mesmo horário');
      await limpar();
    }
    if (!cabeNaCnh) console.log('  cenário pulado: a CNH do motorista vence antes da janela');

    /* ---------------- 4. Corrida na escala do motorista ------------------- */
    console.log('\n[4] Corrida — escalar o mesmo motorista em viagens simultâneas');
    for (let rodada = 1; rodada <= (cabeNaCnh ? RODADAS : 0); rodada++) {
      const { saida, retorno } = janela(baseEscala + rodada);

      /*
       * As viagens nascem sem motorista, em veículos diferentes e no mesmo
       * horário — situação legítima, porque veículos distintos não conflitam
       * entre si. A corrida acontece depois, quando duas pessoas escalam o
       * mesmo motorista para as duas ao mesmo tempo.
       */
      const criadas = [];
      for (const [indice, veiculo] of [veiculoA, veiculoB].entries()) {
        const r = await chamar('POST', '/viagens', {
          token: admin,
          corpo: {
            veiculo_id: veiculo, data_saida: saida, data_retorno: retorno,
            destino: `${MARCA} escala r${rodada} v${indice}`
          }
        });
        if (r.status === 201) criadas.push(r.dados.id);
      }

      if (criadas.length < 2) {
        console.log(`  rodada ${String(rodada).padStart(2)}  pulada — não foi possível criar as duas viagens`);
        await limpar();
        continue;
      }

      const respostas = await emParalelo(criadas.length, (i) =>
        chamar('PUT', `/viagens/${criadas[i]}/motorista`, {
          token: tokens[i % tokens.length],
          corpo: { motorista_id: motorista }
        }));

      relatar('escala', rodada, respostas,
        'escalas do mesmo motorista no mesmo horário', 200);
      await limpar();
    }
    if (!cabeNaCnh) console.log('  cenário pulado: a CNH do motorista vence antes da janela');

    /* ---------------- resultado ------------------------------------------ */
    console.log('\n' + '='.repeat(72));
    console.log('Resultado');
    console.log('='.repeat(72));

    const resumir = (nome, rodadas) => {
      console.log(`\n${nome}`);
      if (!rodadas.length) {
        console.log('  cenário não executado');
        inconclusivos.push(`${nome}: cenário não executado`);
        return;
      }

      const validas = rodadas.filter((r) => r.valida);
      const invalidas = rodadas.length - validas.length;
      const comDuplicata = validas.filter((r) => r.aceitas > 1).length;
      const pior = validas.length ? Math.max(...validas.map((r) => r.aceitas)) : 0;
      const excedentes = validas.reduce((s, r) => s + Math.max(0, r.aceitas - 1), 0);

      console.log(`  rodadas válidas       : ${validas.length} de ${rodadas.length}`);
      console.log(`  rodadas com duplicata : ${comDuplicata} de ${validas.length}`);
      console.log(`  pior caso             : ${pior} aceita(s) onde só cabia 1`);
      console.log(`  reservas indevidas    : ${excedentes}`);

      if (invalidas) {
        const razoes = [...new Set(rodadas.filter((r) => !r.valida).flatMap((r) => r.razoes))];
        console.log(`  rodadas inválidas     : ${invalidas} — ${razoes.join(' | ')}`);
      }

      if (comDuplicata) {
        achados.push(`${nome}: ${comDuplicata} de ${validas.length} rodadas válidas `
          + `aceitaram mais de uma reserva (${excedentes} indevidas)`);
      } else if (!validas.length) {
        inconclusivos.push(`${nome}: nenhuma rodada válida — o cenário não chegou a medir`);
      }
    };

    resumir('Mesmo veículo, mesmo período', relatorio.veiculo);
    resumir('Mesmo motorista, veículos diferentes', relatorio.motorista);
    resumir('Escala do mesmo motorista', relatorio.escala);
  } finally {
    const removidos = await limpar();
    const [[sobrou]] = await conexao.execute(
      'SELECT COUNT(*) AS total FROM viagens WHERE destino LIKE ?', [`%${MARCA}%`]);
    await conexao.end();
    console.log(`\n  limpeza: ${removidos} registro(s) removido(s); `
      + `${sobrou.total} remanescente(s)`);
  }

  console.log('\n' + '='.repeat(72));
  if (inconclusivos.length) {
    console.log('ATENÇÃO — cenários que não chegaram a medir:');
    for (const i of inconclusivos) console.log(`  - ${i}`);
    console.log('Para estes, o resultado não é "sem defeito": é "não testado".\n');
  }
  if (achados.length) {
    console.log('CONFIRMADO — a verificação de conflito não resiste a requisições simultâneas:');
    for (const a of achados) console.log(`  - ${a}`);
    console.log('\nA causa é a leitura e a gravação em operações separadas, sem transação');
    console.log('nem bloqueio. A correção é a mesma aplicada à numeração de protocolo:');
    console.log('executar a verificação e a inserção na mesma transação, bloqueando as');
    console.log('linhas do período com SELECT ... FOR UPDATE, ou criar uma restrição no');
    console.log('banco que o segundo INSERT não consiga satisfazer.');
  } else {
    const rodadasValidas = Object.values(relatorio)
      .reduce((s, r) => s + r.filter((x) => x.valida).length, 0);
    console.log('NENHUMA DUPLICATA OBSERVADA');
    console.log(`\nEm ${rodadasValidas} rodadas válidas, exatamente uma reserva foi aceita em cada`);
    console.log('uma, e as demais foram recusadas por conflito de agenda. É o resultado');
    console.log('esperado de uma verificação atômica: a primeira requisição a chegar grava,');
    console.log('e as que chegam enquanto ela está em curso encontram o horário ocupado.');
    console.log('\nO que isto não prova: um teste de concorrência demonstra a existência de');
    console.log('uma corrida, não a sua ausência. Um resultado limpo diz que, nesta máquina');
    console.log('e sob esta carga, a serialização se manteve — e o intervalo que ela fecha');
    console.log('volta a importar se a implementação mudar. Para aumentar a confiança, vale');
    console.log('repetir com mais carga: npm run rf031 -- 20 40');
  }
  console.log('='.repeat(72));
  process.exit(achados.length ? 1 : 0);
}

principal().catch((erro) => {
  console.error('\nFalha inesperada:', erro.message);
  process.exit(1);
});
