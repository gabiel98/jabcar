-- =====================================================================
--  JabCar - esquema do banco de dados (MariaDB 10.4+ ou MySQL 8+)
--  Camada Model do padrao MVC: estrutura de persistencia do sistema.
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ============ USUARIOS E CONTROLE DE ACESSO ============

CREATE TABLE IF NOT EXISTS usuarios (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  nome             VARCHAR(150) NOT NULL,
  email            VARCHAR(150) NOT NULL UNIQUE,
  -- Endereco alternativo para receber os avisos do sistema.
  --
  -- Separado do e-mail acima, que e a credencial de acesso. Sao coisas
  -- diferentes: alguem pode entrar com o e-mail institucional e preferir
  -- receber aviso de viagem no endereco pessoal, que consulta no celular.
  -- Juntar os dois obrigaria a trocar o login para mudar onde o aviso chega.
  --
  -- Vazio significa "usar o e-mail de acesso", de modo que quem nao mexer
  -- nisso continua recebendo normalmente.
  email_notificacao VARCHAR(150) NULL,
  senha_hash       VARCHAR(255) NOT NULL,
  telefone         VARCHAR(30),
  perfil           ENUM('DESENVOLVEDOR','ADMIN','COORDENACAO','SOLICITANTE','MOTORISTA') NOT NULL,
  foto             MEDIUMTEXT,
  ativo            TINYINT(1) NOT NULL DEFAULT 1,
  tentativas_login INT NOT NULL DEFAULT 0,
  bloqueado_ate    DATETIME NULL,
  trocar_senha     TINYINT(1) NOT NULL DEFAULT 0,
  token_recuperacao VARCHAR(64) NULL,
  token_expira     DATETIME NULL,
  criado_em        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_usuarios_perfil (perfil),
  INDEX idx_usuarios_token (token_recuperacao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS permissoes (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  perfil     VARCHAR(30) NOT NULL,
  recurso    VARCHAR(50) NOT NULL,
  habilitado TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_permissao (perfil, recurso)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS motoristas (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id      INT NOT NULL UNIQUE,
  -- RF061: guardado cifrado (AES-256-GCM); o texto cifrado excede 20 caracteres
  cnh             VARCHAR(255) NOT NULL,
  categoria_cnh   VARCHAR(5) NOT NULL,
  validade_cnh    DATE NOT NULL,
  disponivel      TINYINT(1) NOT NULL DEFAULT 1,
  indisponivel_de  DATE NULL,
  indisponivel_ate DATE NULL,
  observacoes     TEXT,
  CONSTRAINT fk_motorista_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS convites (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  token      VARCHAR(64) NOT NULL UNIQUE,
  perfil     VARCHAR(30) NOT NULL,
  email      VARCHAR(150),
  expira_em  DATETIME,
  usado      TINYINT(1) NOT NULL DEFAULT 0,
  criado_por INT NULL,
  CONSTRAINT fk_convite_usuario FOREIGN KEY (criado_por)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ FROTA ============

CREATE TABLE IF NOT EXISTS garagens (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  nome     VARCHAR(150) NOT NULL,
  endereco VARCHAR(255),
  tipo     VARCHAR(30),
  ativo    TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS veiculos (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  placa            VARCHAR(10) NOT NULL UNIQUE,
  marca            VARCHAR(60) NOT NULL,
  modelo           VARCHAR(100) NOT NULL,
  ano              SMALLINT,
  cor              VARCHAR(40),
  combustivel      VARCHAR(30),
  categoria        VARCHAR(40),
  tipo_uso         VARCHAR(40),
  tipo_propriedade VARCHAR(20) DEFAULT 'PROPRIO',
  capacidade       SMALLINT NOT NULL DEFAULT 4,
  km_atual         INT NOT NULL DEFAULT 0,
  situacao         VARCHAR(20) NOT NULL DEFAULT 'DISPONIVEL',
  indisponivel_de  DATE NULL,
  indisponivel_ate DATE NULL,
  motivo_indisponibilidade VARCHAR(200) NULL,
  codigo_fipe      VARCHAR(20) NULL,
  garagem_id       INT NULL,
  foto             MEDIUMTEXT,
  ativo            TINYINT(1) NOT NULL DEFAULT 1,
  criado_em        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_veiculo_garagem FOREIGN KEY (garagem_id)
    REFERENCES garagens(id) ON DELETE SET NULL,
  INDEX idx_veiculos_situacao (situacao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS acessorios (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id      INT NOT NULL,
  tipo            VARCHAR(60) NOT NULL,
  descricao       VARCHAR(255),
  data_instalacao DATE NULL,
  CONSTRAINT fk_acessorio_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS eventos_veiculo (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id     INT NOT NULL,
  tipo           VARCHAR(60) NOT NULL,
  data           DATE NOT NULL,
  descricao      TEXT,
  anexo          MEDIUMTEXT,
  registrado_por INT NULL,
  criado_em      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_evento_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  CONSTRAINT fk_evento_usuario FOREIGN KEY (registrado_por)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS km_historico (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id  INT NOT NULL,
  km_anterior INT,
  km_novo     INT NOT NULL,
  usuario_id  INT NULL,
  criado_em   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_km_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  CONSTRAINT fk_km_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ MANUTENCAO ============

CREATE TABLE IF NOT EXISTS itens_manutencao (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  descricao          VARCHAR(150) NOT NULL,
  periodicidade_km   INT NULL,
  periodicidade_dias INT NULL,
  custo_medio        DECIMAL(10,2) DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS manutencoes (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id  INT NOT NULL,
  tipo        VARCHAR(20) NOT NULL DEFAULT 'PREVENTIVA',
  data        DATE NOT NULL,
  descricao   VARCHAR(255),
  itens       VARCHAR(255),
  custo       DECIMAL(10,2) NOT NULL DEFAULT 0,
  responsavel VARCHAR(150),
  km          INT NULL,
  -- RF057: data prevista de devolução do veículo; vazia significa manutenção
  -- sem prazo, que só a coordenação encerra.
  previsao_retorno DATE NULL,
  concluida_em     DATE NULL,
  criado_em   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_manutencao_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  INDEX idx_manutencoes_data (data)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ ABASTECIMENTO ============

CREATE TABLE IF NOT EXISTS estabelecimentos (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  nome     VARCHAR(150) NOT NULL,
  endereco VARCHAR(255),
  cnpj     VARCHAR(20),
  ativo    TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS abastecimentos (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id         INT NOT NULL,
  estabelecimento_id INT NULL,
  motorista_id       INT NULL,
  data               DATE NOT NULL,
  litros             DECIMAL(10,2) NOT NULL,
  preco_litro        DECIMAL(10,2) NOT NULL,
  total              DECIMAL(10,2) NOT NULL,
  km                 INT NOT NULL,
  nota_fiscal        MEDIUMTEXT,
  criado_em          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_abast_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  CONSTRAINT fk_abast_estab FOREIGN KEY (estabelecimento_id)
    REFERENCES estabelecimentos(id) ON DELETE SET NULL,
  CONSTRAINT fk_abast_motorista FOREIGN KEY (motorista_id)
    REFERENCES usuarios(id) ON DELETE SET NULL,
  INDEX idx_abast_data (data)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ LICENCIAMENTO E MULTAS ============

CREATE TABLE IF NOT EXISTS taxas (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id INT NOT NULL,
  tipo       VARCHAR(60) NOT NULL,
  descricao  VARCHAR(255),
  valor      DECIMAL(10,2) NOT NULL,
  vencimento DATE NOT NULL,
  pago_em    DATE NULL,
  valor_pago DECIMAL(10,2) NULL,
  comprovante MEDIUMTEXT,
  CONSTRAINT fk_taxa_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  INDEX idx_taxas_vencimento (vencimento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS multas (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id INT NOT NULL,
  condutor_id INT NULL,
  data       DATE NOT NULL,
  valor      DECIMAL(10,2) NOT NULL,
  orgao      VARCHAR(100),
  descricao  VARCHAR(255),
  vencimento DATE NULL,
  status     VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
  anexo      MEDIUMTEXT,
  comprovante MEDIUMTEXT,
  CONSTRAINT fk_multa_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE CASCADE,
  CONSTRAINT fk_multa_condutor FOREIGN KEY (condutor_id)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS providencias (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  multa_id    INT NOT NULL,
  descricao   VARCHAR(255) NOT NULL,
  data        DATE NOT NULL,
  responsavel VARCHAR(150),
  resultado   VARCHAR(255),
  CONSTRAINT fk_providencia_multa FOREIGN KEY (multa_id)
    REFERENCES multas(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ SOLICITACOES E VIAGENS ============

-- Sequencia do numero de protocolo, uma linha por ano.
--
-- Existe para que o numero seja incrementado pelo banco, numa instrucao so,
-- em vez de lido com SELECT MAX e somado na aplicacao. A versao anterior
-- deixava uma janela entre a leitura e a gravacao: dois pedidos simultaneos
-- liam o mesmo maximo e tentavam gravar o mesmo protocolo, e como a coluna
-- numero e UNIQUE um dos dois falhava. O teste de carga do RNF012 mediu 83
-- falhas em 100 envios por 20 usuarios ao mesmo tempo.
CREATE TABLE IF NOT EXISTS contadores_protocolo (
  ano    INT NOT NULL PRIMARY KEY,
  ultimo INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS solicitacoes (
  id                    INT AUTO_INCREMENT PRIMARY KEY,
  numero                VARCHAR(20) NOT NULL UNIQUE,
  solicitante_id        INT NOT NULL,
  data_saida            DATETIME NOT NULL,
  data_retorno          DATETIME NULL,
  origem                VARCHAR(255),
  destino               VARCHAR(255) NOT NULL,
  finalidade            VARCHAR(255),
  justificativa         TEXT,
  qtd_passageiros       SMALLINT NOT NULL DEFAULT 1,
  anexo                 MEDIUMTEXT,
  status                VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
  decidido_por          INT NULL,
  decidido_em           DATETIME NULL,
  justificativa_decisao TEXT,
  criado_em             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sol_solicitante FOREIGN KEY (solicitante_id)
    REFERENCES usuarios(id) ON DELETE RESTRICT,
  CONSTRAINT fk_sol_decisor FOREIGN KEY (decidido_por)
    REFERENCES usuarios(id) ON DELETE SET NULL,
  INDEX idx_sol_status (status),
  INDEX idx_sol_saida (data_saida),
  -- A listagem ordena por data de registro por padrao, e sem indice isso
  -- obriga o banco a ordenar a tabela inteira a cada pagina consultada.
  INDEX idx_sol_criado (criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS solicitacao_historico (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  solicitacao_id INT NOT NULL,
  usuario_id     INT NULL,
  acao           VARCHAR(60) NOT NULL,
  detalhes       TEXT,
  criado_em      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_hist_solicitacao FOREIGN KEY (solicitacao_id)
    REFERENCES solicitacoes(id) ON DELETE CASCADE,
  CONSTRAINT fk_hist_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS passageiros (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  solicitacao_id INT NOT NULL,
  nome           VARCHAR(150) NOT NULL,
  -- RF061: guardado cifrado; a busca usa cpf_hash
  cpf            VARCHAR(255),
  cpf_hash       CHAR(64) NULL,
  telefone       VARCHAR(30),
  email          VARCHAR(150),
  necessidades   VARCHAR(255),
  confirmado     TINYINT(1) NOT NULL DEFAULT 0,
  confirmado_em  DATETIME NULL,
  ip_confirmacao VARCHAR(60),
  CONSTRAINT fk_pax_solicitacao FOREIGN KEY (solicitacao_id)
    REFERENCES solicitacoes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS passageiros_frequentes (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  solicitante_id INT NOT NULL,
  nome           VARCHAR(150) NOT NULL,
  -- RF061: guardado cifrado; a busca usa cpf_hash
  cpf            VARCHAR(255),
  telefone       VARCHAR(30),
  email          VARCHAR(150),
  necessidades   VARCHAR(255),
  CONSTRAINT fk_pf_solicitante FOREIGN KEY (solicitante_id)
    REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS viagens (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  solicitacao_id  INT NULL,
  veiculo_id      INT NOT NULL,
  -- RF031: a viagem pode ser agendada sem motorista, para a Coordenação ou a
  -- Administração escalarem depois. Antes a coluna era obrigatória, o que
  -- forçava escolher alguém na hora do agendamento mesmo sem ninguém livre no
  -- período — e o contorno era escalar um motorista qualquer e trocar depois,
  -- que avisa a pessoa errada e suja o histórico. Nula significa "a definir",
  -- e é um estado declarado, não uma lacuna de preenchimento.
  motorista_id    INT NULL,
  data_saida      DATETIME NOT NULL,
  data_retorno    DATETIME NULL,
  destino         VARCHAR(255) NOT NULL,
  itinerario      TEXT,
  ponto_embarque  VARCHAR(255),
  status          VARCHAR(20) NOT NULL DEFAULT 'AGENDADA',
  token           VARCHAR(40) NOT NULL UNIQUE,
  km_inicial      INT NULL,
  km_final        INT NULL,
  foto_km_inicial MEDIUMTEXT,
  foto_km_final   MEDIUMTEXT,
  chegada_em      DATETIME NULL,
  inicio_em       DATETIME NULL,
  fim_em          DATETIME NULL,
  -- RF049: coordenadas de onde cada etapa foi confirmada, no formato
  -- "latitude,longitude,precisão em metros", ou o motivo da ausência.
  chegada_local   VARCHAR(120) NULL,
  inicio_local    VARCHAR(120) NULL,
  fim_local       VARCHAR(120) NULL,
  nao_previsto    TINYINT(1) NOT NULL DEFAULT 0,
  nao_recolhido   TINYINT(1) NOT NULL DEFAULT 0,
  justificativa   TEXT,
  aprovacao       VARCHAR(20) NULL,
  aprovado_por    INT NULL,
  aprovado_em     DATETIME NULL,
  parecer         VARCHAR(500) NULL,
  criado_em       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_viagem_solicitacao FOREIGN KEY (solicitacao_id)
    REFERENCES solicitacoes(id) ON DELETE SET NULL,
  CONSTRAINT fk_viagem_veiculo FOREIGN KEY (veiculo_id)
    REFERENCES veiculos(id) ON DELETE RESTRICT,
  CONSTRAINT fk_viagem_motorista FOREIGN KEY (motorista_id)
    REFERENCES usuarios(id) ON DELETE RESTRICT,
  INDEX idx_viagens_status (status),
  INDEX idx_viagens_saida (data_saida)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS ocorrencias (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  viagem_id  INT NOT NULL,
  usuario_id INT NULL,
  descricao  TEXT NOT NULL,
  severidade VARCHAR(20) NOT NULL DEFAULT 'BAIXA',
  anexo      MEDIUMTEXT,
  criado_em  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ocorrencia_viagem FOREIGN KEY (viagem_id)
    REFERENCES viagens(id) ON DELETE CASCADE,
  CONSTRAINT fk_ocorrencia_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- RF032 - trechos percorridos durante a viagem.
CREATE TABLE IF NOT EXISTS trechos_viagem (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  viagem_id     INT NOT NULL,
  ordem         INT NOT NULL,
  destino       VARCHAR(255) NOT NULL,
  km            INT NULL,
  observacao    VARCHAR(255),
  automatico    TINYINT(1) NOT NULL DEFAULT 0,
  registrado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_trecho_viagem FOREIGN KEY (viagem_id)
    REFERENCES viagens(id) ON DELETE CASCADE,
  INDEX idx_trechos_viagem (viagem_id, ordem)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ SISTEMA ============

CREATE TABLE IF NOT EXISTS notificacoes (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT NULL,
  titulo     VARCHAR(150) NOT NULL,
  mensagem   TEXT,
  canal      VARCHAR(20) NOT NULL DEFAULT 'IN_APP',
  -- RF060: a tabela também é o registro de envio exigido pelo requisito
  status     VARCHAR(20) NOT NULL DEFAULT 'ENTREGUE',
  destino    VARCHAR(150) NULL,
  tentativas INT NOT NULL DEFAULT 0,
  erro       VARCHAR(255) NULL,
  enviado_em DATETIME NULL,
  lida       TINYINT(1) NOT NULL DEFAULT 0,
  criado_em  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notif_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE CASCADE,
  INDEX idx_notif_usuario (usuario_id, lida),
  INDEX idx_notif_fila (status, canal)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- RF060: textos das mensagens, editáveis sem mexer no código.
-- O corpo aceita marcadores {{nome}} trocados no momento do envio.
CREATE TABLE IF NOT EXISTS templates_notificacao (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  chave       VARCHAR(60) NOT NULL UNIQUE,
  descricao   VARCHAR(200),
  assunto     VARCHAR(200) NOT NULL,
  corpo       TEXT NOT NULL,
  -- Texto proprio para o Telegram. Vazio significa "usar o mesmo do e-mail".
  --
  -- Os dois canais pedem textos diferentes. O e-mail tem assunto, chega numa
  -- caixa com outras mensagens e e lido com calma, entao comporta saudacao e
  -- despedida. O Telegram chega como notificacao no celular, sem assunto, e e
  -- lido de relance: ali o que importa e o dado, nas primeiras linhas.
  corpo_telegram TEXT NULL,
  -- lista de marcadores aceitos, para a tela orientar quem edita
  variaveis   VARCHAR(255),
  ativo       TINYINT(1) NOT NULL DEFAULT 1,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS auditoria (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  usuario_id   INT NULL,
  usuario_nome VARCHAR(150),
  perfil       VARCHAR(30),
  acao         VARCHAR(60) NOT NULL,
  entidade     VARCHAR(60),
  entidade_id  INT NULL,
  detalhes     TEXT,
  criado_em    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_auditoria_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE SET NULL,
  INDEX idx_auditoria_data (criado_em),
  INDEX idx_auditoria_acao (acao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS regras (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  chave         VARCHAR(60) NOT NULL UNIQUE,
  valor         VARCHAR(255) NOT NULL,
  descricao     VARCHAR(255),
  versao        INT NOT NULL DEFAULT 1,
  ativa         TINYINT(1) NOT NULL DEFAULT 1,
  vigencia      DATE NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- RF036 - historico de versoes da regra, com autor e motivo da mudanca.
CREATE TABLE IF NOT EXISTS regras_historico (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  regra_id       INT NULL,
  chave          VARCHAR(60) NOT NULL,
  versao         INT NOT NULL,
  acao           VARCHAR(20) NOT NULL,
  valor_anterior VARCHAR(255),
  valor_novo     VARCHAR(255),
  vigencia       DATE NULL,
  motivo         VARCHAR(255),
  usuario_id     INT NULL,
  usuario_nome   VARCHAR(150),
  criado_em      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_regras_historico (chave, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cadastros_auxiliares (
  id    INT AUTO_INCREMENT PRIMARY KEY,
  grupo VARCHAR(60) NOT NULL,
  valor VARCHAR(120) NOT NULL,
  UNIQUE KEY uq_aux (grupo, valor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
