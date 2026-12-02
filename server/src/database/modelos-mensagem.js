/**
 * RF060 - textos padrão das mensagens enviadas por canal externo.
 *
 * Ficam reunidos aqui, e não espalhados pelo código, por dois motivos: a
 * migração precisa deles para semear o banco na primeira execução, e o
 * comando de restauração precisa dos mesmos textos para desfazer uma edição
 * malsucedida. Duas cópias divergiriam.
 *
 * O que está no banco é o que vale. Estes textos só entram quando o modelo
 * ainda não existe, ou quando alguém pede explicitamente a restauração.
 *
 * Sobre a redação: estas mensagens chegam ao celular de alguém que talvez
 * esteja dirigindo ou em aula. Elas abrem com o que a pessoa precisa saber,
 * trazem os dados em linhas separadas — que se leem de relance, sem precisar
 * caçar a informação no meio de um parágrafo — e dizem no fim o que fazer.
 * Não repetem o que o sistema já mostra na tela nem pedem desculpas por
 * existir.
 */

export const MODELOS = [
  {
    chave: 'lembrete_viagem',
    descricao: 'Lembrete enviado antes da saída, nas antecedências configuradas',
    assunto: 'Lembrete: sua viagem sai em {{horas}}h',
    corpo:
      'Olá, {{nome}}.\n\n'
      + 'Sua viagem sai em {{horas}} hora(s).\n\n'
      + 'Destino: {{destino}}\n'
      + 'Saída: {{data_saida}}\n'
      + 'Embarque: {{ponto_embarque}}\n'
      + 'Veículo: {{placa}}\n'
      + 'Motorista: {{motorista}}\n\n'
      + 'Se algo mudar, avise a Coordenação de Transporte.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, destino, horas, data_saida, ponto_embarque, placa, motorista'
  },
  {
    chave: 'solicitacao_decidida',
    descricao: 'Aviso ao solicitante quando a Coordenação aprova ou recusa o pedido',
    assunto: 'Sua solicitação {{numero}} foi {{status}}',
    corpo:
      'Olá, {{nome}}.\n\n'
      + 'A solicitação {{numero}}, para {{destino}}, foi {{status}}.\n\n'
      + '{{justificativa}}\n\n'
      + 'O veículo e o motorista são designados antes da data de saída, e você '
      + 'recebe um novo aviso quando isso acontecer.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, numero, destino, status, justificativa'
  },
  {
    chave: 'viagem_agendada',
    descricao: 'Aviso ao motorista quando ele é escalado para uma viagem',
    assunto: 'Você foi escalado para uma viagem em {{data_saida}}',
    corpo:
      'Olá, {{nome}}.\n\n'
      + 'Você foi escalado para a viagem abaixo.\n\n'
      + 'Destino: {{destino}}\n'
      + 'Saída: {{data_saida}}\n'
      + 'Embarque: {{ponto_embarque}}\n'
      + 'Veículo: {{placa}}\n\n'
      + 'No dia, confirme a chegada ao ponto de embarque pelo sistema antes de sair.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, destino, data_saida, ponto_embarque, placa'
  },
  {
    chave: 'viagem_alterada',
    descricao: 'Aviso ao motorista quando a viagem dele muda de dados ou de responsável',
    assunto: 'Mudança na viagem de {{data_saida}}',
    corpo:
      'Olá, {{nome}}.\n\n'
      + '{{resumo}}\n\n'
      + 'Destino: {{destino}}\n'
      + 'Saída: {{data_saida}}\n'
      + 'Embarque: {{ponto_embarque}}\n'
      + 'Veículo: {{placa}}\n\n'
      + 'Confira os dados atualizados no sistema antes do dia da saída.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, resumo, destino, data_saida, ponto_embarque, placa'
  },
  {
    chave: 'viagem_cancelada',
    descricao: 'Aviso ao motorista e ao solicitante quando a viagem é cancelada',
    assunto: 'Viagem de {{data_saida}} cancelada',
    corpo:
      'Olá, {{nome}}.\n\n'
      + 'A viagem para {{destino}}, marcada para {{data_saida}}, foi cancelada.\n\n'
      + 'Motivo: {{justificativa}}\n\n'
      + 'Você não precisa comparecer ao ponto de embarque.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, destino, data_saida, justificativa'
  },
  {
    chave: 'alerta_gestao',
    descricao: 'Alerta operacional enviado à Coordenação e à Administração',
    assunto: 'JabCar — {{titulo}}',
    corpo:
      '{{mensagem}}\n\n'
      + 'Alerta automático do sistema. Os detalhes estão no painel.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'titulo, mensagem'
  },
  {
    /*
     * RF031 - cobrança da escala pendente.
     *
     * É modelo próprio, e não um uso do alerta_gestao, porque o destinatário
     * precisa de dados que aquele não carrega: data, veículo e destino. O
     * alerta genérico leva só um título e um texto já pronto, e obrigaria a
     * rotina a montar a frase — que é exatamente o que os modelos editáveis
     * existem para evitar.
     */
    chave: 'viagem_sem_motorista',
    descricao: 'Cobrança da escala: viagem próxima e ainda sem motorista definido',
    assunto: 'JabCar — viagem {{viagem}} ainda sem motorista',
    corpo:
      'Olá, {{nome}}.\n\n'
      + 'A viagem {{viagem}} está agendada e ainda não tem motorista definido.\n\n'
      + 'Saída: {{data_saida}}\n'
      + 'Destino: {{destino}}\n'
      + 'Veículo: {{placa}}\n'
      + 'Solicitação: {{solicitacao}}\n\n'
      + 'Enquanto a escala não for feita, a viagem não pode ser iniciada. '
      + 'Defina o motorista na agenda de viagens.\n\n'
      + 'JabCar — UFRR',
    variaveis: 'nome, viagem, data_saida, destino, placa, solicitacao'
  }
];
