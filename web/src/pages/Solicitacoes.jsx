/**
 * Solicitações de veículo (RF011 a RF013, RF044 a RF047).
 *
 * Percorre o pedido do registro à decisão: o solicitante informa viagem,
 * passageiros e documentos de apoio; a Coordenação aprova ou recusa com
 * justificativa e agenda a viagem. As regras vigentes — antecedência mínima,
 * horário permitido e lotação — são validadas no envio.
 */
import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  AlignLeft, ArrowLeft, ArrowRight, CalendarDays, CalendarPlus, Check, Clock, Plus,
  RotateCcw, Target, Trash2, UserPlus, Users, X
} from 'lucide-react';

import { get, post, fmtDataHora, situacaoMotorista } from '../api.js';
import { CampoLugar } from '../components/CampoLugar.jsx';
import Anexos, { lerAnexos } from '../components/Anexos.jsx';
import { usarAuth } from '../auth.jsx';
import { rotuloAcao, rotuloStatus } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, BarraFiltros, Bloco, CampoArea, CampoSelect, CampoTexto, Carregando,
  InfoGrade, Linha, Modal, Paginacao, ParDado, Secao, Selo, TabelaSimples, Vazio, usarAtraso, usarDados
} from '../componentes.jsx';

export default function Solicitacoes() {
  const { id } = useParams();
  return id ? <Detalhe id={id} /> : <Lista />;
}

/* Abas de situação. O valor vazio é o "Todas". */
const ABAS = [
  { valor: '', texto: 'Todas' },
  { valor: 'PENDENTE', texto: 'Pendentes' },
  { valor: 'APROVADA', texto: 'Aprovadas' },
  { valor: 'AGENDADA', texto: 'Agendadas' },
  { valor: 'RECUSADA', texto: 'Recusadas' },
  { valor: 'CANCELADA', texto: 'Canceladas' }
];

/* Faixa colorida na lateral do cartão, pela situação da solicitação. */
const FAIXA = {
  PENDENTE: 'border-l-warning',
  APROVADA: 'border-l-success',
  AGENDADA: 'border-l-primary',
  CONCLUIDA: 'border-l-success',
  RECUSADA: 'border-l-destructive',
  CANCELADA: 'border-l-muted-foreground'
};

/* ==================== LISTA ==================== */
const FILTRO_VAZIO = { busca: '', solicitante_id: '', de: '', ate: '' };

function Lista() {
  const { ehGestao } = usarAuth();
  const [aba, setAba] = useState('');
  const [filtro, setFiltro] = useState(FILTRO_VAZIO);
  const [pagina, setPagina] = useState(1);
  /*
   * A ordenação padrão é por data de criação, da mais recente para a mais
   * antiga: a pergunta mais frequente de quem abre esta tela é "o que entrou
   * agora". Ordenar pela data de saída, como era antes, empurra para o topo
   * o que vai acontecer mais longe no tempo, e um pedido registrado hoje
   * para a semana que vem aparece abaixo de outro registrado mês passado
   * para o ano que vem.
   */
  const [ordem, setOrdem] = useState('recentes');
  const [versaoLista, setVersaoLista] = useState(0);

  /*
   * O formulário abre já na chegada quando a URL traz ?nova=1, que é como o
   * atalho do painel encurta o pedido de veículo (RNF003).
   *
   * O parâmetro é lido no valor inicial do estado, e não num efeito depois da
   * montagem: num efeito, a tela apareceria por um instante sem o formulário
   * e ele surgiria em seguida, o que parece defeito. E ele é retirado da URL
   * logo abaixo — se ficasse, recarregar a página depois de enviar reabriria
   * o formulário, e o botão de voltar do navegador faria o mesmo.
   */
  const [parametros, setParametros] = useSearchParams();
  const [nova, setNova] = useState(parametros.get('nova') === '1');

  useEffect(() => {
    if (parametros.get('nova')) {
      parametros.delete('nova');
      setParametros(parametros, { replace: true });
    }
  }, [parametros, setParametros]);

  const [modal, setModal] = useState(null);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  /*
   * O filtro vai ao servidor em vez de recortar a lista no cliente: com
   * paginação, a tela conhece só a página atual, e filtrar aqui daria
   * resultado errado. As contagens das abas vêm da consulta de opções.
   */
  /*
   * A busca espera a digitação parar; os demais filtros valem na hora.
   *
   * Sem isso, cada tecla vira uma consulta: digitar um destino são sete
   * requisições, cada uma varrendo a tabela com LIKE em quatro colunas. Com
   * a base cheia elas se empilham e voltam fora de ordem, e a tela exibe o
   * resultado de uma busca anterior — o que parece defeito do filtro.
   *
   * Selecionar data ou solicitante é uma escolha única, não uma sequência de
   * teclas, e por isso não passa pelo atraso: esperar ali só deixaria a tela
   * lenta sem evitar requisição nenhuma.
   */
  const buscaAtrasada = usarAtraso(filtro.busca);

  const consulta = new URLSearchParams(
    Object.entries({ ...filtro, busca: buscaAtrasada, status: aba, ordem, pagina, por_pagina: 20 })
      .filter(([, v]) => v !== '' && v != null)
  ).toString();

  const { dados, erro, recarregar } = usarDados(
    () => get(`/solicitacoes?${consulta}`), [consulta]);

  /*
   * As contagens das abas são recarregadas quando a lista muda de conteúdo,
   * e não a cada resposta recebida.
   *
   * Antes a dependência era o próprio objeto de dados, que é novo a cada
   * requisição: isso dobrava o número de chamadas ao servidor, porque cada
   * busca disparava também uma consulta de opções, e as duas competiam.
   * O total e a versão bastam — mudaram, as contagens podem ter mudado.
   */
  const { dados: opcoes } = usarDados(
    () => get('/solicitacoes/opcoes'), [dados?.total, versaoLista]);

  const visiveis = dados?.registros ?? [];
  const contar = (status) => (status
    ? opcoes?.contagens?.[status] ?? 0
    : opcoes?.total ?? 0);

  const mudar = (campo) => (valor) => { setFiltro({ ...filtro, [campo]: valor }); setPagina(1); };
  const temFiltro = aba || Object.values(filtro).some(Boolean);

  async function acao(fn, sucesso) {
    setMsg('');
    setFalha('');
    try {
      await fn(); setModal(null); setMsg(sucesso);
      recarregar(); setVersaoLista((v) => v + 1);
    }
    catch (e) { setFalha(e.message); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Solicitações de viagem</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {ehGestao
              ? 'Avalie os pedidos dos solicitantes — aprove para depois agendar a viagem, ou recuse com o motivo.'
              : 'Acompanhe os seus pedidos de veículo e o andamento de cada um.'}
          </p>
        </div>
        <Button onClick={() => setNova(true)}>
          <Plus />
          {ehGestao ? 'Solicitar em nome próprio' : 'Nova solicitação'}
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 nao-imprimir">
        {ABAS.map((a) => {
          const total = contar(a.valor);
          const ativa = aba === a.valor;
          return (
            <button
              key={a.valor || 'todas'}
              type="button"
              onClick={() => { setAba(a.valor); setPagina(1); }}
              className={cn(
                'rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                ativa
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted'
              )}
            >
              {a.texto}
              {!!total && (
                <span className={cn('ml-1.5 text-xs', ativa ? 'opacity-80' : 'opacity-60')}>{total}</span>
              )}
            </button>
          );
        })}
      </div>

      <Secao titulo="Filtros de consulta">
        <BarraFiltros className="mb-0">
          <CampoTexto label="Busca livre" value={filtro.busca}
            onChange={(e) => mudar('busca')(e.target.value)} envolucro="w-72"
            placeholder="Procure pelo número, destino, finalidade ou solicitante" />
          {ehGestao && (
            <CampoSelect label="Solicitante" value={filtro.solicitante_id}
              onChange={mudar('solicitante_id')} envolucro="w-56" placeholder="Todos os solicitantes"
              opcoes={(opcoes?.solicitantes || []).map((u) => ({ valor: u.id, texto: u.nome }))} />
          )}
          <CampoTexto label="Saída de" type="date" value={filtro.de}
            onChange={(e) => mudar('de')(e.target.value)} envolucro="w-40" />
          <CampoTexto label="Saída até" type="date" value={filtro.ate}
            onChange={(e) => mudar('ate')(e.target.value)} envolucro="w-40" />
          <CampoSelect label="Ordenar por" value={ordem} envolucro="w-52"
            onChange={(v) => { setOrdem(v); setPagina(1); }}
            opcoes={[
              { valor: 'recentes', texto: 'Registradas primeiro' },
              { valor: 'antigas', texto: 'Mais antigas primeiro' },
              { valor: 'saida_proxima', texto: 'Saída mais próxima' },
              { valor: 'saida_distante', texto: 'Saída mais distante' }
            ]} />
          {temFiltro && (
            <Button variant="ghost" size="sm" className="self-end"
              onClick={() => { setFiltro(FILTRO_VAZIO); setAba(''); setOrdem('recentes'); setPagina(1); }}>
              <X />Limpar filtros
            </Button>
          )}
          {dados && (
            <p className="self-end pb-2 text-sm text-muted-foreground">
              {dados.total} solicitação{dados.total === 1 ? '' : 'ões'} encontrada{dados.total === 1 ? '' : 's'}
            </p>
          )}
        </BarraFiltros>
      </Secao>

      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      {!dados ? <Carregando linhas={4} /> : visiveis.length === 0 ? (
        <Secao>
          <Vazio>
            {temFiltro ? 'Nenhuma solicitação atende aos filtros.' : 'Nenhuma solicitação cadastrada.'}
          </Vazio>
        </Secao>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {visiveis.map((s) => (
              <CartaoSolicitacao
                key={s.id}
                solicitacao={s}
                ehGestao={ehGestao}
                aoAprovar={() => setModal({ tipo: 'aprovar', s })}
                aoRecusar={() => setModal({ tipo: 'recusar', s })}
                aoAgendar={() => setModal({ tipo: 'agendar', s })}
              />
            ))}
          </div>
          <Paginacao pagina={dados.pagina} paginas={dados.paginas} total={dados.total}
            exibidos={visiveis.length} aoMudar={setPagina} />
        </>
      )}

      <ModalJustificativa
        aberto={modal?.tipo === 'aprovar'}
        titulo={`Aprovar ${modal?.s?.numero || ''}`}
        obrigatorio={false}
        variante="success"
        aoFechar={() => setModal(null)}
        aoConfirmar={(j) => acao(
          () => post(`/solicitacoes/${modal.s.id}/decidir`, { decisao: 'APROVADA', justificativa: j }),
          'Solicitação aprovada. Agora ela pode receber veículo e motorista.')}
      />
      <ModalJustificativa
        aberto={modal?.tipo === 'recusar'}
        titulo={`Recusar ${modal?.s?.numero || ''}`}
        aoFechar={() => setModal(null)}
        aoConfirmar={(j) => acao(
          () => post(`/solicitacoes/${modal.s.id}/decidir`, { decisao: 'RECUSADA', justificativa: j }),
          'Solicitação recusada e o solicitante foi avisado.')}
      />
      {modal?.tipo === 'agendar' && (
        <ModalAgendar
          aberto
          solicitacao={modal.s}
          aoFechar={() => setModal(null)}
          aoSalvar={() => acao(async () => {}, 'Viagem agendada.')}
        />
      )}

      {/*
        * O número da solicitação é anunciado ao voltar para a lista.
        *
        * Antes o modal apenas fechava. Sem confirmação visível, quem enviou
        * não tinha como saber se deu certo — e, em uso real, uma pessoa
        * preencheu tudo de novo e registrou o mesmo pedido duas vezes.
        */}
      <FormNova aberto={nova} aoFechar={() => setNova(false)}
        aoSalvar={(criada) => {
          setNova(false);
          setMsg(`Solicitação ${criada?.numero ?? ''} registrada e enviada para análise.`.replace('  ', ' '));
          recarregar();
        }} />
    </div>
  );
}

/**
 * Cartão de uma solicitação na listagem.
 *
 * Mostra o trajeto, quem pediu, o tamanho do grupo e as datas. Quando está
 * pendente e quem olha é da gestão, traz os botões de decisão; quando já foi
 * decidida, mostra o que aconteceu no lugar deles.
 */
function CartaoSolicitacao({ solicitacao: s, ehGestao, aoAprovar, aoRecusar, aoAgendar }) {
  const pax = s.total_passageiros || s.qtd_passageiros || 0;
  const decidida = ['APROVADA', 'RECUSADA', 'AGENDADA', 'CONCLUIDA', 'CANCELADA'].includes(s.status);

  return (
    <Card className={cn('border-l-4 transition-shadow hover:shadow-md', FAIXA[s.status] || 'border-l-border')}>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link to={`/solicitacoes/${s.id}`} className="text-base font-semibold hover:underline">
              {s.origem ? <>{s.origem} <ArrowRight className="inline h-4 w-4 align-[-2px]" /> </> : null}
              {s.destino}
            </Link>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {s.numero} — solicitado por {s.solicitante_nome}
            </p>
          </div>
          <Selo>{s.status}</Selo>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5 truncate" title={s.finalidade}>
            <Target className="h-4 w-4 shrink-0 opacity-60" />{s.finalidade || 'Sem finalidade informada'}
          </span>
          <span className="flex items-center gap-1.5">
            <Users className="h-4 w-4 shrink-0 opacity-60" />
            {pax} passageiro{pax === 1 ? '' : 's'}
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4 shrink-0 opacity-60" />{fmtDataHora(s.data_saida)}
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-4 w-4 shrink-0 opacity-60" />Pedida em {fmtDataHora(s.criado_em)}
          </span>
        </div>

        {(s.justificativa || s.finalidade) && (
          <p className="flex gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm italic text-muted-foreground">
            <AlignLeft className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />
            <span className="min-w-0">{s.justificativa || s.finalidade}</span>
          </p>
        )}

        {s.status === 'PENDENTE' && ehGestao ? (
          <Acoes>
            <Button variant="success" onClick={aoAprovar}><Check />Aprovar</Button>
            <Button variant="outline" className="text-destructive" onClick={aoRecusar}><X />Recusar</Button>
            <div className="flex-1" />
            <Button asChild size="sm" variant="ghost">
              <Link to={`/solicitacoes/${s.id}`}>Ver detalhes</Link>
            </Button>
          </Acoes>
        ) : (
          <Acoes>
            {decidida && (
              <p className={cn(
                'flex flex-1 items-start gap-2 rounded-md px-3 py-2 text-sm',
                s.status === 'RECUSADA' ? 'bg-destructive/10 text-destructive' : 'bg-success/10 text-success'
              )}>
                {s.status === 'RECUSADA'
                  ? <X className="mt-0.5 h-4 w-4 shrink-0" />
                  : <Check className="mt-0.5 h-4 w-4 shrink-0" />}
                <span className="min-w-0">
                  {rotuloStatus(s.status)}
                  {s.viagem_id ? ` — viagem nº ${s.viagem_id} criada.` : '.'}
                  {s.justificativa_decisao ? ` ${s.justificativa_decisao}` : ''}
                </span>
              </p>
            )}
            {s.status === 'APROVADA' && ehGestao && (
              <Button size="sm" onClick={aoAgendar}><CalendarPlus />Agendar viagem</Button>
            )}
            <Button asChild size="sm" variant="ghost">
              <Link to={`/solicitacoes/${s.id}`}>Ver detalhes</Link>
            </Button>
          </Acoes>
        )}
      </CardContent>
    </Card>
  );
}

/* ==================== NOVA SOLICITACAO (RF044) ==================== */
function FormNova({ aberto, aoFechar, aoSalvar }) {
  const VAZIO = {
    data_saida: '', data_retorno: '', origem: 'Campus Paricarana - UFRR',
    destino: '', finalidade: '', justificativa: ''
  };
  const [f, setF] = useState(VAZIO);
  /* O componente Anexos devolve o JSON pronto para gravar, ou null. */
  const [anexos, setAnexos] = useState(null);
  const [pax, setPax] = useState([{ nome: '', cpf: '', telefone: '', email: '' }]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const { dados: frequentes } = usarDados(() => get('/passageiros-frequentes'), [aberto]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setPaxCampo = (i, k, v) => setPax(pax.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  async function salvar() {
    setErro('');
    setOcupado(true);
    try {
      const lista = pax.filter((p) => p.nome.trim());
      if (!lista.length) throw new Error('Informe ao menos um passageiro');
      const criada = await post('/solicitacoes', { ...f, passageiros: lista, anexo: anexos });
      setF(VAZIO);
      setAnexos(null);
      setPax([{ nome: '', cpf: '', telefone: '', email: '' }]);
      aoSalvar(criada);
    } catch (e) { setErro(e.message); }
    finally { setOcupado(false); }
  }

  return (
    <Modal
      largo
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Nova solicitação de veículo"
      descricao="As regras vigentes exigem antecedência mínima e horário permitido de saída. O sistema valida automaticamente ao enviar."
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={ocupado}>{ocupado ? 'Enviando...' : 'Enviar solicitação'}</Button>
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

      <Bloco titulo="Dados da viagem">
        <Linha>
          <CampoTexto label="Data e hora de saída" obrigatorio type="datetime-local" value={f.data_saida} onChange={set('data_saida')} />
          <CampoTexto label="Data e hora de retorno" type="datetime-local" value={f.data_retorno} onChange={set('data_retorno')} />
        </Linha>
        <Linha>
          <CampoLugar label="Origem" value={f.origem} onChange={set('origem')} />
          <CampoLugar label="Destino" obrigatorio value={f.destino} onChange={set('destino')}
            placeholder="Ex.: Campus Cauamé"
            ajuda="Escreva e escolha da lista, ou digite o local à mão se ele não aparecer" />
        </Linha>
        <CampoTexto label="Finalidade" value={f.finalidade} onChange={set('finalidade')}
          placeholder="Ex.: Atividade acadêmica, reunião institucional..." />
        <CampoArea label="Justificativa" value={f.justificativa} onChange={set('justificativa')}
          placeholder="Explique a necessidade da viagem" />
      </Bloco>

      {/* RF044 - documentos que embasam o pedido: ofício, convite, programação. */}
      <Bloco titulo="Documentos de apoio">
        <Anexos valor={anexos} aoMudar={setAnexos} label="Anexos da solicitação"
          ajuda="Anexe o ofício, convite ou programação que justifica a viagem. Imagens e PDF, até 1 MB cada." />
      </Bloco>

      <Bloco titulo={`Passageiros (${pax.filter((p) => p.nome).length})`}>
        {frequentes?.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-medium">Adicionar passageiro frequente</p>
            <Acoes>
              {frequentes.map((p) => (
                <Button key={p.id} type="button" size="sm" variant="secondary"
                  onClick={() => setPax([
                    ...pax.filter((x) => x.nome),
                    { nome: p.nome, cpf: p.cpf || '', telefone: p.telefone || '', email: p.email || '' }
                  ])}>
                  <UserPlus />{p.nome}
                </Button>
              ))}
            </Acoes>
          </div>
        )}

        {pax.map((p, i) => (
          <Linha key={i} cols={4} className="rounded-md border border-dashed p-3">
            <CampoTexto label={`Nome completo ${i + 1}`} value={p.nome} onChange={(e) => setPaxCampo(i, 'nome', e.target.value)} />
            <CampoTexto label="CPF" mascara="cpf" value={p.cpf} onChange={(e) => setPaxCampo(i, 'cpf', e.target.value)}
              placeholder="000.000.000-00" ajuda="Usado na confirmação por QR Code" />
            <CampoTexto label="Telefone" mascara="telefone" value={p.telefone} onChange={(e) => setPaxCampo(i, 'telefone', e.target.value)} />
            <CampoTexto label="E-mail" type="email" value={p.email} onChange={(e) => setPaxCampo(i, 'email', e.target.value)} />
          </Linha>
        ))}

        <Acoes>
          <Button type="button" size="sm" variant="outline"
            onClick={() => setPax([...pax, { nome: '', cpf: '', telefone: '', email: '' }])}>
            <Plus />Adicionar passageiro
          </Button>
          {pax.length > 1 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setPax(pax.slice(0, -1))}>
              <Trash2 />Remover último
            </Button>
          )}
        </Acoes>
      </Bloco>
    </Modal>
  );
}

/* ==================== DETALHE (RF045, RF013, RF031) ==================== */
function Detalhe({ id }) {
  const { ehGestao, ehAdmin } = usarAuth();
  const navegar = useNavigate();
  const { dados: s, erro, recarregar } = usarDados(() => get(`/solicitacoes/${id}`), [id]);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');
  const [modal, setModal] = useState(null);

  if (erro) return <Aviso tipo="destructive">{erro}</Aviso>;
  if (!s) return <Carregando linhas={6} />;

  async function acao(fn) {
    setMsg('');
    setFalha('');
    try { await fn(); setModal(null); recarregar(); }
    catch (e) { setFalha(e.message); }
  }

  return (
    <div className="space-y-4">
      <Acoes className="nao-imprimir">
        <Button variant="outline" onClick={() => navegar('/solicitacoes')}><ArrowLeft />Voltar</Button>
        <div className="flex-1" />
        {s.status === 'PENDENTE' && ehGestao && (
          <>
            <Button variant="success" onClick={() => setModal('aprovar')}><Check />Aprovar</Button>
            <Button variant="destructive" onClick={() => setModal('recusar')}><X />Recusar</Button>
          </>
        )}
        {s.status === 'APROVADA' && ehGestao && (
          <Button onClick={() => setModal('agendar')}><CalendarPlus />Agendar viagem</Button>
        )}
        {['PENDENTE', 'APROVADA', 'AGENDADA'].includes(s.status) && (
          <Button variant="outline" onClick={() => setModal('cancelar')}>Cancelar solicitação</Button>
        )}
        {ehAdmin && ['APROVADA', 'RECUSADA'].includes(s.status) && (
          <Button variant="secondary" onClick={() => setModal('reverter')}><RotateCcw />Reverter decisão</Button>
        )}
      </Acoes>

      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      <Secao titulo={`Solicitação ${s.numero}`} acoes={<Selo>{s.status}</Selo>}>
        <InfoGrade>
          <ParDado label="Solicitante">
            {s.solicitante_nome}
            <p className="text-xs text-muted-foreground">{s.solicitante_email}</p>
          </ParDado>
          <ParDado label="Saída">{fmtDataHora(s.data_saida)}</ParDado>
          <ParDado label="Retorno previsto">{fmtDataHora(s.data_retorno)}</ParDado>
          <ParDado label="Origem">{s.origem}</ParDado>
          <ParDado label="Destino">{s.destino}</ParDado>
          <ParDado label="Finalidade">{s.finalidade}</ParDado>
          <ParDado label="Passageiros">{s.qtd_passageiros}</ParDado>
          <ParDado label="Registrada em">{fmtDataHora(s.criado_em)}</ParDado>
        </InfoGrade>

        {s.justificativa && (
          <div className="mt-4">
            <ParDado label="Justificativa">{s.justificativa}</ParDado>
          </div>
        )}

        {/*
          * RF044 - documentos enviados com o pedido.
          *
          * Somente leitura: a solicitação já foi registrada, e a Coordenação
          * consulta os anexos para decidir. A troca de documento é feita na
          * edição, enquanto o pedido está pendente.
          */}
        {lerAnexos(s.anexo).length > 0 && (
          <div className="mt-4">
            <Anexos valor={s.anexo} somenteLeitura label="Documentos de apoio" />
          </div>
        )}

        {s.justificativa_decisao && (
          <Aviso tipo="info" className="mt-4">
            <strong>Parecer da coordenação</strong> ({s.decisor_nome} em {fmtDataHora(s.decidido_em)}):{' '}
            {s.justificativa_decisao}
          </Aviso>
        )}
      </Secao>

      {s.viagem && (
        <Secao titulo="Viagem vinculada" acoes={<Selo>{s.viagem.status}</Selo>}>
          <InfoGrade>
            <ParDado label="Veículo">{s.viagem.placa} — {s.viagem.modelo}</ParDado>
            <ParDado label="Motorista">{s.viagem.motorista_nome}</ParDado>
            <ParDado label="Ponto de embarque">{s.viagem.ponto_embarque}</ParDado>
            <ParDado label="KM percorrida">
              {s.viagem.km_final ? `${s.viagem.km_final - s.viagem.km_inicial} km` : '-'}
            </ParDado>
          </InfoGrade>
          <Button asChild size="sm" variant="outline" className="mt-4">
            <Link to="/viagens">Abrir na agenda de viagens</Link>
          </Button>
        </Secao>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Secao titulo="Passageiros" contador={s.passageiros.length}>
          <TabelaSimples
            colunas={['Nome', 'CPF', 'Contato', 'Presença']}
            dados={s.passageiros}
            renderLinha={(p) => (
              <TableRow key={p.id}>
                <TableCell>
                  {p.nome}
                  {p.necessidades && <p className="text-xs text-destructive">{p.necessidades}</p>}
                </TableCell>
                <TableCell>{p.cpf || '-'}</TableCell>
                <TableCell>{p.telefone || p.email || '-'}</TableCell>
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
        </Secao>

        <Secao titulo="Histórico de alterações" contador={s.historico.length}>
          <ul className="divide-y">
            {s.historico.map((h) => (
              <li key={h.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:gap-3">
                <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDataHora(h.criado_em)}</span>
                <div className="min-w-0 flex-1 text-sm">
                  <span className="font-semibold">{rotuloAcao(h.acao)}</span>
                  {h.usuario ? ` — ${h.usuario}` : ''}
                  {h.detalhes && <p className="text-xs text-muted-foreground">{h.detalhes}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Secao>
      </div>

      <ModalJustificativa aberto={modal === 'aprovar'} titulo="Aprovar solicitação" obrigatorio={false}
        aoFechar={() => setModal(null)} variante="success"
        aoConfirmar={(j) => acao(() => post(`/solicitacoes/${id}/decidir`, { decisao: 'APROVADA', justificativa: j }))} />
      <ModalJustificativa aberto={modal === 'recusar'} titulo="Recusar solicitação"
        aoFechar={() => setModal(null)}
        aoConfirmar={(j) => acao(() => post(`/solicitacoes/${id}/decidir`, { decisao: 'RECUSADA', justificativa: j }))} />
      <ModalJustificativa aberto={modal === 'cancelar'} titulo="Cancelar solicitação"
        aoFechar={() => setModal(null)}
        aoConfirmar={(j) => acao(() => post(`/solicitacoes/${id}/cancelar`, { justificativa: j }))} />
      <ModalJustificativa aberto={modal === 'reverter'} titulo="Reverter decisão (Administrador)"
        aoFechar={() => setModal(null)}
        aoConfirmar={(j) => acao(() => post(`/reverter/solicitacao/${id}`, { justificativa: j }))} />
      <ModalAgendar aberto={modal === 'agendar'} solicitacao={s} aoFechar={() => setModal(null)}
        aoSalvar={() => { setModal(null); setMsg('Viagem agendada com sucesso.'); recarregar(); }} />
    </div>
  );
}

export function ModalJustificativa({ aberto, titulo, aoFechar, aoConfirmar, obrigatorio = true, variante = 'destructive' }) {
  const [j, setJ] = useState('');
  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={titulo}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Voltar</Button>
          <Button variant={variante} disabled={obrigatorio && !j.trim()}
            onClick={() => { aoConfirmar(j); setJ(''); }}>Confirmar</Button>
        </>
      }
    >
      <CampoArea
        label={`Justificativa ${obrigatorio ? '(obrigatória)' : '(opcional)'}`}
        value={j}
        onChange={(e) => setJ(e.target.value)}
        placeholder="Descreva o motivo da decisão"
      />
    </Modal>
  );
}

function ModalAgendar({ aberto, solicitacao, aoFechar, aoSalvar }) {
  const { dados: veiculos } = usarDados(() => get('/veiculos?situacao=DISPONIVEL'), [aberto]);
  const { dados: motoristas } = usarDados(() => get('/usuarios?perfil=MOTORISTA&ativo=1'), [aberto]);
  const [f, setF] = useState({ veiculo_id: '', motorista_id: '', itinerario: '', ponto_embarque: '' });
  const [erro, setErro] = useState('');

  async function salvar() {
    setErro('');
    try {
      await post('/viagens', {
        solicitacao_id: solicitacao.id,
        veiculo_id: Number(f.veiculo_id),
        motorista_id: Number(f.motorista_id),
        data_saida: solicitacao.data_saida,
        data_retorno: solicitacao.data_retorno,
        destino: solicitacao.destino,
        itinerario: f.itinerario,
        ponto_embarque: f.ponto_embarque
      });
      aoSalvar();
    } catch (e) { setErro(e.message); }
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Agendar viagem"
      descricao={`Saída em ${fmtDataHora(solicitacao.data_saida)} para ${solicitacao.destino} com ${solicitacao.qtd_passageiros} passageiro(s). O sistema verifica conflitos de horário e lotação.`}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={!f.veiculo_id || !f.motorista_id}>Agendar</Button>
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={(v) => setF({ ...f, veiculo_id: v })}
        opcoes={(veiculos || []).map((v) => ({ valor: v.id, texto: `${v.placa} — ${v.modelo} (${v.capacidade} lugares)` }))} />
      <CampoSelect label="Motorista" obrigatorio value={f.motorista_id} onChange={(v) => setF({ ...f, motorista_id: v })}
        opcoes={(motoristas || []).map((m) => {
          const impedido = situacaoMotorista(m, solicitacao.data_saida);
          return {
            valor: m.id,
            texto: impedido ? `${m.nome} — ${impedido}` : `${m.nome} — CNH ${m.categoria_cnh}`
          };
        })} />
      <CampoLugar label="Ponto de embarque" value={f.ponto_embarque}
        onChange={(e) => setF({ ...f, ponto_embarque: e.target.value })} placeholder="Ex.: Portaria principal" />
      <CampoArea label="Itinerário" value={f.itinerario} onChange={(e) => setF({ ...f, itinerario: e.target.value })}
        placeholder="Ex.: Campus Paricarana -> BR-174 -> destino -> retorno" />
    </Modal>
  );
}
