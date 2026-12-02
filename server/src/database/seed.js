import bcrypt from 'bcryptjs';
import { pool, executar, consultarUm } from '../config/banco.js';
import { gerarToken } from '../utils/apoio.js';
import { cifrar, hashBusca } from '../utils/cripto.js';

const hash = (senha) => bcrypt.hashSync(senha, 10);

/** Data deslocada em N dias a partir de hoje (formato YYYY-MM-DD). */
const dia = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Data e hora no formato aceito pelo MySQL. */
const dh = (n, hora = '08:00') => `${dia(n)} ${hora}:00`;

const TABELAS = [
  'providencias', 'multas', 'taxas', 'abastecimentos', 'estabelecimentos',
  'manutencoes', 'itens_manutencao', 'ocorrencias', 'viagens', 'passageiros',
  'passageiros_frequentes', 'solicitacao_historico', 'solicitacoes', 'km_historico',
  'eventos_veiculo', 'acessorios', 'veiculos', 'garagens', 'motoristas',
  'notificacoes', 'auditoria', 'permissoes', 'regras', 'cadastros_auxiliares',
  'convites', 'usuarios',
  /*
   * O contador de protocolo entra na limpeza junto com as solicitacoes.
   *
   * Se ficasse de fora, a carga de demonstracao recomecaria do zero nas
   * solicitacoes e o contador continuaria no valor antigo: a primeira
   * solicitacao nova receberia um numero alto e sem relacao com nada, e a
   * sequencia da base de demonstracao deixaria de comecar em 0001.
   */
  'contadores_protocolo'
];

async function limpar() {
  console.log('  Limpando dados anteriores...');
  // FOREIGN_KEY_CHECKS vale por conexão, então todo o bloco roda na mesma.
  const conexao = await pool.getConnection();
  try {
    await conexao.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const tabela of TABELAS) await conexao.query(`TRUNCATE TABLE \`${tabela}\``);
    await conexao.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conexao.release();
  }
}

async function inserir(tabela, colunas, valores) {
  const sql = `INSERT INTO \`${tabela}\` (${colunas.join(',')}) VALUES (${colunas.map(() => '?').join(',')})`;
  const { insertId } = await executar(sql, valores);
  return insertId;
}

async function popular() {
  // ---------------- USUARIOS ----------------
  console.log('  Criando usuários...');
  const U = {};
  const usuarios = [
    ['dev',    'Desenvolvimento JabCar',           'dev@jabcar.ufrr.br',              '(95) 99100-0000', 'DESENVOLVEDOR'],
    ['admin',  'Gabriel Peixoto Menezes da Costa', 'admin@jabcar.ufrr.br',            '(95) 99100-0001', 'ADMIN'],
    ['coord',  'Marta Nogueira Lima',              'coordenacao@jabcar.ufrr.br',      '(95) 99100-0002', 'COORDENACAO'],
    ['coord2', 'Ricardo Alves Batista',            'ricardo.coord@jabcar.ufrr.br',    '(95) 99100-0003', 'COORDENACAO'],
    ['sol1',   'Ana Paula Ribeiro',                'ana.ribeiro@jabcar.ufrr.br',      '(95) 99100-0010', 'SOLICITANTE'],
    ['sol2',   'Carlos Eduardo Souza',             'carlos.souza@jabcar.ufrr.br',     '(95) 99100-0011', 'SOLICITANTE'],
    ['mot1',   'Jose Bezerra da Silva',            'jose.motorista@jabcar.ufrr.br',   '(95) 99100-0020', 'MOTORISTA'],
    ['mot2',   'Antônio Carlos Ferreira',          'antonio.motorista@jabcar.ufrr.br','(95) 99100-0021', 'MOTORISTA'],
    ['mot3',   'Fernanda Costa Martins',           'fernanda.motorista@jabcar.ufrr.br','(95) 99100-0022','MOTORISTA']
  ];
  for (const [chave, nome, email, telefone, perfil] of usuarios) {
    U[chave] = await inserir('usuarios',
      ['nome', 'email', 'senha_hash', 'telefone', 'perfil', 'trocar_senha'],
      [nome, email, hash('jabcar123'), telefone, perfil, 0]);
  }

  const motoristas = [
    [U.mot1, '23890123475', 'D',  dia(400)],
    [U.mot2, '34701234504', 'AD', dia(45)],
    [U.mot3, '45612345690', 'B',  dia(700)]
  ];
  /*
   * RF061 - a CNH entra cifrada já na carga de demonstração.
   *
   * Se o seed gravasse em claro, a migração teria de cifrar logo em seguida,
   * e quem abrisse a tabela entre uma coisa e outra veria os documentos. Vale
   * também como demonstração: a base de exemplo é indistinguível de uma base
   * real no que diz respeito à proteção do dado.
   */
  for (const [usuarioId, cnh, categoria, validade] of motoristas) {
    await inserir('motoristas', ['usuario_id', 'cnh', 'categoria_cnh', 'validade_cnh'],
      [usuarioId, cifrar(cnh), categoria, validade]);
  }

  // ---------------- PERMISSOES E REGRAS ----------------
  const recursos = ['frota', 'manutencao', 'abastecimento', 'licenciamento',
                    'operacional', 'usuarios', 'relatorios', 'configuracoes'];
  for (const recurso of recursos) {
    await inserir('permissoes', ['perfil', 'recurso', 'habilitado'], ['COORDENACAO', recurso, 1]);
  }

  const regras = [
    ['antecedencia_minima_horas', '24', 'Antecedência mínima para abrir uma solicitação de veículo'],
    ['horario_inicio', '05:00', 'Horário mínimo permitido para saída'],
    ['horario_fim', '23:00', 'Horário máximo permitido para saída'],
    ['lotacao_maxima', '30', 'Número máximo de passageiros por solicitação'],
    ['validade_qrcode_horas', '48', 'Validade do link/QR Code de confirmação'],
    ['lembrete_horas', '24,2', 'Antecedência (em horas) dos lembretes automáticos'],
    ['timeout_sessao_horas', '8', 'Tempo de expiração da sessão autenticada'],
    ['consumo_desvio_percentual', '30',
      'Queda de km/l, em relação à média do veículo, que gera alerta de consumo anormal']
  ];
  for (const regra of regras) await inserir('regras', ['chave', 'valor', 'descricao'], regra);

  const auxiliares = [
    ['tipo_veiculo', 'Automóvel'], ['tipo_veiculo', 'Van'], ['tipo_veiculo', 'Ônibus'],
    ['tipo_veiculo', 'Caminhonete'], ['tipo_veiculo', 'Micro-ônibus'],
    ['combustivel', 'Gasolina'], ['combustivel', 'Etanol'], ['combustivel', 'Flex'],
    ['combustivel', 'Diesel'], ['combustivel', 'Elétrico'],
    ['tipo_taxa', 'Licenciamento'], ['tipo_taxa', 'IPVA'],
    ['tipo_taxa', 'Seguro obrigatório'], ['tipo_taxa', 'Emplacamento'],
    ['orgao_transito', 'DETRAN-RR'], ['orgao_transito', 'PRF'], ['orgao_transito', 'SMTRAN Boa Vista'],
    ['tipo_evento', 'Acidente'], ['tipo_evento', 'Sinistro'],
    ['tipo_evento', 'Alteração de característica'], ['tipo_evento', 'Vistoria'],
    ['tipo_uso', 'Administrativo'], ['tipo_uso', 'Acadêmico'],
    ['tipo_uso', 'Transporte de pessoal'], ['tipo_uso', 'Carga']
  ];
  for (const aux of auxiliares) await inserir('cadastros_auxiliares', ['grupo', 'valor'], aux);

  // ---------------- FROTA ----------------
  console.log('  Criando frota...');
  const g1 = await inserir('garagens', ['nome', 'endereco', 'tipo'],
    ['Garagem Central - Campus Paricarana', 'Av. Cap. Ene Garcez, 2413 - Boa Vista/RR', 'PROPRIA']);
  const g2 = await inserir('garagens', ['nome', 'endereco', 'tipo'],
    ['Garagem Campus Cauame', 'BR-174, Km 12 - Boa Vista/RR', 'PROPRIA']);
  const g3 = await inserir('garagens', ['nome', 'endereco', 'tipo'],
    ['Patio Terceirizado Centro', 'Rua Araujo Filho, 500 - Centro', 'ALUGADA']);

  /*
   * Situacao e o estado operacional; ativo diz se o veiculo ainda pertence a
   * frota. O Ranger abaixo entra como exemplo de veiculo fora da frota, que
   * preserva o historico sem aparecer nas listas de agendamento.
   */
  const colunasVeiculo = ['placa', 'marca', 'modelo', 'ano', 'cor', 'combustivel', 'categoria',
                          'tipo_uso', 'tipo_propriedade', 'capacidade', 'km_atual', 'situacao',
                          'garagem_id', 'ativo'];
  const dadosVeiculos = [
    ['NAB1A23', 'Fiat', 'Doblo Essence 1.8', 2021, 'Branco', 'Flex', 'Automóvel', 'Administrativo', 'PROPRIO', 7, 48250, 'DISPONIVEL', g1, 1],
    ['NAC2B34', 'Toyota', 'Hilux SW4 SRV', 2020, 'Prata', 'Diesel', 'Caminhonete', 'Acadêmico', 'PROPRIO', 7, 92400, 'DISPONIVEL', g1, 1],
    ['NAD3C45', 'Renault', 'Master Minibus 16L', 2022, 'Branco', 'Diesel', 'Van', 'Transporte de pessoal', 'PROPRIO', 16, 36780, 'DISPONIVEL', g2, 1],
    ['NAE4D56', 'Chevrolet', 'Onix Plus 1.0', 2023, 'Prata', 'Flex', 'Automóvel', 'Administrativo', 'PROPRIO', 5, 18320, 'DISPONIVEL', g1, 1],
    ['NAF5E67', 'Mercedes-Benz', 'Sprinter 416', 2019, 'Branco', 'Diesel', 'Micro-ônibus', 'Acadêmico', 'PROPRIO', 20, 145900, 'MANUTENCAO', g2, 1],
    ['NAG6F78', 'Volkswagen', 'Saveiro Robust', 2021, 'Branco', 'Flex', 'Caminhonete', 'Carga', 'PROPRIO', 2, 63150, 'DISPONIVEL', g3, 1],
    ['NAH7G89', 'Ford', 'Ranger XLS', 2018, 'Preto', 'Diesel', 'Caminhonete', 'Acadêmico', 'PROPRIO', 5, 178600, 'DISPONIVEL', g3, 0],
    ['NAI8H90', 'Fiat', 'Fiorino Endurance', 2022, 'Branco', 'Flex', 'Automóvel', 'Carga', 'ALUGADO', 2, 29840, 'DISPONIVEL', g1, 1]
  ];
  const V = [];
  for (const dados of dadosVeiculos) V.push(await inserir('veiculos', colunasVeiculo, dados));

  const acessorios = [
    [0, 'Rastreador', 'Rastreador GPS via satelite', dia(-400)],
    [0, 'Extintor', 'Extintor ABC 1kg', dia(-200)],
    [2, 'Kit primeiros socorros', 'Kit completo NR-18', dia(-150)],
    [2, 'Rastreador', 'Rastreador GPS', dia(-300)],
    [4, 'Ar-condicionado', 'Sistema de climatização dupla', dia(-900)]
  ];
  for (const [indice, tipo, descricao, data] of acessorios) {
    await inserir('acessorios', ['veiculo_id', 'tipo', 'descricao', 'data_instalacao'],
      [V[indice], tipo, descricao, data]);
  }

  // ---------------- MANUTENCAO ----------------
  const itens = [
    ['Troca de óleo e filtro', 10000, 180, 420],
    ['Revisão geral', 20000, 365, 1500],
    ['Troca de pneus', 50000, null, 3200],
    ['Alinhamento e balanceamento', 15000, null, 260],
    ['Troca de pastilhas de freio', 30000, null, 680]
  ];
  for (const item of itens) {
    await inserir('itens_manutencao',
      ['descricao', 'periodicidade_km', 'periodicidade_dias', 'custo_medio'], item);
  }

  /*
   * RF057 - as duas últimas colunas são a previsão de retorno e a conclusão.
   *
   * Os serviços antigos entram concluídos na própria data: uma revisão de
   * quatro meses atrás obviamente terminou, e deixá-la em aberto faria a
   * rotina do sistema tentar devolver à frota um veículo que nunca saiu dela.
   *
   * O do micro-ônibus é o único em aberto, com previsão futura, e é por isso
   * que ele aparece como MANUTENCAO na lista de veículos. Sem esse registro a
   * situação do veículo não teria causa visível em lugar nenhum, e a tela de
   * manutenção não teria o que encerrar.
   */
  const manutencoes = [
    [0, 'PREVENTIVA', dia(-120), 'Revisão de 40.000 km', 'Troca de óleo e filtro; Alinhamento', 680, 'Oficina Central Ltda', 40100, null, dia(-120)],
    [1, 'PREVENTIVA', dia(-90), 'Revisão de 90.000 km', 'Revisão geral', 1780, 'Toyota Boa Vista', 90050, null, dia(-89)],
    [1, 'CORRETIVA', dia(-30), 'Troca do sistema de embreagem', 'Embreagem completa', 2450, 'Oficina Central Ltda', 91800, null, dia(-28)],
    [2, 'PREVENTIVA', dia(-60), 'Troca de óleo', 'Troca de óleo e filtro', 520, 'Diesel Center', 35200, null, dia(-60)],
    [4, 'CORRETIVA', dia(-5), 'Reparo no sistema de arrefecimento', 'Radiador; mangueiras', 3100, 'Mercedes Service', 145500, dia(5), null],
    [3, 'PREVENTIVA', dia(-45), 'Primeira revisão', 'Revisão geral', 890, 'Chevrolet RR', 15000, null, dia(-45)],
    [5, 'CORRETIVA', dia(-15), 'Troca de suspensão dianteira', 'Amortecedores', 1420, 'Oficina Central Ltda', 62500, null, dia(-12)]
  ];
  for (const [indice, ...resto] of manutencoes) {
    await inserir('manutencoes',
      ['veiculo_id', 'tipo', 'data', 'descricao', 'itens', 'custo', 'responsavel', 'km',
        'previsao_retorno', 'concluida_em'],
      [V[indice], ...resto]);
  }

  // ---------------- ABASTECIMENTO ----------------
  const E = [];
  const postos = [
    ['Posto Paricarana', 'Av. Cap. Ene Garcez, 1800 - Boa Vista/RR', '11.222.333/0001-44'],
    ['Posto BR Cauame', 'BR-174, Km 10 - Boa Vista/RR', '22.333.444/0001-55'],
    ['Auto Posto Centro', 'Rua Cecilia Brasil, 200 - Centro', '33.444.555/0001-66']
  ];
  for (const posto of postos) E.push(await inserir('estabelecimentos', ['nome', 'endereco', 'cnpj'], posto));

  const kmBase = [46000, 89000, 34000, 16000, 143000, 60000, 175000, 27000];
  const motoristasIds = [U.mot1, U.mot2, U.mot3];
  for (let semana = 12; semana >= 1; semana--) {
    const indices = [0, 1, 2, 3, 5, 7];
    const litrosPorVeiculo = [42, 68, 75, 35, 55, 38];
    for (const [posicao, indice] of indices.entries()) {
      const litros = litrosPorVeiculo[posicao];
      const preco = Number((5.49 + Math.random() * 0.9).toFixed(2));
      kmBase[indice] += Math.round(litros * (8 + Math.random() * 3));
      await inserir('abastecimentos',
        ['veiculo_id', 'estabelecimento_id', 'motorista_id', 'data', 'litros', 'preco_litro', 'total', 'km'],
        [V[indice], E[posicao % 3], motoristasIds[posicao % 3], dia(-semana * 7),
         litros, preco, Number((litros * preco).toFixed(2)), kmBase[indice]]);
    }
  }

  // ---------------- TAXAS E MULTAS ----------------
  const taxas = [
    [0, 'Licenciamento', 'Licenciamento anual 2026', 185.60, dia(20), null, null],
    [1, 'IPVA', 'IPVA 2026 - parcela única', 2840.00, dia(-10), null, null],
    [2, 'Seguro obrigatório', 'DPVAT 2026', 95.30, dia(55), null, null],
    [3, 'Licenciamento', 'Licenciamento anual 2026', 185.60, dia(-40), dia(-45), 185.60],
    [4, 'IPVA', 'IPVA 2026', 3120.00, dia(8), null, null],
    [5, 'Licenciamento', 'Licenciamento anual 2026', 185.60, dia(120), null, null]
  ];
  for (const [indice, ...resto] of taxas) {
    await inserir('taxas', ['veiculo_id', 'tipo', 'descricao', 'valor', 'vencimento', 'pago_em', 'valor_pago'],
      [V[indice], ...resto]);
  }

  const colunasMulta = ['veiculo_id', 'condutor_id', 'data', 'valor', 'orgao', 'descricao', 'vencimento', 'status'];
  /* Só a segunda multa recebe providência; a primeira fica pendente de propósito. */
  await inserir('multas', colunasMulta,
    [V[1], U.mot1, dia(-60), 130.16, 'DETRAN-RR', 'Excesso de velocidade até 20%', dia(10), 'PENDENTE']);
  const m2 = await inserir('multas', colunasMulta,
    [V[0], U.mot2, dia(-95), 195.23, 'SMTRAN Boa Vista', 'Estacionar em local proibido', dia(-30), 'PAGA']);
  const m3 = await inserir('multas', colunasMulta,
    [V[2], U.mot3, dia(-25), 293.47, 'PRF', 'Transitar sem cinto de segurança', dia(35), 'EM_RECURSO']);

  await inserir('providencias', ['multa_id', 'descricao', 'data', 'responsavel', 'resultado'],
    [m2, 'Pagamento com desconto de 20%', dia(-80), 'Coordenação de Transporte', 'Pago']);
  await inserir('providencias', ['multa_id', 'descricao', 'data', 'responsavel', 'resultado'],
    [m3, 'Recurso administrativo protocolado', dia(-15), 'Coordenação de Transporte', 'Aguardando julgamento']);

  // ---------------- SOLICITACOES ----------------
  console.log('  Criando solicitações e viagens...');
  const ano = new Date().getFullYear();
  let sequencia = 0;
  /* Protocolo no formato 0001/2026, como nos ofícios do serviço público. */
  const proximoNumero = () => `${String(++sequencia).padStart(4, '0')}/${ano}`;

  const PAX = [
    ['Ana Paula Ribeiro', '40123876508', '(95) 99100-0010', 'ana.ribeiro@jabcar.ufrr.br'],
    ['Bruno Tavares Melo', '51234987619', '(95) 99100-0031', 'bruno.melo@ufrr.br'],
    ['Camila Duarte Rocha', '62345098783', '(95) 99100-0032', 'camila.rocha@ufrr.br'],
    ['Diego Nunes Aguiar', '73456109857', '(95) 99100-0033', 'diego.aguiar@ufrr.br',
      'Cadeirante — necessita de veículo com acesso adaptado'],
    ['Elaine Farias Pinto', '84567210930', '(95) 99100-0034', 'elaine.pinto@ufrr.br'],
    ['Carlos Eduardo Souza', '95678321021', '(95) 99100-0011', 'carlos.souza@jabcar.ufrr.br'],
    ['Gabriela Matos Lira', '16789432159', '(95) 99100-0036', 'gabriela.lira@ufrr.br']
  ];

  async function criarSolicitacao(cfg) {
    const numero = proximoNumero();
    const id = await inserir('solicitacoes',
      ['numero', 'solicitante_id', 'data_saida', 'data_retorno', 'origem', 'destino', 'finalidade',
       'justificativa', 'qtd_passageiros', 'status', 'decidido_por', 'decidido_em', 'justificativa_decisao', 'criado_em'],
      [numero, cfg.solicitante, cfg.saida, cfg.retorno, cfg.origem || 'Campus Paricarana - UFRR',
       cfg.destino, cfg.finalidade, cfg.justificativa || null, cfg.pax.length, cfg.status,
       cfg.decidido || null, cfg.decidido ? dh(-1, '10:00') : null, cfg.justDecisao || null,
       cfg.criado || dh(-3, '09:00')]);

    await inserir('solicitacao_historico', ['solicitacao_id', 'usuario_id', 'acao', 'detalhes'],
      [id, cfg.solicitante, 'CRIADA', `Solicitação ${numero} registrada`]);
    if (cfg.decidido) {
      await inserir('solicitacao_historico', ['solicitacao_id', 'usuario_id', 'acao', 'detalhes'],
        [id, cfg.decidido, cfg.status, cfg.justDecisao || '']);
    }

    /*
     * RF055 - a quinta posição do passageiro é a necessidade especial.
     *
     * Fica opcional porque a maioria dos passageiros não tem nenhuma, mas a
     * base de demonstração precisa de ao menos um caso: é o que mostra a
     * preferência chegando à lista de embarque e ao relatório de movimentação.
     */
    for (const [posicao, p] of cfg.pax.entries()) {
      const confirmado = cfg.confirmados && posicao < cfg.confirmados;
      await inserir('passageiros',
        ['solicitacao_id', 'nome', 'cpf', 'cpf_hash', 'telefone', 'email', 'necessidades',
          'confirmado', 'confirmado_em'],
        [id, p[0], cifrar(p[1]), hashBusca(p[1]), p[2], p[3], p[4] ?? null,
          confirmado ? 1 : 0, confirmado ? dh(-1, '09:12') : null]);
    }
    return { id, numero };
  }

  const s1 = await criarSolicitacao({
    solicitante: U.sol1, saida: dh(3, '07:00'), retorno: dh(3, '18:00'),
    destino: 'Campus Cauame - Aula de campo', finalidade: 'Atividade acadêmica',
    justificativa: 'Aula prática da disciplina de Solos',
    pax: PAX.slice(0, 4), status: 'PENDENTE', criado: dh(-1, '08:00')
  });
  const s2 = await criarSolicitacao({
    solicitante: U.sol2, saida: dh(5, '06:00'), retorno: dh(6, '20:00'),
    destino: 'Rorainopolis - Visita técnica', finalidade: 'Visita técnica',
    justificativa: 'Acompanhamento de projeto de extensão',
    pax: PAX.slice(1, 6), status: 'PENDENTE', criado: dh(-2, '14:00')
  });
  const s3 = await criarSolicitacao({
    solicitante: U.sol1, saida: dh(20, '08:00'), retorno: dh(20, '17:00'),
    destino: 'Aeroporto Internacional de Boa Vista', finalidade: 'Transporte de pessoal',
    justificativa: 'Recepção de banca avaliadora externa',
    pax: PAX.slice(0, 3), status: 'AGENDADA', decidido: U.coord,
    justDecisao: 'Aprovado conforme disponibilidade da frota', confirmados: 2, criado: dh(-4, '11:00')
  });
  const s4 = await criarSolicitacao({
    solicitante: U.sol2, saida: dh(7, '09:00'), retorno: dh(7, '16:00'),
    destino: 'Secretaria de Educação do Estado', finalidade: 'Reunião institucional',
    pax: PAX.slice(4, 7), status: 'APROVADA', decidido: U.coord2,
    justDecisao: 'Aprovado. Aguardando designação de veículo.', criado: dh(-2, '16:00')
  });
  const s5 = await criarSolicitacao({
    solicitante: U.sol1, saida: dh(4, '22:00'), retorno: dh(5, '02:00'),
    destino: 'Evento noturno fora do horário permitido', finalidade: 'Evento',
    pax: PAX.slice(0, 2), status: 'RECUSADA', decidido: U.coord,
    justDecisao: 'Horário incompatível com a escala de motoristas disponíveis.', criado: dh(-5, '10:00')
  });
  const s6 = await criarSolicitacao({
    solicitante: U.sol2, saida: dh(-6, '07:30'), retorno: dh(-6, '19:00'),
    destino: 'Mucajai - Coleta de dados', finalidade: 'Pesquisa',
    pax: PAX.slice(2, 6), status: 'CONCLUIDA', decidido: U.coord,
    justDecisao: 'Aprovado', confirmados: 4, criado: dh(-12, '09:00')
  });
  const s7 = await criarSolicitacao({
    solicitante: U.sol1, saida: dh(-14, '06:00'), retorno: dh(-13, '21:00'),
    destino: 'Pacaraima - Fronteira', finalidade: 'Visita técnica',
    pax: PAX.slice(0, 5), status: 'CONCLUIDA', decidido: U.coord2,
    justDecisao: 'Aprovado', confirmados: 5, criado: dh(-20, '08:00')
  });

  const s8 = await criarSolicitacao({
    solicitante: U.sol2, saida: dh(27, '07:00'), retorno: dh(27, '18:00'),
    destino: 'Secretaria de Educação do Estado', finalidade: 'Reunião institucional',
    justificativa: 'Prestação de contas do convênio',
    pax: PAX.slice(4, 7), status: 'AGENDADA', decidido: U.coord,
    justDecisao: 'Aprovado conforme disponibilidade da frota', confirmados: 1, criado: dh(-1, '10:00')
  });

  // ---------------- VIAGENS ----------------
  const colunasViagem = ['solicitacao_id', 'veiculo_id', 'motorista_id', 'data_saida', 'data_retorno',
                         'destino', 'itinerario', 'ponto_embarque', 'status', 'token',
                         'km_inicial', 'km_final', 'chegada_em', 'inicio_em', 'fim_em'];

  /*
   * As viagens agendadas ficam bem à frente na agenda de propósito: a rotina do
   * ator Sistema (RF057) expira o que já passou, e uma reserva marcada para
   * daqui a poucos dias vira EXPIRADA em pouco tempo, deixando a demonstração
   * sem nenhuma viagem editável.
   */
  const tokenPax = gerarToken(20);
  await inserir('viagens', colunasViagem,
    [s3.id, V[0], U.mot1, dh(20, '08:00'), dh(20, '17:00'), 'Aeroporto Internacional de Boa Vista',
     'Campus Paricarana -> Aeroporto -> Hotel Aipana -> Campus', 'Portaria principal do Campus Paricarana',
     'AGENDADA', tokenPax, null, null, null, null, null]);

  await inserir('viagens', colunasViagem,
    [s8.id, V[2], U.mot3, dh(27, '07:00'), dh(27, '18:00'), 'Secretaria de Educação do Estado',
     'Campus Paricarana -> Centro -> Campus', 'Portaria principal do Campus Paricarana',
     'AGENDADA', gerarToken(20), null, null, null, null, null]);

  await inserir('viagens', colunasViagem,
    [s6.id, V[2], U.mot2, dh(-6, '07:30'), dh(-6, '19:00'), 'Mucajai - Coleta de dados',
     'Campus Paricarana -> BR-174 -> Mucajai -> retorno', 'Estacionamento do Bloco de Agronomia',
     'CONCLUIDA', gerarToken(20), 35100, 35480, dh(-6, '07:15'), dh(-6, '07:35'), dh(-6, '18:52')]);

  const v7 = await inserir('viagens', colunasViagem,
    [s7.id, V[1], U.mot3, dh(-14, '06:00'), dh(-13, '21:00'), 'Pacaraima - Fronteira',
     'Campus Paricarana -> BR-174 -> Pacaraima', 'Portaria principal', 'CONCLUIDA', gerarToken(20),
     90200, 90680, dh(-14, '05:45'), dh(-14, '06:05'), dh(-13, '20:40')]);

  // Deslocamento não previsto (RF033)
  await inserir('viagens',
    ['veiculo_id', 'motorista_id', 'data_saida', 'data_retorno', 'destino', 'status', 'token',
     'nao_previsto', 'justificativa', 'km_inicial', 'km_final', 'chegada_em', 'inicio_em', 'fim_em'],
    [V[3], U.mot1, dh(-2, '14:00'), dh(-2, '16:30'), 'Hospital Geral de Roraima - emergência',
     'CONCLUIDA', gerarToken(20), 1, 'Transporte emergencial de servidor com mal subito',
     18100, 18160, dh(-2, '13:55'), dh(-2, '14:05'), dh(-2, '16:20')]);

  await inserir('ocorrencias', ['viagem_id', 'usuario_id', 'descricao', 'severidade'],
    [v7, U.mot3, 'Pneu dianteiro direito furou no km 180 da BR-174. Troca realizada com estepe.', 'MEDIA']);

  // ---------------- PASSAGEIROS FREQUENTES ----------------
  const frequentes = [
    [U.sol1, 'Bruno Tavares Melo', '51234987619', '(95) 99100-0031', 'bruno.melo@ufrr.br', null],
    [U.sol1, 'Camila Duarte Rocha', '62345098783', '(95) 99100-0032', 'camila.rocha@ufrr.br',
      'Cadeirante - necessita veículo adaptado'],
    [U.sol2, 'Elaine Farias Pinto', '84567210930', '(95) 99100-0034', 'elaine.pinto@ufrr.br', null]
  ];
  for (const [solicitante, nome, cpf, telefone, email, necessidades] of frequentes) {
    await inserir('passageiros_frequentes',
      ['solicitante_id', 'nome', 'cpf', 'telefone', 'email', 'necessidades'],
      [solicitante, nome, cifrar(cpf), telefone, email, necessidades]);
  }

  // ---------------- NOTIFICACOES E AUDITORIA ----------------
  const notificacoes = [
    [U.coord, 'Nova solicitação de veículo', `${s1.numero} - Campus Cauame`],
    [U.coord, 'Nova solicitação de veículo', `${s2.numero} - Rorainopolis`],
    [U.admin, 'Nova solicitação de veículo', `${s1.numero} - Campus Cauame`],
    [U.sol1, 'Solicitação agendada', `${s3.numero} foi agendada. Veículo NAB1A23.`],
    [U.mot1, 'Nova viagem atribuída', 'Destino: Aeroporto Internacional de Boa Vista']
  ];
  for (const n of notificacoes) await inserir('notificacoes', ['usuario_id', 'titulo', 'mensagem'], n);

  const colunasAuditoria = ['usuario_id', 'usuario_nome', 'perfil', 'acao', 'entidade', 'entidade_id', 'detalhes'];
  const registros = [
    [U.admin, 'Gabriel Peixoto Menezes da Costa', 'ADMIN', 'SEED', 'Sistema', null, 'Carga inicial de dados de demonstração'],
    [U.coord, 'Marta Nogueira Lima', 'COORDENACAO', 'APROVAR', 'Solicitação', s3.id, 'Aprovado conforme disponibilidade'],
    [U.coord2, 'Ricardo Alves Batista', 'COORDENACAO', 'APROVAR', 'Solicitação', s4.id, 'Aprovado'],
    [U.coord, 'Marta Nogueira Lima', 'COORDENACAO', 'RECUSAR', 'Solicitação', s5.id, 'Horário incompatível']
  ];
  for (const r of registros) await inserir('auditoria', colunasAuditoria, r);

  return tokenPax;
}

async function executar_seed() {
  try {
    await consultarUm('SELECT 1 AS ok');
  } catch (erro) {
    console.error('\n  Não foi possível conectar ao MySQL.');
    console.error(`  Detalhe: ${erro.message}\n`);
    console.error('  Rode primeiro: npm run migrar --prefix server\n');
    process.exit(1);
  }

  await limpar();
  const tokenPax = await popular();

  /*
   * Sincroniza o contador de protocolo com o que a carga acabou de gravar.
   *
   * O seed numera as solicitações de demonstração com um contador próprio,
   * em memória, porque insere direto na tabela sem passar pelo Model. Se o
   * contador do banco ficasse zerado depois disso, a primeira solicitação
   * criada pela aplicação receberia 0001/2026 — número que a carga de
   * demonstração já usou — e seria recusada pela restrição de unicidade.
   *
   * O usuário veria "erro ao enviar solicitação" logo no primeiro uso depois
   * de recarregar o banco, sem relação aparente com o que fez.
   */
  await executar(
    `INSERT INTO contadores_protocolo (ano, ultimo)
     SELECT CAST(SUBSTRING_INDEX(numero, '/', -1) AS UNSIGNED),
            MAX(CAST(SUBSTRING_INDEX(numero, '/', 1) AS UNSIGNED))
       FROM solicitacoes
      WHERE numero LIKE '%/%'
      GROUP BY CAST(SUBSTRING_INDEX(numero, '/', -1) AS UNSIGNED)
     ON DUPLICATE KEY UPDATE ultimo = VALUES(ultimo)`);

  console.log(`
================================================================
  Banco de dados JabCar populado com sucesso!
================================================================

  Acessos de demonstração (senha para todos: jabcar123)

  DESENVOLVEDOR ....... dev@jabcar.ufrr.br      (acesso irrestrito)
  ADMINISTRADOR ....... admin@jabcar.ufrr.br
  COORDENACAO ......... coordenacao@jabcar.ufrr.br
  COORDENACAO 2 ....... ricardo.coord@jabcar.ufrr.br
  SOLICITANTE ......... ana.ribeiro@jabcar.ufrr.br
  SOLICITANTE 2 ....... carlos.souza@jabcar.ufrr.br
  MOTORISTA ........... jose.motorista@jabcar.ufrr.br
  MOTORISTA 2 ......... antonio.motorista@jabcar.ufrr.br
  MOTORISTA 3 ......... fernanda.motorista@jabcar.ufrr.br

  Senha padrão institucional para novos usuários e redefinições: Ufrr@2026
  (o sistema obriga a troca no primeiro acesso)

  PASSAGEIRO (sem login) - link/QR Code de confirmação:
  http://localhost:5173/confirmar/${tokenPax}
  CPF de teste: 401.238.765-08 (Ana Paula Ribeiro)

================================================================
`);
  await pool.end();
}

executar_seed().catch(async (erro) => {
  console.error('\n  Falha ao popular o banco:', erro.message, '\n');
  await pool.end().catch(() => {});
  process.exit(1);
});
