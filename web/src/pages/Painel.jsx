/**
 * Página inicial, com conteúdo próprio de cada perfil (RF005).
 *
 * O solicitante vê o andamento dos próprios pedidos; o motorista, a agenda
 * do dia; a Coordenação, os indicadores da frota e os alertas proativos.
 * Quem decide o que mostrar é o servidor, a partir do perfil autenticado.
 */
import { Link } from 'react-router-dom';
import {
  ClipboardList, CalendarDays, Car, Wrench, ShieldCheck, TriangleAlert, Plus
} from 'lucide-react';

import { get, fmtDataHora } from '../api.js';
import { usarAuth } from '../auth.jsx';
import { rotuloAcao, rotuloEntidade, rotuloPerfilCurto } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Aviso, Carregando, Grade, Metrica, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

const NOME_PERFIL = {
  DESENVOLVEDOR: 'Desenvolvimento e testes',
  ADMIN: 'Administrador da Coordenação de Transporte',
  COORDENACAO: 'Coordenação de Transporte',
  SOLICITANTE: 'Solicitante de veículo',
  MOTORISTA: 'Motorista'
};

const ICONES = [ClipboardList, CalendarDays, Car, Wrench, ShieldCheck];

export default function Painel() {
  const { usuario } = usarAuth();
  const { dados, erro } = usarDados(() => get('/dashboard'));

  if (erro) return <Aviso tipo="destructive">{erro}</Aviso>;
  if (!dados) return <Carregando linhas={6} />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Bem-vindo(a), <span className="font-semibold text-foreground">{usuario.nome}</span>.
        Este é o seu painel de {NOME_PERFIL[usuario.perfil] || usuario.perfil}.
      </p>

      <Grade cols={4}>
        {dados.cards.map((c, i) => <Metrica key={c.titulo} {...c} icone={ICONES[i % ICONES.length]} />)}
      </Grade>

      {dados.alertas?.length > 0 && (
        <Secao titulo="Alertas do sistema" contador={dados.alertas.length}
          descricao="Gerados automaticamente pelo sistema.">
          <ul className="divide-y">
            {dados.alertas.slice(0, 8).map((a, i) => (
              <li key={i} className="flex items-start gap-3 py-2.5">
                <TriangleAlert className={`mt-0.5 h-4 w-4 shrink-0 ${a.nivel === 'ALTO' ? 'text-destructive' : 'text-warning'}`} />
                <Selo tipo={a.nivel.toLowerCase()}>{a.tipo}</Selo>
                <span className="min-w-0 flex-1 text-sm">{a.mensagem}</span>
              </li>
            ))}
          </ul>
        </Secao>
      )}

      {dados.recentes && (
        <Secao titulo="Minhas solicitações recentes"
          /*
           * RNF003 - atalho para o pedido de veículo.
           *
           * A medição de ações do bloco 3 mostrou que pedir um veículo levava
           * quatro passos: sair do painel para a tela de solicitações, abrir o
           * formulário, preencher e enviar. Quatro estoura o limite de três do
           * requisito, e o motivo não era o formulário — era o painel não
           * oferecer a tarefa principal de quem está olhando para ele.
           *
           * O parâmetro na URL abre o formulário já na chegada, e o fluxo cai
           * para três passos. O "Ver todas" continua, porque consultar o que
           * já foi pedido é outra intenção.
           */
          acoes={
            <>
              <Button asChild size="sm">
                <Link to="/solicitacoes?nova=1"><Plus />Nova solicitação</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/solicitacoes">Ver todas</Link>
              </Button>
            </>
          }>
          <TabelaSimples
            colunas={['Número', 'Destino', 'Saída', 'Status']}
            dados={dados.recentes}
            vazio="Você ainda não possui solicitações."
            renderLinha={(s) => (
              <TableRow key={s.id}>
                <TableCell className="font-medium">
                  <Link className="text-primary hover:underline" to={`/solicitacoes/${s.id}`}>{s.numero}</Link>
                </TableCell>
                <TableCell>{s.destino}</TableCell>
                <TableCell className="whitespace-nowrap">{fmtDataHora(s.data_saida)}</TableCell>
                <TableCell><Selo>{s.status}</Selo></TableCell>
              </TableRow>
            )}
          />
        </Secao>
      )}

      {dados.agenda && (
        <Secao titulo="Minhas próximas viagens"
          acoes={<Button asChild size="sm" variant="outline"><Link to="/viagens">Abrir agenda</Link></Button>}>
          <TabelaSimples
            colunas={['Saída', 'Destino', 'Veículo', 'Embarque', 'Status']}
            dados={dados.agenda}
            vazio="Nenhuma viagem atribuída no momento."
            renderLinha={(v) => (
              <TableRow key={v.id}>
                <TableCell className="whitespace-nowrap">{fmtDataHora(v.data_saida)}</TableCell>
                <TableCell><Link className="text-primary hover:underline" to="/viagens">{v.destino}</Link></TableCell>
                <TableCell>{v.placa} — {v.modelo}</TableCell>
                <TableCell>{v.ponto_embarque || '-'}</TableCell>
                <TableCell><Selo>{v.status}</Selo></TableCell>
              </TableRow>
            )}
          />
        </Secao>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {dados.pendentes && (
          <Secao titulo="Solicitações aguardando decisão" contador={dados.pendentes.length}>
            <TabelaSimples
              colunas={['Número', 'Solicitante', 'Saída', 'Pax']}
              dados={dados.pendentes}
              vazio="Nenhuma solicitação pendente."
              renderLinha={(s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <Link className="font-medium text-primary hover:underline" to={`/solicitacoes/${s.id}`}>{s.numero}</Link>
                    <p className="text-xs text-muted-foreground">{s.destino}</p>
                  </TableCell>
                  <TableCell>{s.solicitante}</TableCell>
                  <TableCell className="whitespace-nowrap">{fmtDataHora(s.data_saida)}</TableCell>
                  <TableCell>{s.qtd_passageiros}</TableCell>
                </TableRow>
              )}
            />
          </Secao>
        )}

        {dados.proximas_viagens && (
          <Secao titulo="Próximas viagens" contador={dados.proximas_viagens.length}>
            <TabelaSimples
              colunas={['Saída', 'Destino', 'Veículo', 'Status']}
              dados={dados.proximas_viagens}
              vazio="Nenhuma viagem agendada."
              renderLinha={(v) => (
                <TableRow key={v.id}>
                  <TableCell className="whitespace-nowrap">{fmtDataHora(v.data_saida)}</TableCell>
                  <TableCell>
                    {v.destino}
                    <p className="text-xs text-muted-foreground">{v.motorista}</p>
                  </TableCell>
                  <TableCell>{v.placa}</TableCell>
                  <TableCell><Selo>{v.status}</Selo></TableCell>
                </TableRow>
              )}
            />
          </Secao>
        )}
      </div>

      {dados.auditoria_recente && (
        <Secao titulo="Auditoria — últimas ações"
          acoes={<Button asChild size="sm" variant="outline"><Link to="/administracao">Auditoria completa</Link></Button>}>
          <TabelaSimples
            colunas={['Quando', 'Usuário', 'Perfil', 'Ação', 'Entidade']}
            dados={dados.auditoria_recente}
            renderLinha={(a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap">{fmtDataHora(a.criado_em)}</TableCell>
                <TableCell>{a.usuario_nome}</TableCell>
                <TableCell><Selo tipo="neutro">{rotuloPerfilCurto(a.perfil)}</Selo></TableCell>
                <TableCell className="font-medium">{rotuloAcao(a.acao)}</TableCell>
                <TableCell>{rotuloEntidade(a.entidade)} {a.entidade_id ? `nº ${a.entidade_id}` : ''}</TableCell>
              </TableRow>
            )}
          />
        </Secao>
      )}
    </div>
  );
}
