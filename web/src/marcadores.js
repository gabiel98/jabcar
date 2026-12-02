/**
 * O que cada marcador devolve no envio.
 *
 * A tela de edição mostra esta tabela porque "nome, destino, data_saida" não
 * diz o suficiente: quem edita precisa saber se data_saida vem formatada ou
 * crua, se placa vem com ou sem hífen, e o que aparece quando o campo está
 * vazio. Sem isso, a única forma de descobrir é salvar e esperar o próximo
 * aviso real — que pode levar dias e chega a outra pessoa.
 */
export const MARCADORES = {
  nome: {
    descreve: 'Nome de quem recebe o aviso',
    exemplo: 'Ana Paula Ribeiro',
    nota: 'Preenchido pelo sistema a partir do cadastro; nunca vem vazio.'
  },
  numero: {
    descreve: 'Protocolo da solicitação',
    exemplo: '0017/2026',
    nota: 'Formato de protocolo administrativo: sequência do ano, barra, ano.'
  },
  destino: {
    descreve: 'Para onde a viagem vai',
    exemplo: 'Campus Cauamé - Boa Vista - Roraima',
    nota: 'Como foi registrado na solicitação. Pode ser endereço completo ou ponto de referência.'
  },
  data_saida: {
    descreve: 'Data e hora da saída',
    exemplo: '19/11/2026 08:00',
    nota: 'Já formatado para leitura. Não precisa de tratamento no texto.'
  },
  ponto_embarque: {
    descreve: 'Onde os passageiros embarcam',
    exemplo: 'Portaria do Bloco I',
    nota: 'Quando não foi definido, sai como "a combinar".'
  },
  placa: {
    descreve: 'Placa do veículo escalado',
    exemplo: 'ABC1D23',
    nota: 'Vazio enquanto a viagem não tem veículo designado.'
  },
  motorista: {
    descreve: 'Nome do motorista escalado',
    exemplo: 'José Bezerra da Silva',
    nota: 'Vazio enquanto a viagem está com motorista a definir (RF031). Vale escrever '
      + 'o texto de modo que a frase continue fazendo sentido sem ele.'
  },
  horas: {
    descreve: 'Quantas horas faltam para a saída',
    exemplo: '24',
    nota: 'Só no lembrete. Vale 24 ou 2, conforme o aviso que disparou.'
  },
  status: {
    descreve: 'Decisão tomada sobre a solicitação',
    exemplo: 'aprovada',
    nota: 'Vem em minúsculas, para encaixar no meio da frase.'
  },
  justificativa: {
    descreve: 'Motivo informado na decisão ou no cancelamento',
    exemplo: 'Veículo em manutenção não programada',
    nota: 'Obrigatório na recusa e no cancelamento; na aprovação pode vir vazio.'
  },
  resumo: {
    descreve: 'O que mudou na viagem',
    exemplo: 'Os dados desta viagem foram alterados.',
    nota: 'Escrito pelo sistema conforme o tipo de alteração.'
  },
  titulo: {
    descreve: 'Assunto do alerta operacional',
    exemplo: 'Veículo não recolhido',
    nota: 'Só no alerta à gestão.'
  },
  mensagem: {
    descreve: 'Corpo do alerta operacional',
    exemplo: 'Veículo ABC1D23 não recolhido (viagem #42)',
    nota: 'Só no alerta à gestão.'
  },
  viagem: {
    descreve: 'Número da viagem',
    exemplo: '#42',
    nota: 'Já vem com o sinal de cerquilha. Só na cobrança de escala pendente.'
  },
  solicitacao: {
    descreve: 'Protocolo da solicitação que originou a viagem',
    exemplo: '0017/2026',
    nota: 'Sai como "sem solicitação vinculada" nos deslocamentos não previstos, '
      + 'que nascem sem solicitação. Só na cobrança de escala pendente.'
  }
};
