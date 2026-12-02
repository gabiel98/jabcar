/**
 * Traducao dos codigos gravados no banco para o texto exibido ao usuario.
 *
 * Os codigos permanecem sem acento nas tabelas (CONCLUIDA, MANUTENCAO), porque
 * sao identificadores. Somente a apresentacao recebe a grafia correta.
 */

export const STATUS = {
  PENDENTE: 'Pendente',
  APROVADA: 'Aprovada',
  RECUSADA: 'Recusada',
  AGENDADA: 'Agendada',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
  EM_ANDAMENTO: 'Em andamento',
  EXPIRADA: 'Expirada',
  DISPONIVEL: 'Disponível',
  EM_USO: 'Em uso',
  MANUTENCAO: 'Manutenção',
  INATIVO: 'Inativo',
  RESERVADO: 'Reservado',
  PAGA: 'Paga',
  EM_RECURSO: 'Em recurso',
  VENCIDA: 'Vencida',
  PREVENTIVA: 'Preventiva',
  CORRETIVA: 'Corretiva',
  PREDITIVA: 'Preditiva',
  BAIXA: 'Baixa',
  MEDIA: 'Média',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
  ALTO: 'Alto',
  MEDIO: 'Médio',
  BAIXO: 'Baixo',
  PROPRIO: 'Próprio',
  PROPRIA: 'Própria',
  ALUGADO: 'Alugado',
  ALUGADA: 'Alugada',
  CEDIDO: 'Cedido',
  CEDIDA: 'Cedida',
  IN_APP: 'No sistema',
  EMAIL: 'E-mail',
  WHATSAPP: 'WhatsApp'
};

export const PERFIS = {
  DESENVOLVEDOR: 'Desenvolvimento e testes',
  ADMIN: 'Administrador da Coordenação',
  COORDENACAO: 'Coordenação de Transporte',
  SOLICITANTE: 'Solicitante de veículo',
  MOTORISTA: 'Motorista',
  PASSAGEIRO: 'Passageiro',
  SISTEMA: 'Sistema'
};

/** Versao curta, para caber em colunas de tabela. */
export const PERFIS_CURTOS = {
  DESENVOLVEDOR: 'Desenvolvimento',
  ADMIN: 'Administrador',
  COORDENACAO: 'Coordenação',
  SOLICITANTE: 'Solicitante',
  MOTORISTA: 'Motorista',
  PASSAGEIRO: 'Passageiro',
  SISTEMA: 'Sistema'
};

export const ACOES = {
  LOGIN: 'Entrada no sistema',
  LOGOUT: 'Saída do sistema',
  LOGIN_FALHOU: 'Tentativa de entrada malsucedida',
  CRIAR: 'Cadastro',
  EDITAR: 'Alteração',
  EXCLUIR: 'Exclusão',
  APROVAR: 'Aprovação',
  RECUSAR: 'Recusa',
  CANCELAR: 'Cancelamento',
  REVERTER: 'Reversão de decisão',
  AGENDAR: 'Agendamento',
  ATUALIZAR_KM: 'Atualização de quilometragem',
  CONFIRMAR_CHEGADA: 'Confirmação de chegada',
  CONFIRMAR_INICIO: 'Início de viagem',
  CONFIRMAR_FIM: 'Encerramento de viagem',
  REGISTRAR_OCORRENCIA: 'Registro de ocorrência',
  NAO_RECOLHIMENTO: 'Não recolhimento de veículo',
  REEMITIR_TOKEN: 'Reemissão de QR Code',
  CONFIRMAR_PRESENCA: 'Confirmação de presença',
  CANCELAR_PRESENCA: 'Cancelamento de presença',
  ALTERAR_PERMISSAO: 'Alteração de permissão',
  ALTERAR_PERFIL: 'Alteração de perfil de acesso',
  ALTERAR_REGRA: 'Alteração de regra',
  ALTERAR_SENHA: 'Alteração de senha',
  REDEFINIR_SENHA: 'Redefinição de senha',
  RESETAR_SENHA: 'Redefinição pela administração',
  SOLICITAR_RECUPERACAO: 'Pedido de recuperação de senha',
  EDITAR_PERFIL: 'Alteração de perfil pessoal',
  CRIAR_CONVITE: 'Criação de convite',
  IMPORTAR: 'Importação de planilha',
  ROTINA_AUTOMATICA: 'Rotina automática',
  SEED: 'Carga inicial de dados'
};

export const ENTIDADES = {
  Usuario: 'Usuário',
  Veiculo: 'Veículo',
  Garagem: 'Garagem',
  Acessorio: 'Acessório',
  'Evento do veiculo': 'Evento do veículo',
  Solicitacao: 'Solicitação',
  Viagem: 'Viagem',
  Manutencao: 'Manutenção',
  'Item de manutencao': 'Item de manutenção',
  Abastecimento: 'Abastecimento',
  Estabelecimento: 'Estabelecimento',
  Taxa: 'Taxa',
  Multa: 'Multa',
  Providencia: 'Providência',
  Permissao: 'Permissão',
  Regra: 'Regra',
  Convite: 'Convite',
  'Cadastro auxiliar': 'Cadastro auxiliar',
  Sistema: 'Sistema'
};

/** Converte um codigo em texto legivel; devolve o proprio valor se nao houver traducao. */
export function traduzir(mapa, valor, padrao = '-') {
  if (valor === null || valor === undefined || valor === '') return padrao;
  return mapa[valor] ?? String(valor).replaceAll('_', ' ');
}

export const rotuloStatus = (v) => traduzir(STATUS, v);
export const rotuloPerfil = (v) => traduzir(PERFIS, v);
export const rotuloPerfilCurto = (v) => traduzir(PERFIS_CURTOS, v);
export const rotuloAcao = (v) => traduzir(ACOES, v);
export const rotuloEntidade = (v) => traduzir(ENTIDADES, v);
