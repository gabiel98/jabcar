import { Solicitacao } from '../models/Solicitacao.js';
import { Viagem } from '../models/Viagem.js';
import { Veiculo } from '../models/Frota.js';
import { Usuario } from '../models/Usuario.js';
import { Taxa, Multa, Abastecimento } from '../models/Custos.js';
import { Auditoria, Notificacao, Regra } from '../models/Sistema.js';
import { temAcessoTotal } from '../utils/constantes.js';

/**
 * Gera os alertas proativos do sistema (RF058).
 * Usado tanto pelo painel quanto pelas rotinas automáticas.
 */
export async function gerarAlertas() {
  const alertas = [];

  for (const taxa of await Taxa.vencendoEm(30)) {
    alertas.push({
      tipo: 'TAXA',
      nivel: new Date(taxa.vencimento) < new Date() ? 'ALTO' : 'MEDIO',
      mensagem: `${taxa.tipo} do veículo ${taxa.placa} vence em ${taxa.vencimento} (R$ ${taxa.valor})`
    });
  }

  for (const multa of await Multa.vencendoEm(15)) {
    alertas.push({
      tipo: 'MULTA',
      nivel: 'ALTO',
      mensagem: `Multa do veículo ${multa.placa} vence em ${multa.vencimento} (R$ ${multa.valor})`
    });
  }

  for (const veiculo of await Veiculo.semManutencaoRecente(10000)) {
    alertas.push({
      tipo: 'MANUTENCAO',
      nivel: 'MEDIO',
      mensagem: `Veículo ${veiculo.placa} rodou ${veiculo.km_desde} km desde a última manutenção registrada`
    });
  }

  for (const viagem of await Viagem.naoRecolhidasAbertas()) {
    alertas.push({
      tipo: 'NAO_RECOLHIMENTO',
      nivel: 'ALTO',
      mensagem: `Veículo ${viagem.placa} não recolhido (viagem #${viagem.id})`
    });
  }

  for (const motorista of await Usuario.cnhsVencendo(60)) {
    alertas.push({
      tipo: 'CNH',
      nivel: 'MEDIO',
      mensagem: `CNH de ${motorista.nome} vence em ${motorista.validade_cnh}`
    });
  }

  /*
   * RF058 - consumo de combustível fora do padrão do veículo.
   *
   * O nível acompanha o tamanho da queda: 50% a menos não é variação de
   * trajeto, é defeito ou desvio, e precisa de resposta hoje. Entre o limite
   * configurado e 50% o aviso é de acompanhamento.
   */
  const desvio = Number(await Regra.valor('consumo_desvio_percentual', '30'));
  for (const a of await Abastecimento.consumoAnormal(desvio)) {
    alertas.push({
      tipo: 'CONSUMO',
      nivel: a.queda_percentual >= 50 ? 'ALTO' : 'MEDIO',
      mensagem: `Veículo ${a.placa} fez ${a.km_litro} km/l em ${a.data}, `
        + `${a.queda_percentual}% abaixo da própria média de ${a.media_km_litro} km/l `
        + `(${a.base} abastecimentos anteriores)`
    });
  }

  return alertas;
}

/** Controller do painel inicial, personalizado por perfil (RF005). */
export const DashboardController = {
  async mostrar(req, res) {
    const usuario = req.usuario;
    const base = {
      perfil: usuario.perfil,
      nao_lidas: await Notificacao.contarNaoLidas(usuario.id)
    };

    if (usuario.perfil === 'SOLICITANTE') {
      const [pendentes, aprovadas, agendadas, recusadas, recentes] = await Promise.all([
        Solicitacao.contarPorStatus('PENDENTE', usuario.id),
        Solicitacao.contarPorStatus('APROVADA', usuario.id),
        Solicitacao.contarPorStatus('AGENDADA', usuario.id),
        Solicitacao.contarPorStatus('RECUSADA', usuario.id),
        Solicitacao.recentesDoSolicitante(usuario.id)
      ]);
      return res.json({
        ...base,
        cards: [
          { titulo: 'Pendentes', valor: pendentes, cor: 'amarelo' },
          { titulo: 'Aprovadas', valor: aprovadas, cor: 'verde' },
          { titulo: 'Agendadas', valor: agendadas, cor: 'azul' },
          { titulo: 'Recusadas', valor: recusadas, cor: 'vermelho' }
        ],
        recentes
      });
    }

    if (usuario.perfil === 'MOTORISTA') {
      const [hoje, andamento, agendadas, concluidas, agenda] = await Promise.all([
        Viagem.contar("motorista_id = ? AND DATE(data_saida) = CURDATE() AND status <> 'CANCELADA'", [usuario.id]),
        Viagem.contar("motorista_id = ? AND status = 'EM_ANDAMENTO'", [usuario.id]),
        Viagem.contar("motorista_id = ? AND status = 'AGENDADA'", [usuario.id]),
        Viagem.contar("motorista_id = ? AND status = 'CONCLUIDA'", [usuario.id]),
        Viagem.agendaDoMotorista(usuario.id)
      ]);
      return res.json({
        ...base,
        cards: [
          { titulo: 'Viagens hoje', valor: hoje, cor: 'azul' },
          { titulo: 'Em andamento', valor: andamento, cor: 'amarelo' },
          { titulo: 'Agendadas', valor: agendadas, cor: 'verde' },
          { titulo: 'Concluídas', valor: concluidas, cor: 'cinza' }
        ],
        agenda
      });
    }

    // Coordenação e Administrador
    const [pendentes, viagensHoje, disponiveis, manutencao, listaPendentes, proximas, alertas] = await Promise.all([
      Solicitacao.contarPorStatus('PENDENTE'),
      Viagem.contar("DATE(data_saida) = CURDATE() AND status <> 'CANCELADA'"),
      Veiculo.contarPorSituacao('DISPONIVEL'),
      Veiculo.contarPorSituacao('MANUTENCAO'),
      Solicitacao.pendentesResumo(),
      Viagem.proximasResumo(),
      gerarAlertas()
    ]);

    const painel = {
      ...base,
      cards: [
        { titulo: 'Solicitações pendentes', valor: pendentes, cor: 'amarelo' },
        { titulo: 'Viagens hoje', valor: viagensHoje, cor: 'azul' },
        { titulo: 'Veículos disponíveis', valor: disponiveis, cor: 'verde' },
        { titulo: 'Em manutenção', valor: manutencao, cor: 'vermelho' }
      ],
      pendentes: listaPendentes,
      proximas_viagens: proximas,
      alertas
    };

    if (temAcessoTotal(usuario.perfil)) {
      painel.auditoria_recente = await Auditoria.recentes(10);
      painel.cards.push({
        titulo: 'Ações registradas (7 dias)',
        valor: await Auditoria.contarUltimosDias(7),
        cor: 'roxo'
      });
    }

    res.json(painel);
  }
};
