/**
 * Agenda e ciclo operacional das viagens (RF011, RF012, RF031 a RF035, RF049 a RF051).
 *
 * Mostra a agenda em calendário ou lista e abre a ficha de cada viagem, onde
 * o motorista confirma chegada, início e fim, registra os trechos
 * percorridos e as ocorrências. Cada confirmação grava o horário do servidor
 * e a localização do aparelho.
 */
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle, CalendarDays, Copy, Flag, List, MapPin, Pencil, Play, Plus,
  QrCode, RefreshCw, Save, UserPlus, X
} from 'lucide-react';

import {
  get, post, put, del, fmtDataHora, fmtNum, descreverLocal, posicaoAtual,
  situacaoMotorista, situacaoVeiculo
} from '../api.js';
import { CampoLugar } from '../components/CampoLugar.jsx';
import { usarAuth } from '../auth.jsx';
import { rotuloStatus } from '../rotulos.js';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, Bloco, Calendario, CampoArea, CampoSelect, CampoTexto, Carregando,
  InfoGrade, Linha, Modal, Paginacao, ParDado, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';
import { ModalJustificativa } from './Solicitacoes.jsx';

const STATUS = ['AGENDADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA', 'EXPIRADA'];

/* Cor da tarjinha da viagem dentro do calendário. */
const COR_CALENDARIO = {
  AGENDADA: 'bg-warning/20 text-warning-foreground ring-1 ring-warning/40',
  EM_ANDAMENTO: 'bg-primary/15 text-primary ring-1 ring-primary/30',
  CONCLUIDA: 'bg-success/15 text-success ring-1 ring-success/30',
  CANCELADA: 'bg-destructive/10 text-destructive line-through ring-1 ring-destructive/20',
  EXPIRADA: 'bg-muted text-muted-foreground ring-1 ring-border'
};

/* RF011 */
export default function Viagens() {
  const { usuario, ehGestao } = usarAuth();
  const VAZIO = {
    veiculo_id: '', motorista_id: '', solicitante_id: '',
    status: '', de: '', ate: '', busca: '', por_pagina: '20'
  };
  const [filtros, setFiltros] = useState(VAZIO);
  const [pagina, setPagina] = useState(1);
  const [detalhe, setDetalhe] = useState(null);
  const [nova, setNova] = useState(false);
  const [editando, setEditando] = useState(null);

  /* A agenda abre no calendário do mês; a lista fica a um clique, no cabeçalho. */
  const ehMotorista = usuario.perfil === 'MOTORISTA';
  const [visao, setVisao] = useState('calendario');

  const { dados: opcoes } = usarDados(() => get('/viagens/opcoes'));

  /*
   * RF031 - escalas pendentes, só para quem pode resolvê-las.
   *
   * Vai no topo da agenda, e não no painel, porque é aqui que a pendência se
   * resolve: o aviso e a ação ficam na mesma tela. O recarregamento acompanha
   * o da listagem, de modo que escalar alguém faz o aviso diminuir na hora.
   */
  const { dados: semMotorista, recarregar: recarregarPendentes } = usarDados(
    () => (ehGestao ? get('/viagens/pendentes/motorista') : Promise.resolve([])),
    [ehGestao]);
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v)).toString();
  const porPagina = visao === 'calendario' ? 200 : '';
  const { dados, erro, recarregar } = usarDados(
    () => get(`/viagens?${q}&pagina=${pagina}${porPagina ? `&por_pagina=${porPagina}` : ''}`),
    [q, pagina, visao]);

  const registros = dados?.registros ?? [];
  const temFiltro = Object.entries(filtros).some(([c, v]) => v && c !== 'por_pagina');

  /* Cada filtro novo devolve a listagem para a primeira página. */
  const mudar = (campo) => (valor) => { setFiltros({ ...filtros, [campo]: valor }); setPagina(1); };
  const limpar = () => { setFiltros(VAZIO); setPagina(1); };

  /* O Motorista e o Solicitante já recebem apenas o que é deles (RF011). */
  const podeFiltrarPessoa = ehGestao;

  return (
    <div className="space-y-4">
      {ehGestao && semMotorista?.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm
                        dark:border-amber-900 dark:bg-amber-950/40">
          <p className="font-medium text-amber-900 dark:text-amber-200">
            {semMotorista.length === 1
              ? '1 viagem agendada ainda sem motorista definido'
              : `${semMotorista.length} viagens agendadas ainda sem motorista definido`}
          </p>
          <ul className="mt-1 space-y-0.5 text-amber-800 dark:text-amber-300">
            {semMotorista.slice(0, 5).map((p) => (
              <li key={p.id}>
                <button type="button" className="underline underline-offset-2 hover:no-underline"
                  onClick={() => setDetalhe(p.id)}>
                  #{p.id} — {p.destino}, {fmtDataHora(p.data_saida)}, veículo {p.placa}
                </button>
              </li>
            ))}
            {semMotorista.length > 5 && (
              <li className="text-xs">e mais {semMotorista.length - 5}.</li>
            )}
          </ul>
        </div>
      )}

      <Secao titulo="Filtros de consulta"
        acoes={ehGestao && <Button onClick={() => setNova(true)}><Plus />Nova reserva / deslocamento</Button>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <CampoSelect
            label="Veículo"
            vazio="Todos os veículos"
            value={filtros.veiculo_id}
            onChange={mudar('veiculo_id')}
            opcoes={(opcoes?.veiculos ?? []).map((v) => ({
              valor: String(v.id), texto: `${v.placa} — ${v.modelo}`
            }))}
          />
          {podeFiltrarPessoa && (
            <CampoSelect
              label="Motorista"
              vazio="Todos os motoristas"
              value={filtros.motorista_id}
              onChange={mudar('motorista_id')}
              opcoes={(opcoes?.motoristas ?? []).map((m) => ({ valor: String(m.id), texto: m.nome }))}
            />
          )}
          {podeFiltrarPessoa && (
            <CampoSelect
              label="Solicitante"
              vazio="Todos os solicitantes"
              value={filtros.solicitante_id}
              onChange={mudar('solicitante_id')}
              opcoes={(opcoes?.solicitantes ?? []).map((s) => ({ valor: String(s.id), texto: s.nome }))}
            />
          )}
          <CampoSelect label="Status" opcoes={STATUS} vazio="Todos os status"
            value={filtros.status} onChange={mudar('status')} />
          <CampoTexto label="Saída de" type="date" value={filtros.de}
            onChange={(e) => mudar('de')(e.target.value)} />
          <CampoTexto label="Saída até" type="date" value={filtros.ate}
            onChange={(e) => mudar('ate')(e.target.value)} />
          {visao === 'lista' && (
            <CampoSelect label="Linhas por página" value={filtros.por_pagina}
              onChange={mudar('por_pagina')}
              opcoes={[
                { valor: '5', texto: '5 por página' },
                { valor: '10', texto: '10 por página' },
                { valor: '20', texto: '20 por página' },
                { valor: '50', texto: '50 por página' },
                { valor: '100', texto: '100 por página' }
              ]} />
          )}
        </div>

        <div className="mt-3">
          <CampoTexto
            label="Busca livre"
            placeholder="Procura no destino, no itinerário, na placa e nos nomes"
            value={filtros.busca}
            onChange={(e) => mudar('busca')(e.target.value)}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" disabled={!temFiltro} onClick={limpar}>
            <X />Limpar filtros
          </Button>
          <span className="text-xs text-muted-foreground">
            {!dados
              ? 'Consultando...'
              : dados.total === 0
                ? 'Nenhuma viagem encontrada'
                : `${dados.total} viagem${dados.total > 1 ? 's' : ''} encontrada${dados.total > 1 ? 's' : ''}`}
          </span>
        </div>
      </Secao>

      <Aviso tipo="destructive">{erro}</Aviso>

      <Secao
        titulo={ehMotorista ? 'Minha agenda de viagens' : 'Agenda de viagens'}
        contador={dados?.total}
        acoes={
          <div className="flex rounded-md border p-0.5">
            <Button size="sm" variant={visao === 'calendario' ? 'secondary' : 'ghost'}
              onClick={() => setVisao('calendario')}>
              <CalendarDays />Calendário
            </Button>
            <Button size="sm" variant={visao === 'lista' ? 'secondary' : 'ghost'}
              onClick={() => setVisao('lista')}>
              <List />Lista
            </Button>
          </div>
        }
      >
        {!dados ? <Carregando /> : visao === 'calendario' ? (
          <Calendario
            itens={registros}
            campoData="data_saida"
            vazio="Nenhuma viagem neste mês."
            renderItem={(v) => (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setDetalhe(v.id); }}
                title={`${v.destino} — ${v.placa} — ${rotuloStatus(v.status)}`}
                className={cn(
                  'w-full truncate rounded px-1.5 py-1 text-left text-[11px] leading-tight transition-opacity hover:opacity-80',
                  COR_CALENDARIO[v.status] || 'bg-muted text-foreground'
                )}
              >
                <span className="font-semibold">{String(v.data_saida).slice(11, 16)}</span> {v.destino}
              </button>
            )}
          />
        ) : (
          <>
          <TabelaSimples
            colunas={['Saída', 'Destino', 'Veículo', 'Motorista', 'Pax', 'Status', '']}
            dados={registros}
            vazio="Nenhuma viagem encontrada."
            renderLinha={(v) => (
              <TableRow key={v.id}>
                <TableCell className="whitespace-nowrap">
                  {fmtDataHora(v.data_saida)}
                  {!!v.nao_previsto && (
                    <div className="mt-1">
                      {/* RF033 - o selo mostra em que pé está a aprovação, sem precisar abrir a viagem. */}
                      <Selo tipo={!v.aprovacao || v.aprovacao === 'PENDENTE' ? 'medio'
                        : v.aprovacao === 'APROVADO' ? 'aprovada' : 'recusada'}>
                        {!v.aprovacao || v.aprovacao === 'PENDENTE' ? 'Não previsto · aguardando'
                          : v.aprovacao === 'APROVADO' ? 'Não previsto · aprovado'
                            : 'Não previsto · recusado'}
                      </Selo>
                    </div>
                  )}
                  {!!v.nao_recolhido && <div className="mt-1"><Selo tipo="alto">Não recolhido</Selo></div>}
                </TableCell>
                <TableCell>
                  {v.destino}
                  {v.solicitacao_numero && (
                    <p className="text-xs text-muted-foreground">{v.solicitacao_numero} — {v.solicitante_nome}</p>
                  )}
                </TableCell>
                <TableCell>
                  {v.placa}
                  <p className="text-xs text-muted-foreground">{v.modelo}</p>
                </TableCell>
                {/*
                  * RF031 - a célula vazia seria lida como defeito de carregamento.
                  * "A definir" diz que a escala está pendente, que é informação,
                  * e não ausência dela.
                  */}
                <TableCell>
                  {v.motorista_nome || (
                    <span className="text-amber-600 dark:text-amber-500 font-medium">A definir</span>
                  )}
                </TableCell>
                <TableCell className="tabular-nums">{v.passageiros_confirmados || 0}/{v.total_passageiros || 0}</TableCell>
                <TableCell><Selo>{v.status}</Selo></TableCell>
                <TableCell>
                  <Button size="sm" variant="outline" onClick={() => setDetalhe(v.id)}>Abrir</Button>
                </TableCell>
              </TableRow>
            )}
          />
          <Paginacao
            pagina={dados.pagina}
            paginas={dados.paginas}
            total={dados.total}
            exibidos={registros.length}
            aoMudar={setPagina}
          />
          </>
        )}
      </Secao>

      {detalhe && (
        <DetalheViagem
          id={detalhe}
          aoFechar={() => setDetalhe(null)}
          aoMudar={() => { recarregar(); recarregarPendentes(); }}
          aoEditar={(v) => { setDetalhe(null); setEditando(v); }}
        />
      )}
      <NovaViagem aberto={nova} aoFechar={() => setNova(false)}
        aoSalvar={() => { setNova(false); recarregar(); recarregarPendentes(); }} />
      <NovaViagem
        viagem={editando}
        aberto={!!editando}
        aoFechar={() => setEditando(null)}
        aoSalvar={() => { setEditando(null); recarregar(); recarregarPendentes(); }}
      />
    </div>
  );
}

/* ============ DETALHE / CICLO DA VIAGEM (RF049–RF051, RF035) ============ */
function DetalheViagem({ id, aoFechar, aoMudar, aoEditar }) {
  const { usuario, ehGestao } = usarAuth();
  const { dados: v, erro, recarregar } = usarDados(() => get(`/viagens/${id}`), [id]);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');
  const [etapa, setEtapa] = useState(null);
  const [ocorrencia, setOcorrencia] = useState(false);
  const [cancelar, setCancelar] = useState(false);
  const [naoRecolhido, setNaoRecolhido] = useState(false);
  const [escalar, setEscalar] = useState(false);

  const ehMeu = v && v.motorista_id === usuario.id;
  const linkPax = v ? `${location.origin}/confirmar/${v.token}` : '';

  async function executar(fn, sucesso) {
    setFalha('');
    setMsg('');
    try { await fn(); setMsg(sucesso); recarregar(); aoMudar?.(); }
    catch (e) { setFalha(e.message); }
  }

  return (
    <Modal
      largo
      aberto
      aoFechar={aoFechar}
      titulo={v ? `Viagem #${v.id} — ${v.destino}` : 'Viagem'}
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}
    >
      <Aviso tipo="destructive">{erro}</Aviso>
      {!v ? <Carregando linhas={6} /> : (
        <>
          <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
          <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

          <InfoGrade>
            <ParDado label="Status"><Selo>{v.status}</Selo></ParDado>
            <ParDado label="Saída">{fmtDataHora(v.data_saida)}</ParDado>
            <ParDado label="Retorno previsto">{fmtDataHora(v.data_retorno)}</ParDado>
            <ParDado label="Veículo">{v.placa} — {v.modelo}</ParDado>
            {/*
              * RF031 - a escala pendente é mostrada onde o motorista apareceria,
              * com a ação ao lado. Separá-la num aviso no topo afastaria a ação
              * do dado que ela corrige.
              */}
            <ParDado label="Motorista">
              {v.motorista_nome ? (
                <>
                  {v.motorista_nome}
                  <p className="text-xs text-muted-foreground">{v.motorista_telefone}</p>
                </>
              ) : (
                <>
                  <span className="text-amber-600 dark:text-amber-500 font-medium">A definir</span>
                  {ehGestao && v.status === 'AGENDADA' && (
                    <Button size="sm" variant="outline" className="mt-1 h-7"
                      onClick={() => setEscalar(true)}>
                      <UserPlus className="size-3.5" />Definir motorista
                    </Button>
                  )}
                </>
              )}
            </ParDado>
            <ParDado label="Solicitante">{v.solicitante_nome || 'Deslocamento não previsto'}</ParDado>
            <ParDado label="Ponto de embarque">{v.ponto_embarque}</ParDado>
            <ParDado label="KM inicial / final">
              {v.km_inicial ?? '-'} / {v.km_final ?? '-'}
              {v.km_final ? ` (${fmtNum(v.km_final - v.km_inicial)} km)` : ''}
            </ParDado>
          </InfoGrade>

          {v.itinerario && <ParDado label="Itinerário">{v.itinerario}</ParDado>}

          {(ehMeu || ehGestao) && (
            <Bloco titulo="Ciclo da viagem">
              <Acoes>
                <Button
                  variant={v.chegada_em ? 'secondary' : 'default'}
                  disabled={!!v.chegada_em || v.status !== 'AGENDADA'}
                  onClick={() => executar(
                    async () => post(`/viagens/${v.id}/chegada`, { local: await posicaoAtual() }),
                    'Chegada ao embarque confirmada.')}
                >
                  <MapPin />
                  {v.chegada_em ? `Chegada ${fmtDataHora(v.chegada_em)}` : '1. Confirmar chegada'}
                </Button>
                <Button variant={v.inicio_em ? 'secondary' : 'default'} disabled={!v.chegada_em || !!v.inicio_em}
                  onClick={() => setEtapa('inicio')}>
                  <Play />
                  {v.inicio_em ? `Início ${fmtDataHora(v.inicio_em)}` : '2. Iniciar viagem'}
                </Button>
                <Button variant={v.fim_em ? 'secondary' : 'default'} disabled={v.status !== 'EM_ANDAMENTO'}
                  onClick={() => setEtapa('fim')}>
                  <Flag />
                  {v.fim_em ? `Fim ${fmtDataHora(v.fim_em)}` : '3. Encerrar viagem'}
                </Button>
                <Button variant="outline" onClick={() => setOcorrencia(true)}>
                  <AlertTriangle />Registrar ocorrência
                </Button>
              </Acoes>

              {/*
                * RF049 - onde cada etapa foi confirmada.
                *
                * Só aparece depois da primeira confirmação, para a tela do
                * motorista não abrir com três linhas vazias.
                */}
              {(v.chegada_em || v.inicio_em || v.fim_em) && (
                <InfoGrade className="mt-3">
                  {v.chegada_em && (
                    <ParDado label="Local da chegada">{descreverLocal(v.chegada_local)}</ParDado>
                  )}
                  {v.inicio_em && (
                    <ParDado label="Local do início">{descreverLocal(v.inicio_local)}</ParDado>
                  )}
                  {v.fim_em && (
                    <ParDado label="Local do encerramento">{descreverLocal(v.fim_local)}</ParDado>
                  )}
                </InfoGrade>
              )}
            </Bloco>
          )}

          {/* RF033 - deslocamento sem reserva passa por aprovação depois de registrado. */}
          {!!v.nao_previsto && (
            <AprovacaoDeslocamento viagem={v} aoMudar={() => { recarregar(); aoMudar?.(); }} />
          )}

          {/* RF032 - o roteiro real da viagem, que pode diferir do itinerário previsto. */}
          {v.inicio_em && (
            <TrechosViagem viagem={v} podeEditar={(ehMeu || ehGestao) && v.status === 'EM_ANDAMENTO'}
              aoMudar={() => { recarregar(); aoMudar?.(); }} />
          )}

          {ehGestao && v.status !== 'CANCELADA' && (
            <Acoes>
              {v.status === 'AGENDADA' && (
                <Button variant="outline" size="sm" onClick={() => aoEditar?.(v)}>
                  <Pencil />Editar viagem
                </Button>
              )}
              <Button variant="outline" size="sm"
                onClick={() => executar(() => post(`/viagens/${v.id}/reemitir-token`), 'Novo link/QR Code gerado.')}>
                <RefreshCw />Reemitir QR Code
              </Button>
              <Button variant="outline" size="sm" onClick={() => setNaoRecolhido(true)}>
                Registrar não recolhimento
              </Button>
              <Button variant="destructive" size="sm" onClick={() => setCancelar(true)}>Cancelar viagem</Button>
            </Acoes>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Secao titulo="Confirmação de passageiros">
              <div className="rounded-lg border p-4 text-center">
                <div className="inline-block rounded-lg bg-white p-2">
                  <QRCodeSVG value={linkPax} size={160} level="M" />
                </div>
                <p className="mt-3 break-all rounded bg-muted p-2 font-mono text-[11px]">{linkPax}</p>
                <Button size="sm" variant="outline" className="mt-2"
                  onClick={() => navigator.clipboard?.writeText(linkPax).then(() => setMsg('Link copiado.'))}>
                  <Copy />Copiar link
                </Button>
              </div>
              <div className="mt-3">
                <TabelaSimples
                  colunas={['Passageiro', 'Presença']}
                  dados={v.passageiros}
                  vazio="Viagem sem passageiros cadastrados."
                  renderLinha={(p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        {p.nome}
                        <p className="text-xs text-muted-foreground">{p.cpf || 'sem CPF'}</p>
                      </TableCell>
                      <TableCell>
                        {p.confirmado ? (
                          <>
                            <Selo tipo="confirmada">Confirmada</Selo>
                            <p className="mt-0.5 text-xs text-muted-foreground">{fmtDataHora(p.confirmado_em)}</p>
                          </>
                        ) : <Selo tipo="aguardando">Aguardando</Selo>}
                      </TableCell>
                    </TableRow>
                  )}
                />
              </div>
            </Secao>

            <Secao titulo="Ocorrências" contador={v.ocorrencias.length}>
              {v.ocorrencias.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma ocorrência registrada.</p>
              ) : (
                <ul className="divide-y">
                  {v.ocorrencias.map((o) => (
                    <li key={o.id} className="flex items-start gap-3 py-2.5">
                      <Selo tipo={o.severidade.toLowerCase()}>{o.severidade}</Selo>
                      <div className="min-w-0 flex-1 text-sm">
                        {o.descricao}
                        <p className="text-xs text-muted-foreground">{o.usuario} — {fmtDataHora(o.criado_em)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {v.foto_km_inicial && (
                <div className="mt-4">
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Comprovação do odômetro
                  </p>
                  <Acoes>
                    <Button asChild size="sm" variant="outline">
                      <a href={v.foto_km_inicial} target="_blank" rel="noreferrer">Foto KM inicial</a>
                    </Button>
                    {v.foto_km_final && (
                      <Button asChild size="sm" variant="outline">
                        <a href={v.foto_km_final} target="_blank" rel="noreferrer">Foto KM final</a>
                      </Button>
                    )}
                  </Acoes>
                </div>
              )}
            </Secao>
          </div>

          <ModalKm
            aberto={!!etapa}
            etapa={etapa}
            viagem={v}
            aoFechar={() => setEtapa(null)}
            aoConfirmar={(corpo) => {
              const e = etapa;
              setEtapa(null);
              /* RF049 - a posição é buscada no envio, com a janela ainda aberta. */
              executar(async () => post(`/viagens/${v.id}/${e}`, { ...corpo, local: await posicaoAtual() }),
                e === 'inicio' ? 'Viagem iniciada.' : 'Viagem encerrada.');
            }}
          />

          <ModalOcorrencia
            aberto={ocorrencia}
            aoFechar={() => setOcorrencia(false)}
            aoConfirmar={(c) => {
              setOcorrencia(false);
              executar(() => post(`/viagens/${v.id}/ocorrencias`, c),
                'Ocorrência registrada e coordenação notificada.');
            }}
          />

          <ModalJustificativa aberto={cancelar} titulo="Cancelar viagem" aoFechar={() => setCancelar(false)}
            aoConfirmar={(j) => {
              setCancelar(false);
              executar(() => post(`/viagens/${v.id}/cancelar`, { justificativa: j }), 'Viagem cancelada.');
            }} />

          <ModalJustificativa aberto={naoRecolhido} titulo="Registrar não recolhimento do veículo"
            aoFechar={() => setNaoRecolhido(false)}
            aoConfirmar={(j) => {
              setNaoRecolhido(false);
              executar(() => post(`/viagens/${v.id}/nao-recolhimento`, { justificativa: j }),
                'Não recolhimento registrado e alerta gerado.');
            }} />

          <ModalEscalarMotorista aberto={escalar} viagem={v} aoFechar={() => setEscalar(false)}
            aoConfirmar={(motoristaId) => {
              setEscalar(false);
              executar(() => put(`/viagens/${v.id}/motorista`, { motorista_id: motoristaId }),
                'Motorista definido e avisado.');
            }} />
        </>
      )}
    </Modal>
  );
}

/**
 * RF031 - escolha do motorista para a viagem que foi agendada sem ele.
 *
 * Modal próprio, e não o formulário de edição, porque a escala é uma decisão
 * só: abrir o formulário inteiro para preencher um campo convida a mexer no
 * resto, e a viagem já foi combinada com o solicitante.
 *
 * A lista traz a situação de cada motorista na data da viagem — férias,
 * licença, CNH vencida —, pela mesma razão que o formulário de agendamento:
 * escolher alguém impedido e descobrir na hora de salvar é trabalho perdido.
 */
function ModalEscalarMotorista({ aberto, viagem, aoFechar, aoConfirmar }) {
  const { dados: motoristas } = usarDados(() => get('/usuarios?perfil=MOTORISTA&ativo=1'), [aberto]);
  const [escolhido, setEscolhido] = useState('');

  useEffect(() => { if (aberto) setEscolhido(''); }, [aberto]);

  if (!aberto) return null;

  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Definir motorista — viagem #${viagem.id}`}
      descricao={`${viagem.destino}, saída em ${fmtDataHora(viagem.data_saida)}, veículo ${viagem.placa}.`}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button disabled={!escolhido} onClick={() => aoConfirmar(Number(escolhido))}>
            <UserPlus />Definir e avisar
          </Button>
        </>
      }
    >
      <CampoSelect label="Motorista" obrigatorio value={escolhido} onChange={setEscolhido}
        opcoes={(motoristas || []).map((m) => {
          const impedido = situacaoMotorista(m, viagem.data_saida);
          return { valor: m.id, texto: impedido ? `${m.nome} — ${impedido}` : m.nome };
        })} />
      <p className="text-xs text-muted-foreground">
        O sistema confere o conflito de agenda e os impedimentos na data antes de gravar. O motorista
        escolhido é avisado por notificação e pelo canal externo que ele usa.
      </p>
    </Modal>
  );
}

/**
 * RF033 - aprovação posterior do deslocamento não previsto.
 *
 * Quem registra é a coordenação, quem decide é o perfil administrativo. Por
 * isso o bloco aparece para todos, mostrando a situação, mas as ações só para
 * quem pode decidir.
 */
function AprovacaoDeslocamento({ viagem, aoMudar }) {
  const { ehAdmin } = usarAuth();
  const [parecer, setParecer] = useState('');
  const [falha, setFalha] = useState('');
  const [salvando, setSalvando] = useState(false);
  const situacao = viagem.aprovacao || 'PENDENTE';
  const pendente = situacao === 'PENDENTE';

  async function decidir(aprovar) {
    setFalha('');
    if (!aprovar && !parecer.trim()) { setFalha('Informe o motivo da recusa'); return; }
    setSalvando(true);
    try {
      await post(`/viagens/${viagem.id}/deslocamento`, { aprovar, parecer: parecer.trim() });
      setParecer('');
      aoMudar?.();
    } catch (e) { setFalha(e.message); } finally { setSalvando(false); }
  }

  return (
    <Bloco titulo="Deslocamento não previsto">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      <InfoGrade>
        <ParDado label="Situação">
          <Selo tipo={pendente ? 'medio' : situacao === 'APROVADO' ? 'aprovada' : 'recusada'}>
            {pendente ? 'Aguardando aprovação' : situacao === 'APROVADO' ? 'Aprovado' : 'Recusado'}
          </Selo>
        </ParDado>
        {!pendente && (
          <ParDado label="Decidido por">
            {viagem.aprovador_nome || '-'}
            <p className="text-xs text-muted-foreground">{fmtDataHora(viagem.aprovado_em)}</p>
          </ParDado>
        )}
      </InfoGrade>

      {viagem.justificativa && <ParDado label="Justificativa do registro">{viagem.justificativa}</ParDado>}
      {viagem.parecer && <ParDado label="Parecer">{viagem.parecer}</ParDado>}

      {pendente && ehAdmin && (
        <>
          <CampoArea label="Parecer" value={parecer} onChange={(e) => setParecer(e.target.value)}
            ajuda="Obrigatório na recusa." />
          <Acoes>
            <Button size="sm" variant="success" disabled={salvando} onClick={() => decidir(true)}>
              Aprovar deslocamento
            </Button>
            <Button size="sm" variant="destructive" disabled={salvando} onClick={() => decidir(false)}>
              Recusar
            </Button>
          </Acoes>
        </>
      )}
      {pendente && !ehAdmin && (
        <p className="text-sm text-muted-foreground">
          A decisão cabe ao perfil administrativo.
        </p>
      )}
    </Bloco>
  );
}

/**
 * RF032 - trechos percorridos.
 *
 * O itinerário da viagem é o previsto; os trechos são o que foi de fato
 * percorrido. O motorista registra cada parada durante a viagem, e o
 * encerramento acrescenta o trecho de retorno com a leitura final.
 */
function TrechosViagem({ viagem, podeEditar, aoMudar }) {
  const { dados: trechos, recarregar } = usarDados(
    () => get(`/viagens/${viagem.id}/trechos`), [viagem.id, viagem.status]);
  const [f, setF] = useState({ destino: '', km: '', observacao: '' });
  const [falha, setFalha] = useState('');
  const [salvando, setSalvando] = useState(false);

  const kmMinimo = trechos?.length
    ? trechos[trechos.length - 1].km ?? viagem.km_inicial
    : viagem.km_inicial;

  async function registrar() {
    setFalha('');
    if (!f.destino.trim()) { setFalha('Informe o destino do trecho'); return; }
    setSalvando(true);
    try {
      await post(`/viagens/${viagem.id}/trechos`, {
        destino: f.destino.trim(),
        km: f.km === '' ? null : Number(f.km),
        observacao: f.observacao.trim() || null
      });
      setF({ destino: '', km: '', observacao: '' });
      recarregar();
      aoMudar?.();
    } catch (e) { setFalha(e.message); } finally { setSalvando(false); }
  }

  async function remover(trechoId) {
    setFalha('');
    try { await del(`/viagens/${viagem.id}/trechos/${trechoId}`); recarregar(); aoMudar?.(); }
    catch (e) { setFalha(e.message); }
  }

  return (
    <Bloco titulo="Trechos percorridos">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      {!trechos ? <Carregando linhas={2} /> : trechos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum trecho registrado. O encerramento da viagem registra o retorno automaticamente.
        </p>
      ) : (
        <ol className="divide-y rounded-md border">
          {trechos.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-6 shrink-0 text-sm text-muted-foreground tabular-nums">{t.ordem}.</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.destino}</p>
                <p className="text-xs text-muted-foreground">
                  {t.km != null ? `${fmtNum(t.km)} km · ` : ''}{fmtDataHora(t.registrado_em)}
                  {t.observacao ? ` · ${t.observacao}` : ''}
                </p>
              </div>
              {podeEditar && !t.automatico && (
                <Button size="sm" variant="ghost" aria-label={`Remover trecho ${t.destino}`}
                  onClick={() => remover(t.id)}>
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      {podeEditar && (
        <Linha cols={3}>
          <CampoLugar label="Destino do trecho" value={f.destino}
            onChange={(e) => setF({ ...f, destino: e.target.value })}
            placeholder="Para onde o veículo seguiu" />
          <CampoTexto label="Quilometragem" type="number" value={f.km}
            min={kmMinimo ?? 0}
            onChange={(e) => setF({ ...f, km: e.target.value })}
            placeholder={kmMinimo != null ? `A partir de ${kmMinimo}` : 'Opcional'} />
          <CampoTexto label="Observação" value={f.observacao}
            onChange={(e) => setF({ ...f, observacao: e.target.value })} />
        </Linha>
      )}
      {podeEditar && (
        <Button size="sm" variant="outline" disabled={salvando} onClick={registrar}>
          <Plus />Registrar trecho
        </Button>
      )}
    </Bloco>
  );
}

function ModalKm({ aberto, etapa, viagem, aoFechar, aoConfirmar }) {
  const [km, setKm] = useState('');
  const [foto, setFoto] = useState('');
  const [nomeArquivo, setNomeArquivo] = useState('');

  function lerArquivo(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setNomeArquivo(f.name);
    const leitor = new FileReader();
    leitor.onload = () => setFoto(leitor.result);
    leitor.readAsDataURL(f);
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={etapa === 'inicio' ? 'Iniciar viagem' : 'Encerrar viagem'}
      descricao={`Registre a quilometragem do odômetro e anexe a foto de comprovação.${
        etapa === 'fim' && viagem?.km_inicial != null ? ` KM inicial registrada: ${viagem.km_inicial}.` : ''
      }`}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button disabled={!km || !foto}
            onClick={() => { aoConfirmar({ km: Number(km), foto }); setKm(''); setFoto(''); setNomeArquivo(''); }}>
            Confirmar
          </Button>
        </>
      }
    >
      <CampoTexto
        obrigatorio
        label={etapa === 'inicio' ? 'Quilometragem inicial' : 'Quilometragem final'}
        type="number"
        value={km}
        onChange={(e) => setKm(e.target.value)}
        min={etapa === 'fim' ? viagem?.km_inicial ?? 0 : 0}
      />
      <CampoTexto
        obrigatorio
        label="Foto do odômetro"
        type="file"
        accept="image/*"
        onChange={lerArquivo}
        ajuda={nomeArquivo ? `Arquivo selecionado: ${nomeArquivo}` : 'Formatos aceitos: JPG, PNG'}
        className="h-auto py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1"
      />
      {foto && <img src={foto} alt="Prévia do odômetro" className="max-h-64 w-full rounded-lg object-contain" />}
    </Modal>
  );
}

function ModalOcorrencia({ aberto, aoFechar, aoConfirmar }) {
  const [descricao, setDescricao] = useState('');
  const [severidade, setSeveridade] = useState('BAIXA');

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Registrar ocorrência"
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button disabled={!descricao.trim()}
            onClick={() => { aoConfirmar({ descricao, severidade }); setDescricao(''); }}>Registrar</Button>
        </>
      }
    >
      <CampoSelect label="Severidade" value={severidade} onChange={setSeveridade}
        opcoes={['BAIXA', 'MEDIA', 'ALTA', 'CRITICA']} />
      <CampoArea label="Descrição da ocorrência" obrigatorio value={descricao}
        onChange={(e) => setDescricao(e.target.value)}
        placeholder="Descreva o que aconteceu durante a viagem" />
    </Modal>
  );
}

/* ============ NOVA RESERVA / DESLOCAMENTO NAO PREVISTO (RF031, RF033) ============ */
/** Converte "2026-08-10 07:30:00" no formato que o campo datetime-local aceita. */
function paraCampoDataHora(valor) {
  if (!valor) return '';
  return String(valor).replace(' ', 'T').slice(0, 16);
}

/**
 * RF012 / RF031 / RF033 - formulário de reserva.
 *
 * Serve para criar e para editar: recebendo `viagem`, carrega os dados dela e
 * grava com PUT; sem ela, cria uma nova com POST.
 */
function NovaViagem({ aberto, aoFechar, aoSalvar, viagem }) {
  const { dados: veiculos } = usarDados(() => get('/veiculos?ativo=1'), [aberto]);
  const { dados: motoristas } = usarDados(() => get('/usuarios?perfil=MOTORISTA&ativo=1'), [aberto]);
  const VAZIO = {
    veiculo_id: '', motorista_id: '', data_saida: '', data_retorno: '', destino: '',
    ponto_embarque: '', itinerario: '', nao_previsto: false, justificativa: ''
  };
  const editando = !!viagem;
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState('');

  /* Ao abrir para edição, o formulário parte dos dados atuais da viagem. */
  useEffect(() => {
    if (!aberto) return;
    setErro('');
    setF(viagem
      ? {
        veiculo_id: String(viagem.veiculo_id ?? ''),
        motorista_id: String(viagem.motorista_id ?? ''),
        data_saida: paraCampoDataHora(viagem.data_saida),
        data_retorno: paraCampoDataHora(viagem.data_retorno),
        destino: viagem.destino ?? '',
        ponto_embarque: viagem.ponto_embarque ?? '',
        itinerario: viagem.itinerario ?? '',
        nao_previsto: !!viagem.nao_previsto,
        justificativa: viagem.justificativa ?? ''
      }
      : VAZIO);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, viagem?.id]);

  async function salvar() {
    setErro('');
    /*
     * RF031 - vazio vira null, e não 0.
     *
     * Number('') é 0, que o banco aceitaria como identificador e recusaria na
     * chave estrangeira — o erro chegaria à tela como falha genérica em vez
     * de significar "a definir".
     */
    const corpo = {
      ...f,
      veiculo_id: Number(f.veiculo_id),
      motorista_id: Number(f.motorista_id) || null
    };
    try {
      if (editando) await put(`/viagens/${viagem.id}`, corpo);
      else await post('/viagens', corpo);
      setF(VAZIO);
      aoSalvar();
    } catch (e) { setErro(e.message); }
  }

  return (
    <Modal
      largo
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={editando ? `Editar viagem nº ${viagem.id}` : 'Nova reserva de veículo'}
      descricao={editando
        ? 'A alteração fica registrada na auditoria e o motorista é avisado.'
        : 'O sistema verifica conflitos de horário do veículo e do motorista.'}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={!f.veiculo_id || !f.data_saida || !f.destino}>
            {editando ? <><Save />Salvar alterações</> : <><QrCode />Reservar</>}
          </Button>
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Linha>
        <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={(v) => setF({ ...f, veiculo_id: v })}
          opcoes={(veiculos || []).map((v) => {
            const impedido = situacaoVeiculo(v, f.data_saida);
            const base = `${v.placa} — ${v.modelo} (${v.capacidade} lug.)`;
            return { valor: v.id, texto: impedido ? `${base} — ${impedido}` : base };
          })} />
        {/*
          * RF031 - o motorista deixou de ser obrigatório.
          *
          * "A definir" é a primeira opção e o valor vazio, de modo que a
          * Coordenação pode reservar o veículo na data e escalar depois.
          * Antes, sem ninguém livre no período, o caminho era escalar um
          * motorista qualquer e trocar na véspera — o que avisa a pessoa
          * errada e ocupa a agenda dela sem necessidade.
          */}
        <CampoSelect label="Motorista" value={f.motorista_id} onChange={(v) => setF({ ...f, motorista_id: v })}
          vazio="A definir — escalar depois"
          opcoes={(motoristas || []).map((m) => {
            const impedido = situacaoMotorista(m, f.data_saida);
            return { valor: m.id, texto: impedido ? `${m.nome} — ${impedido}` : m.nome };
          })} />
      </Linha>

      {!f.motorista_id && (
        <p className="text-xs text-muted-foreground -mt-2">
          Sem motorista definido, a viagem fica reservada e não pode ser iniciada. A Coordenação e a
          Administração são lembradas conforme a data se aproxima.
        </p>
      )}
      <Linha>
        <CampoTexto label="Saída" obrigatorio type="datetime-local" value={f.data_saida}
          onChange={(e) => setF({ ...f, data_saida: e.target.value })} />
        <CampoTexto label="Retorno previsto" type="datetime-local" value={f.data_retorno}
          onChange={(e) => setF({ ...f, data_retorno: e.target.value })} />
      </Linha>
      <CampoLugar label="Destino" obrigatorio value={f.destino} onChange={(e) => setF({ ...f, destino: e.target.value })} />
      <CampoLugar label="Ponto de embarque" value={f.ponto_embarque}
        onChange={(e) => setF({ ...f, ponto_embarque: e.target.value })} />
      <CampoArea label="Itinerário" value={f.itinerario} onChange={(e) => setF({ ...f, itinerario: e.target.value })} />

      <div className="flex items-center gap-2">
        <Checkbox id="nao-previsto" checked={f.nao_previsto} disabled={editando}
          onCheckedChange={(c) => setF({ ...f, nao_previsto: !!c })} />
        <Label htmlFor="nao-previsto" className={editando ? 'opacity-60' : 'cursor-pointer'}>
          Deslocamento não previsto (emergência / imprevisto)
          {editando && <span className="ml-1 text-xs text-muted-foreground">— não muda depois de criada</span>}
        </Label>
      </div>

      {f.nao_previsto && (
        <CampoArea label="Justificativa do deslocamento não previsto" value={f.justificativa}
          onChange={(e) => setF({ ...f, justificativa: e.target.value })} />
      )}
    </Modal>
  );
}
