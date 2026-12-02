import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { ambiente } from '../config/ambiente.js';
import { cifrar, hashBusca, estaCifrado } from '../utils/cripto.js';
import { MODELOS } from './modelos-mensagem.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Cria o banco de dados (se não existir) e aplica o esquema de tabelas.
 * Uso: npm run migrar
 */
/**
 * Cadastra os modelos de mensagem que ainda nao existem.
 *
 * Preserva o que foi editado pela Administracao: so insere o que falta.
 */
async function semearModelos(conexao) {
  let novos = 0;
  for (const m of MODELOS) {
    const [existe] = await conexao.query(
      'SELECT 1 FROM templates_notificacao WHERE chave = ?', [m.chave]);
    if (existe.length) continue;
    await conexao.query(
      `INSERT INTO templates_notificacao (chave, descricao, assunto, corpo, variaveis)
       VALUES (?,?,?,?,?)`, [m.chave, m.descricao, m.assunto, m.corpo, m.variaveis]);
    novos += 1;
  }
  return novos;
}

async function migrar() {
  const { host, port, user, password, database } = ambiente.banco;

  console.log(`\n  Conectando em ${user}@${host}:${port} ...`);
  let conexao;
  try {
    conexao = await mysql.createConnection({ host, port, user, password, multipleStatements: true });
  } catch (erro) {
    console.error('\n  Não foi possível conectar ao MySQL.');
    console.error(`  Detalhe: ${erro.message}\n`);
    console.error('  Verifique se o servidor MySQL está rodando e se as credenciais');
    console.error('  em server/.env (DB_USER, DB_PASSWORD, DB_HOST, DB_PORT) estão corretas.\n');
    process.exit(1);
  }

  await conexao.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci`
  );
  console.log(`  Banco "${database}" pronto.`);

  await conexao.changeUser({ database });

  const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  await conexao.query(sql);
  console.log('  Tabelas criadas/atualizadas com sucesso.');

  // Ajustes em bancos criados antes desta versao (CREATE TABLE IF NOT EXISTS nao altera colunas)
  await conexao.query(
    `ALTER TABLE usuarios
       MODIFY COLUMN perfil ENUM('DESENVOLVEDOR','ADMIN','COORDENACAO','SOLICITANTE','MOTORISTA') NOT NULL`
  ).catch(() => {});
  console.log('  Estrutura de perfis atualizada.');

  /*
   * RF015 - periodo de indisponibilidade do veiculo.
   * O MySQL nao aceita ADD COLUMN IF NOT EXISTS, entao a coluna e consultada
   * antes. Assim a migracao pode ser executada quantas vezes for preciso.
   */
  const novasColunas = [
    ['veiculos', 'indisponivel_de', 'DATE NULL AFTER situacao'],
    ['veiculos', 'indisponivel_ate', 'DATE NULL AFTER indisponivel_de'],
    ['veiculos', 'motivo_indisponibilidade', 'VARCHAR(200) NULL AFTER indisponivel_ate'],
    ['veiculos', 'codigo_fipe', 'VARCHAR(20) NULL AFTER motivo_indisponibilidade'],
    /*
     * RF028 / RF029 - comprovante de pagamento.
     * Fica em coluna separada do anexo porque sao documentos diferentes: na
     * multa, `anexo` guarda a notificacao da infracao e `comprovante` guarda o
     * pagamento. Juntar os dois impediria verificar cada criterio em separado.
     */
    ['taxas', 'comprovante', 'MEDIUMTEXT NULL AFTER valor_pago'],
    ['multas', 'comprovante', 'MEDIUMTEXT NULL AFTER anexo'],
    /*
     * RF033 - aprovacao posterior do deslocamento nao previsto.
     * A coluna aprovacao so tem valor nas viagens marcadas como nao previstas;
     * nas demais fica nula, porque elas nascem de uma solicitacao ja aprovada.
     */
    ['viagens', 'aprovacao', "VARCHAR(20) NULL AFTER justificativa"],
    ['viagens', 'aprovado_por', 'INT NULL AFTER aprovacao'],
    ['viagens', 'aprovado_em', 'DATETIME NULL AFTER aprovado_por'],
    ['viagens', 'parecer', 'VARCHAR(500) NULL AFTER aprovado_em'],
    /* RF036 - ativacao e data de vigencia da regra. */
    ['regras', 'ativa', 'TINYINT(1) NOT NULL DEFAULT 1 AFTER versao'],
    ['regras', 'vigencia', 'DATE NULL AFTER ativa'],
    /*
     * RF057 - devolucao do veiculo apos a manutencao.
     * Sem uma data de termino, a manutencao era um evento instantaneo e o
     * veiculo, uma vez marcado como MANUTENCAO, dependia de alguem lembrar de
     * liberar. A previsao permite que a rotina do sistema faca isso.
     */
    ['manutencoes', 'previsao_retorno', 'DATE NULL AFTER km'],
    ['manutencoes', 'concluida_em', 'DATE NULL AFTER previsao_retorno'],
    /*
     * RF049 - localizacao de cada etapa do ciclo.
     * Uma coluna por etapa, espelhando chegada_em / inicio_em / fim_em: a
     * confirmacao e a posicao daquele momento andam juntas, e separa-las em
     * outra tabela so criaria um JOIN para ler tres campos.
     */
    ['viagens', 'chegada_local', 'VARCHAR(120) NULL AFTER fim_em'],
    ['viagens', 'inicio_local', 'VARCHAR(120) NULL AFTER chegada_local'],
    ['viagens', 'fim_local', 'VARCHAR(120) NULL AFTER inicio_local'],
    /*
     * RF061 - criptografia dos dados sensiveis.
     *
     * O texto cifrado e bem maior que o documento original, entao as colunas
     * de CPF e CNH precisam crescer. A cpf_hash guarda a impressao digital
     * que substitui a busca por igualdade, que deixou de funcionar quando o
     * CPF passou a ser cifrado com vetor aleatorio.
     */
    ['passageiros', 'cpf_hash', 'CHAR(64) NULL AFTER cpf'],
    /*
     * RF060 - envio por canal externo.
     *
     * O chat do Telegram so existe depois que a pessoa fala com o bot: e ele
     * quem devolve o identificador. Por isso a coluna e opcional e so e
     * preenchida quando o proprio usuario vincula a conta.
     *
     * As colunas de notificacao transformam a tabela, que ate aqui era
     * apenas a caixa de entrada, em registro de envio: o que foi tentado,
     * para onde, quantas vezes e com qual erro.
     */
    ['usuarios', 'telegram_chat_id', 'VARCHAR(32) NULL AFTER telefone'],
    ['notificacoes', 'status', "VARCHAR(20) NOT NULL DEFAULT 'ENTREGUE' AFTER canal"],
    ['notificacoes', 'destino', 'VARCHAR(150) NULL AFTER status'],
    ['notificacoes', 'tentativas', 'INT NOT NULL DEFAULT 0 AFTER destino'],
    ['notificacoes', 'erro', 'VARCHAR(255) NULL AFTER tentativas'],
    ['notificacoes', 'enviado_em', 'DATETIME NULL AFTER erro']
  ];

  /* As colunas que guardam texto cifrado precisam de espaco. */
  const alargar = [
    ['passageiros', 'cpf', 'VARCHAR(255) NULL'],
    ['passageiros_frequentes', 'cpf', 'VARCHAR(255) NULL'],
    ['motoristas', 'cnh', 'VARCHAR(255) NOT NULL'],
    /*
     * RF031 - motorista a definir.
     *
     * O CREATE TABLE IF NOT EXISTS nao altera coluna existente, entao bancos
     * criados antes desta versao continuariam com motorista_id NOT NULL e
     * recusariam o agendamento sem motorista com erro de banco, que chega a
     * tela como falha generica. O MODIFY e idempotente: rodar de novo apenas
     * confirma o que ja esta.
     */
    ['viagens', 'motorista_id', 'INT NULL']
  ];
  let adicionadas = 0;
  for (const [tabela, coluna, definicao] of novasColunas) {
    const [existe] = await conexao.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
      [database, tabela, coluna]);
    if (existe.length) continue;
    await conexao.query(`ALTER TABLE \`${tabela}\` ADD COLUMN \`${coluna}\` ${definicao}`);
    adicionadas += 1;
  }
  console.log(adicionadas
    ? `  ${adicionadas} coluna(s) nova(s) adicionada(s).`
    : '  Nenhuma coluna nova a adicionar.');

  /*
   * RF061 - espaco para o texto cifrado e cifragem do que ja existe.
   *
   * O MODIFY e aplicado sempre: ele e idempotente e, se a coluna ja estiver
   * no tamanho certo, o MySQL apenas confirma. A cifragem, essa sim, precisa
   * reconhecer o que ja passou por aqui, e por isso o valor cifrado carrega
   * um prefixo: rodar a migracao duas vezes nao cifra em cima do cifrado.
   */
  for (const [tabela, coluna, definicao] of alargar) {
    await conexao.query(`ALTER TABLE \`${tabela}\` MODIFY \`${coluna}\` ${definicao}`);
  }

  const SENSIVEIS = [
    ['motoristas', 'cnh', null],
    ['passageiros', 'cpf', 'cpf_hash'],
    ['passageiros_frequentes', 'cpf', null]
  ];
  let cifrados = 0;
  for (const [tabela, coluna, colunaHash] of SENSIVEIS) {
    const [linhas] = await conexao.query(
      `SELECT id, \`${coluna}\` AS valor FROM \`${tabela}\`
        WHERE \`${coluna}\` IS NOT NULL AND \`${coluna}\` <> ''`);

    for (const linha of linhas) {
      if (estaCifrado(linha.valor)) continue;
      const campos = [`\`${coluna}\` = ?`];
      const valores = [cifrar(linha.valor)];
      if (colunaHash) {
        campos.push(`\`${colunaHash}\` = ?`);
        valores.push(hashBusca(linha.valor));
      }
      await conexao.query(
        `UPDATE \`${tabela}\` SET ${campos.join(', ')} WHERE id = ?`, [...valores, linha.id]);
      cifrados += 1;
    }
  }
  console.log(cifrados
    ? `  ${cifrados} documento(s) sensivel(is) cifrado(s) em repouso.`
    : '  Nenhum documento a cifrar: todos ja estao protegidos.');

  /*
   * Separacao entre situacao operacional e registro ativo.
   *
   * Ate esta versao, 'INATIVO' existia como situacao e convivia com a coluna
   * ativo, de modo que o mesmo veiculo podia aparecer como inativo por dois
   * caminhos. A situacao passou a descrever apenas o estado operacional, e a
   * saida da frota ficou na coluna ativo. Os registros antigos sao convertidos
   * aqui; rodar de novo nao faz efeito, porque nao sobra nenhum INATIVO.
   */
  const [convertidos] = await conexao.query(
    "UPDATE veiculos SET ativo = 0, situacao = 'DISPONIVEL' WHERE situacao = 'INATIVO'");
  console.log(convertidos.affectedRows
    ? `  ${convertidos.affectedRows} veiculo(s) com situacao INATIVO passaram a "fora da frota".`
    : '  Nenhum veiculo com situacao INATIVO a converter.');

  /*
   * RF044 - protocolo das solicitacoes no formato 0001/2026.
   *
   * O formato anterior, SOL-2026-0001, nao corresponde a nenhuma convencao
   * de protocolo administrativo. A conversao preserva o ano e a sequencia,
   * entao o numero que alguem anotou continua identificando o mesmo pedido —
   * 17 de 2026 continua sendo 17 de 2026, so muda a grafia.
   *
   * Rodar de novo nao faz efeito: o LIKE so encontra o formato antigo.
   */
  const [protocolos] = await conexao.query(
    `UPDATE solicitacoes
        SET numero = CONCAT(SUBSTRING_INDEX(numero, '-', -1), '/', SUBSTRING_INDEX(SUBSTRING_INDEX(numero, '-', 2), '-', -1))
      WHERE numero LIKE 'SOL-%-%'`);
  console.log(protocolos.affectedRows
    ? `  ${protocolos.affectedRows} solicitacao(oes) renumerada(s) para o formato 0001/2026.`
    : '  Nenhuma solicitacao a renumerar.');

  /*
   * Coluna do e-mail de notificacao.
   *
   * Ate aqui o e-mail de acesso era tambem o endereco de entrega dos avisos,
   * e isso tem uma consequencia que apareceu na pratica: trocar o endereco
   * para onde o aviso chega trocava a credencial de acesso junto, derrubando
   * quem usava o sistema e quebrando as verificacoes automatizadas, que
   * entram com e-mail e senha.
   *
   * Vazia, a coluna significa "usar o e-mail de acesso" — nada muda para
   * quem nao preencher.
   */
  const [colEmailAviso] = await conexao.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'usuarios'
        AND column_name = 'email_notificacao'`);
  if (!colEmailAviso.length) {
    await conexao.query(
      'ALTER TABLE usuarios ADD COLUMN email_notificacao VARCHAR(150) NULL AFTER email');
    console.log('  Coluna email_notificacao criada em usuarios.');
  }

  /*
   * Indice para a ordenacao por data de registro.
   *
   * A listagem de solicitacoes passou a ordenar por criado_em, que e a ordem
   * util para quem abre a tela querendo ver o que entrou. Sem indice, o banco
   * ordena a tabela inteira a cada pagina consultada; com alguns milhares de
   * linhas isso ja aparece como lentidao na troca de pagina.
   */
  const [indices] = await conexao.query(
    `SELECT 1 FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'solicitacoes'
        AND index_name = 'idx_sol_criado'`);
  if (!indices.length) {
    await conexao.query('CREATE INDEX idx_sol_criado ON solicitacoes (criado_em)');
    console.log('  Indice idx_sol_criado criado (ordenacao por data de registro).');
  } else {
    console.log('  Indice idx_sol_criado ja existe.');
  }

  /*
   * Contador de protocolo, para que dois pedidos simultaneos nao recebam o
   * mesmo numero.
   *
   * O numero era obtido com SELECT MAX(numero) + 1 e gravado no INSERT
   * seguinte. Entre uma coisa e outra havia uma janela, e nela cabia outra
   * requisicao: duas pessoas enviando ao mesmo tempo liam o mesmo maximo e
   * tentavam gravar o mesmo protocolo. Como a coluna e UNIQUE, uma das duas
   * recebia erro e perdia o pedido ja preenchido.
   *
   * O defeito nao aparece em uso manual, porque a janela dura milissegundos.
   * Apareceu no teste de carga do RNF012: de 100 solicitacoes enviadas por 20
   * usuarios simultaneos, 83 falharam. E a razao de o requisito existir.
   *
   * A tabela abaixo guarda a ultima sequencia de cada ano, e o incremento
   * passa a ser feito pelo proprio banco, numa instrucao so. A carga inicial
   * parte do maior numero ja usado em cada ano, para que a numeracao continue
   * de onde estava em vez de recomecar e colidir com o que existe.
   */
  await conexao.query(
    `CREATE TABLE IF NOT EXISTS contadores_protocolo (
       ano    INT NOT NULL PRIMARY KEY,
       ultimo INT NOT NULL DEFAULT 0
     )`);

  const [semeados] = await conexao.query(
    `INSERT INTO contadores_protocolo (ano, ultimo)
     SELECT CAST(SUBSTRING_INDEX(numero, '/', -1) AS UNSIGNED) AS ano,
            MAX(CAST(SUBSTRING_INDEX(numero, '/', 1) AS UNSIGNED)) AS ultimo
       FROM solicitacoes
      WHERE numero LIKE '%/%'
      GROUP BY ano
     ON DUPLICATE KEY UPDATE
       ultimo = GREATEST(contadores_protocolo.ultimo, VALUES(ultimo))`);
  console.log(semeados.affectedRows
    ? `  Contador de protocolo sincronizado (${semeados.affectedRows} ano(s)).`
    : '  Contador de protocolo ja estava em dia.');

  /*
   * RF032 - integridade dos trechos percorridos.
   *
   * Um trecho sem viagem nao e apenas lixo: o MySQL reaproveita o id da
   * viagem apagada no proximo AUTO_INCREMENT, e o trecho orfao reaparece
   * dentro de uma viagem nova, que nunca passou por aquele lugar. O sintoma
   * foi visto em teste: uma viagem recem-criada exibia paradas de dias antes.
   *
   * A limpeza vem primeiro porque a chave estrangeira so pode ser criada
   * depois que nao houver linha violando a regra.
   */
  const [orfaos] = await conexao.query(
    `DELETE t FROM trechos_viagem t
      LEFT JOIN viagens v ON v.id = t.viagem_id
      WHERE v.id IS NULL`);
  console.log(orfaos.affectedRows
    ? `  ${orfaos.affectedRows} trecho(s) sem viagem removido(s).`
    : '  Nenhum trecho orfao encontrado.');

  const [temFk] = await conexao.query(
    `SELECT 1 FROM information_schema.table_constraints
      WHERE table_schema = ? AND table_name = 'trechos_viagem'
        AND constraint_name = 'fk_trecho_viagem'`, [database]);
  if (!temFk.length) {
    await conexao.query(
      `ALTER TABLE trechos_viagem
         ADD CONSTRAINT fk_trecho_viagem FOREIGN KEY (viagem_id)
         REFERENCES viagens(id) ON DELETE CASCADE`);
    console.log('  Chave estrangeira fk_trecho_viagem criada (exclusao em cascata).');
  } else {
    console.log('  Chave estrangeira fk_trecho_viagem ja existe.');
  }

  /*
   * RF058 - parametro do alerta de consumo anormal.
   *
   * Entra aqui, e nao so no seed, porque o banco ja em uso nao e semeado de
   * novo. Sem a linha, o codigo usaria o padrao de 30% e a Administracao nao
   * teria onde ajustar a sensibilidade do alerta na tela de regras.
   */
  const novasRegras = [
    ['consumo_desvio_percentual', '30',
      'Queda de km/l, em relacao a media do veiculo, que gera alerta de consumo anormal']
  ];
  let regrasNovas = 0;
  for (const [chave, valor, descricao] of novasRegras) {
    const [existe] = await conexao.query('SELECT 1 FROM regras WHERE chave = ?', [chave]);
    if (existe.length) continue;
    await conexao.query(
      'INSERT INTO regras (chave, valor, descricao) VALUES (?,?,?)', [chave, valor, descricao]);
    regrasNovas += 1;
  }
  console.log(regrasNovas
    ? `  ${regrasNovas} regra(s) nova(s) cadastrada(s).`
    : '  Nenhuma regra nova a cadastrar.');

  /*
   * RF060 - textos padrao das mensagens enviadas por canal externo.
   *
   * Entram pela migracao, e nao pelo seed, porque nao sao dados de
   * demonstracao: sao parte do funcionamento. A Administracao edita o texto
   * pela tela; o cadastro aqui so garante que exista algo coerente desde a
   * primeira execucao. Rodar de novo nao sobrescreve o que foi editado —
   * para voltar ao texto original existe "npm run restaurar-modelos".
   */
  /*
   * Coluna do texto do Telegram nos modelos de mensagem.
   *
   * Ate aqui um texto so servia aos dois canais, e o resultado era um meio
   * termo que nao servia bem a nenhum: longo demais para a notificacao do
   * celular, seco demais para o e-mail. Vazia, a coluna significa "usar o
   * mesmo texto do e-mail", de modo que nada muda para quem nao editar.
   */
  const [colTelegram] = await conexao.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'templates_notificacao'
        AND column_name = 'corpo_telegram'`);
  if (!colTelegram.length) {
    await conexao.query('ALTER TABLE templates_notificacao ADD COLUMN corpo_telegram TEXT NULL AFTER corpo');
    console.log('  Coluna corpo_telegram criada nos modelos de mensagem.');
  }

  const templatesNovos = await semearModelos(conexao);
  console.log(templatesNovos
    ? `  ${templatesNovos} modelo(s) de mensagem cadastrado(s).`
    : '  Nenhum modelo de mensagem novo a cadastrar.');

  /*
   * RF019 / RF029 / RF044 - anexos.
   *
   * Os arquivos ficam na propria linha da tabela, entao o INSERT precisa caber
   * no max_allowed_packet. A instalacao padrao do MySQL/MariaDB usa 1 MB, o que
   * derruba o envio de uma foto e um PDF juntos. Aqui o valor e elevado para
   * 32 MB. O SET GLOBAL vale ate o servico reiniciar; para ficar permanente,
   * adicione max_allowed_packet=32M no my.ini, na secao [mysqld].
   */
  const [[pacote]] = await conexao.query("SHOW VARIABLES LIKE 'max_allowed_packet'");
  const atual = Number(pacote?.Value || 0);
  if (atual < 32 * 1024 * 1024) {
    try {
      await conexao.query('SET GLOBAL max_allowed_packet = 33554432');
      console.log(`  max_allowed_packet elevado de ${(atual / 1024 / 1024).toFixed(0)} MB para 32 MB.`);
      console.log('  Para nao perder no proximo reinicio do MySQL, acrescente ao my.ini:');
      console.log('    [mysqld]');
      console.log('    max_allowed_packet=32M');
    } catch {
      console.log(`  Aviso: max_allowed_packet esta em ${(atual / 1024 / 1024).toFixed(0)} MB e nao pode`);
      console.log('  ser alterado por este usuario. Anexos grandes serao recusados com aviso claro.');
    }
  }

  const [tabelas] = await conexao.query('SHOW TABLES');
  console.log(`  Total de tabelas: ${tabelas.length}\n`);

  await conexao.end();
}

migrar().catch((erro) => {
  console.error('\n  Falha na migração:', erro.message, '\n');
  process.exit(1);
});
