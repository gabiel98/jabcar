import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { ambiente } from '../../server/src/config/ambiente.js';

/**
 * RNF005 - Backup e Recuperação.
 *
 * Métrica: backups diários completos, RTO de até 4 horas e RPO de até 24
 * horas, verificados por teste de restauração.
 * Critério: execução automatizada de backups, restaurações testadas e
 * documentadas, cópias guardadas em local segregado do ambiente primário.
 *
 * O requisito tem uma parte que se mede e uma parte que se decide, e
 * misturá-las produziria conclusão falsa.
 *
 * O que se mede é o RTO: quanto tempo leva, de fato, para voltar a ter o
 * sistema com os dados. Este script executa o ciclo inteiro — gerar a cópia,
 * restaurar num banco separado, conferir que o conteúdo chegou íntegro — e
 * cronometra. É o número que vai para a monografia, e é o único jeito
 * honesto de afirmar que o RTO cabe em quatro horas.
 *
 * O que se decide é o RPO. Ele não é resultado de teste: é consequência da
 * frequência da cópia. Com cópia diária, o pior caso é perder o trabalho de
 * um dia, ou seja, RPO de 24 horas — exatamente o limite do requisito. O que
 * o script confere é que a rotina diária existe e está agendada; afirmar o
 * RPO sem isso seria afirmar uma intenção.
 *
 * A restauração NUNCA vai para o banco de produção. Ela cria um banco com
 * sufixo próprio, confere e o descarta. Um script de verificação que pode
 * apagar o banco real é pior do que não ter verificação, porque convida a
 * ser rodado sem atenção.
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESTINO = process.env.JABCAR_BACKUP_DIR || path.join(RAIZ, 'backups');
const BANCO_TESTE = `${ambiente.banco.database}_restauracao_teste`;

/* Tabelas conferidas depois da restauração: as que contam a história do sistema. */
const TABELAS = ['usuarios', 'veiculos', 'solicitacoes', 'viagens', 'passageiros', 'auditoria'];

const b = ambiente.banco;
const credenciais = [
  `--host=${b.host}`, `--port=${b.port}`, `--user=${b.user}`,
  ...(b.password ? [`--password=${b.password}`] : [])
];

/**
 * Executa um utilitário de linha de comando do banco.
 *
 * Usa spawnSync com lista de argumentos, e não execSync com linha de
 * comando montada por concatenação: a senha e o nome do banco entram como
 * argumentos, sem passar pelo shell. Concatenar aqui seria injeção de
 * comando no próprio script de verificação de segurança.
 *
 * O shell fica desligado, inclusive no Windows, e isso não é detalhe. Com
 * shell ligado, os argumentos voltam a ser uma linha de texto interpretada
 * pelo cmd, e qualquer um que contenha espaço — como a própria consulta em
 * -e "SELECT COUNT(*) FROM usuarios" — é quebrado em pedaços. Foi o que
 * aconteceu na primeira execução: todas as tabelas apareceram como
 * "ausente" porque o comando nunca chegou inteiro ao banco, e o script
 * leu a falha de sintaxe como tabela inexistente.
 *
 * No Windows, sem shell, o Node não resolve o .exe sozinho a partir do
 * nome: por isso o programa é procurado no PATH aqui, uma vez, e chamado
 * pelo caminho completo.
 */
const cacheCaminho = new Map();

function acharPrograma(nome) {
  if (cacheCaminho.has(nome)) return cacheCaminho.get(nome);
  if (process.platform !== 'win32') { cacheCaminho.set(nome, nome); return nome; }

  const pastas = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const pasta of pastas) {
    const alvo = path.join(pasta, `${nome}.exe`);
    if (fs.existsSync(alvo)) { cacheCaminho.set(nome, alvo); return alvo; }
  }
  throw new Error(
    `"${nome}" não foi encontrado no PATH.\n`
    + '  Acrescente a pasta bin da instalação do banco e reabra o terminal.\n'
    + '  No XAMPP costuma ser C:\\xampp\\mysql\\bin; no instalador oficial do\n'
    + '  MySQL, C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin.');
}

function rodar(programa, argumentos, entrada) {
  const r = spawnSync(acharPrograma(programa), argumentos, {
    encoding: 'utf8', input: entrada, maxBuffer: 512 * 1024 * 1024, shell: false
  });
  if (r.error) throw new Error(`Falha ao executar ${programa}: ${r.error.message}`);
  return r;
}

const segundos = (ms) => (ms / 1000).toFixed(1);

async function principal() {
  const relatorio = { data: new Date().toISOString(), etapas: [] };
  const anotar = (etapa, ok, detalhe, ms) => {
    relatorio.etapas.push({ etapa, ok, detalhe, ms });
    console.log(`  ${ok ? 'ok  ' : 'FALHA'} ${etapa}${ms !== undefined ? ` (${segundos(ms)}s)` : ''}`
      + `${detalhe ? ` — ${detalhe}` : ''}`);
  };

  console.log('='.repeat(68));
  console.log('RNF005 - ciclo de backup e restauração');
  console.log(`Banco de origem: ${b.database} em ${b.host}:${b.port}`);
  console.log(`Banco de restauração: ${BANCO_TESTE} (criado e descartado)`);
  console.log('='.repeat(68));

  /*
   * A pasta de destino é verificada antes de qualquer outra coisa.
   *
   * Na primeira execução ela só era criada na etapa da cópia, e o script
   * percorreu a contagem de seis tabelas para então falhar porque o disco
   * apontado não existia. Num teste de minutos isso é só irritante; num
   * banco grande, seriam minutos de dump jogados fora por um caminho
   * digitado errado. Verificação barata vem primeiro.
   */
  try {
    fs.mkdirSync(DESTINO, { recursive: true });
    /* Criar a pasta não garante que dá para escrever nela: testa de fato. */
    const teste = path.join(DESTINO, '.escrita-teste');
    fs.writeFileSync(teste, 'ok');
    fs.unlinkSync(teste);
    console.log(`\nDestino da cópia: ${DESTINO}`);
  } catch (e) {
    console.error(`\nNão é possível gravar em ${DESTINO}`);
    console.error(`  ${e.code === 'ENOENT'
      ? 'O caminho não existe — confira se a unidade está correta e conectada.'
      : e.message}`);
    console.error('\n  Aponte outro destino e repita:');
    console.error('    $env:JABCAR_BACKUP_DIR = "C:\\backups-jabcar"');
    console.error('    npm run rnf005');
    console.error('\n  Sem a variável, a cópia vai para a pasta "backups" do projeto —');
    console.error('  o script registra a ressalva de que ela fica no mesmo disco da aplicação.');
    process.exit(1);
  }

  /* ---------- 1. Estado inicial, para comparar depois ---------- */
  console.log('\n[1] Contagem antes da cópia');
  const antes = {};
  for (const t of TABELAS) {
    const r = rodar('mysql', [...credenciais, b.database, '-N', '-B',
      '-e', `SELECT COUNT(*) FROM ${t}`]);
    antes[t] = r.status === 0 ? Number(r.stdout.trim()) : null;
    /*
     * Quando a consulta falha, o motivo vai junto. "tabela ausente" sozinho
     * é um diagnóstico que pode estar errado: na primeira execução ele
     * apareceu nas seis tabelas, e nenhuma estava ausente — o comando é que
     * não chegava inteiro ao banco.
     */
    console.log(`      ${t.padEnd(14)} ${antes[t] ?? `erro: ${(r.stderr || '').trim().slice(0, 80)}`}`);
  }

  /* ---------- 2. Cópia completa ---------- */
  console.log('\n[2] Geração da cópia');
  const marca = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const arquivo = path.join(DESTINO, `jabcar-${marca}.sql`);

  let t0 = Date.now();
  const dump = rodar('mysqldump', [
    ...credenciais,
    /*
     * As rotinas e os gatilhos entram na cópia. Sem eles a restauração
     * devolveria as tabelas e perderia o comportamento, e o sistema voltaria
     * parecendo íntegro enquanto estaria pela metade — o pior tipo de falha
     * de recuperação, porque não se anuncia.
     */
    '--routines', '--triggers', '--events',
    '--single-transaction',   // cópia consistente sem travar a aplicação
    '--default-character-set=utf8mb4',
    b.database
  ]);
  const msCopia = Date.now() - t0;

  if (dump.status !== 0) {
    anotar('geração da cópia', false, dump.stderr?.slice(0, 300), msCopia);
    return encerrar(relatorio, 1);
  }
  fs.writeFileSync(arquivo, dump.stdout, 'utf8');
  const tamanho = (fs.statSync(arquivo).size / 1024 / 1024).toFixed(2);
  /* Só o nome do arquivo: o caminho completo levaria o usuário da máquina
     para dentro da evidência, que é publicada com o projeto. */
  anotar('geração da cópia', true, `${tamanho} MB em ${path.basename(arquivo)}`, msCopia);

  /* ---------- 3. Restauração em banco separado ---------- */
  console.log('\n[3] Restauração em banco separado');
  t0 = Date.now();

  rodar('mysql', [...credenciais, '-e',
    `DROP DATABASE IF EXISTS \`${BANCO_TESTE}\`; `
    + `CREATE DATABASE \`${BANCO_TESTE}\` CHARACTER SET utf8mb4;`]);

  const restauro = rodar('mysql', [...credenciais, BANCO_TESTE],
    fs.readFileSync(arquivo, 'utf8'));
  const msRestauro = Date.now() - t0;

  if (restauro.status !== 0) {
    anotar('restauração', false, restauro.stderr?.slice(0, 300), msRestauro);
    return encerrar(relatorio, 1);
  }
  anotar('restauração', true, `banco ${BANCO_TESTE} reconstruído`, msRestauro);

  /* ---------- 4. Integridade do que voltou ---------- */
  console.log('\n[4] Conferência do conteúdo restaurado');
  let divergencias = 0;
  for (const t of Object.keys(antes)) {
    if (antes[t] === null) continue;
    const r = rodar('mysql', [...credenciais, BANCO_TESTE, '-N', '-B',
      '-e', `SELECT COUNT(*) FROM ${t}`]);
    const depois = r.status === 0 ? Number(r.stdout.trim()) : null;
    const ok = depois === antes[t];
    if (!ok) divergencias++;
    anotar(`tabela ${t}`, ok, `${antes[t]} antes, ${depois} depois`);
  }

  /*
   * A contagem de linhas não é prova de integridade por si: o mesmo número
   * de linhas com conteúdo trocado passaria. Por isso a conferência inclui
   * uma leitura de dado cifrado — se a chave e o formato sobreviveram à
   * cópia, o conteúdo veio junto, e não só a estrutura.
   */
  const cifrado = rodar('mysql', [...credenciais, BANCO_TESTE, '-N', '-B',
    '-e', "SELECT COUNT(*) FROM motoristas WHERE cnh LIKE 'enc:v1:%'"]);
  if (cifrado.status === 0) {
    const n = Number(cifrado.stdout.trim());
    anotar('dados cifrados preservados', n > 0, `${n} CNH no formato enc:v1:`);
  }

  /* ---------- 5. Rotina diária e local segregado ---------- */
  console.log('\n[5] Condições do requisito que não se medem por execução');

  /*
   * O RPO de 24 horas depende de a cópia acontecer diariamente sem que
   * alguém se lembre de rodar. Em Windows isso é uma tarefa agendada; a
   * conferência pergunta ao próprio agendador.
   */
  if (process.platform === 'win32') {
    /*
     * A tarefa agendada deve chamar "npm run backup", que só gera a cópia,
     * e não este script, que faz o ciclo completo de verificação. Agendar a
     * verificação significaria restaurar o banco todas as madrugadas: gasto
     * sem retorno, e um banco descartável criado por dia. As duas coisas têm
     * cadências diferentes de propósito — a cópia é diária, a prova de que
     * ela presta é periódica.
     */
    const t = spawnSync('schtasks', ['/query', '/tn', 'JabCar-Backup', '/fo', 'LIST', '/v'],
      { encoding: 'utf8', shell: false });
    const saida = t.stdout || '';
    const existe = t.status === 0;
    const chamaOCerto = /run backup/i.test(saida);

    anotar('rotina diária agendada', existe && chamaOCerto,
      !existe ? 'tarefa "JabCar-Backup" ausente — o RPO de 24h depende dela'
        : chamaOCerto ? 'tarefa "JabCar-Backup" ativa, chamando npm run backup'
          : 'tarefa existe mas não chama "npm run backup" — confira o comando');
  }

  /*
   * "Local segregado do ambiente primário" quer dizer que a cópia sobreviva
   * ao que destruir o primário. Há duas formas de conseguir isso, e a
   * primeira versão deste teste só reconhecia uma.
   *
   * A óbvia é outro disco físico. A outra é uma pasta sincronizada com a
   * nuvem: o arquivo continua no mesmo volume, mas existe também fora da
   * máquina, e é de lá que se recupera quando o disco falha ou o computador
   * é roubado. Tratar as duas como equivalentes seria errado em um ponto —
   * a sincronização propaga a exclusão, então ela não protege contra apagar
   * por engano do mesmo jeito que uma cópia offline — mas protege contra a
   * perda do equipamento, que é o cenário que o requisito tem em vista.
   *
   * O que continua reprovando é a cópia puramente local no mesmo volume da
   * aplicação: nesse caso um disco que falha leva junto o sistema e tudo
   * que serviria para trazê-lo de volta.
   */
  const SINCRONIZADAS = [/onedrive/i, /dropbox/i, /google ?drive/i, /icloud/i];
  const mesmoDisco = path.parse(DESTINO).root === path.parse(RAIZ).root;
  const sincronizada = SINCRONIZADAS.some((r) => r.test(DESTINO));

  /*
   * O destino entra na evidência sem o caminho completo.
   *
   * A evidência é publicada junto com o projeto, e o caminho absoluto carrega
   * o nome de usuário de quem rodou — informação que não acrescenta nada ao
   * requisito e que ninguém pensa em remover antes de publicar. O que o
   * critério precisa saber é se a cópia sai do volume da aplicação e se o
   * destino é sincronizado; as duas coisas continuam registradas.
   */
  const destinoAnonimo = `<PASTA-DE-BACKUP>${path.sep}${path.basename(DESTINO)}`;

  anotar('cópia fora do alcance de uma falha do equipamento',
    !mesmoDisco || sincronizada,
    !mesmoDisco ? `${destinoAnonimo} está em outro volume`
      : sincronizada ? `${destinoAnonimo} é pasta sincronizada: a cópia existe também `
        + 'fora da máquina. Observação: a sincronização propaga exclusões, '
        + 'portanto protege contra perda do equipamento, não contra apagar por engano'
        : `${destinoAnonimo} está no mesmo volume do projeto e sem sincronização; `
          + 'aponte JABCAR_BACKUP_DIR para disco externo ou pasta sincronizada');

  /* ---------- 6. RTO medido ---------- */
  const rto = msCopia + msRestauro;
  const LIMITE_RTO = 4 * 60 * 60 * 1000;
  console.log('\n' + '='.repeat(68));
  console.log(`RTO medido: ${segundos(rto)}s (cópia ${segundos(msCopia)}s `
    + `+ restauração ${segundos(msRestauro)}s)`);
  console.log(`Limite do requisito: 4 horas (${LIMITE_RTO / 1000}s)`);
  console.log(`Margem: ${((1 - rto / LIMITE_RTO) * 100).toFixed(2)}%`);
  console.log('\nRPO: 24 horas, decorrente da cópia diária — não é resultado desta medição,');
  console.log('e vale apenas enquanto a rotina agendada estiver ativa.');
  console.log('\nRessalva para a monografia: o RTO acima é o tempo de máquina. O RTO real');
  console.log('inclui perceber a falha, decidir restaurar e conseguir acesso ao servidor,');
  console.log('que não se cronometram aqui. A folga de margem é o que cobre essa diferença.');

  relatorio.rto_ms = rto;
  relatorio.rto_limite_ms = LIMITE_RTO;
  relatorio.rpo_horas = 24;
  relatorio.arquivo = arquivo;

  /* ---------- 7. Descarte do banco de teste ---------- */
  rodar('mysql', [...credenciais, '-e', `DROP DATABASE IF EXISTS \`${BANCO_TESTE}\`;`]);
  console.log(`\nBanco ${BANCO_TESTE} descartado. A cópia foi mantida em ${arquivo}`);

  const falhas = relatorio.etapas.filter((e) => !e.ok).length;
  return encerrar(relatorio, falhas || divergencias ? 1 : 0);
}

function encerrar(relatorio, codigo) {
  /*
   * Grava com marca de tempo, além do nome fixo.
   *
   * A versão anterior só escrevia em rnf005-resultado.json, e cada execução
   * apagava a anterior. Isso produziu divergência entre o número registrado
   * na planilha — de uma execução — e o arquivo guardado, que era de outra.
   * Nenhuma das duas medições estava errada, mas arquivo que contradiz o
   * texto é pior que arquivo nenhum.
   */
  const pasta = path.join(RAIZ, 'verificacoes/bloco4/evidencias');
  fs.mkdirSync(pasta, { recursive: true });
  const conteudo = JSON.stringify(relatorio, null, 2);
  const marca = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  fs.writeFileSync(path.join(pasta, `rnf005-${marca}.json`), conteudo, 'utf8');
  fs.writeFileSync(path.join(pasta, 'rnf005-resultado.json'), conteudo, 'utf8');
  console.log('\nRelatório em verificacoes/bloco4/evidencias/rnf005-resultado.json');
  process.exit(codigo);
}

principal().catch((e) => { console.error('\nFalha:', e.message); process.exit(1); });
