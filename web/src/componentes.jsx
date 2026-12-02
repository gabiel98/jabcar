/**
 * Biblioteca de componentes da interface do JabCar.
 *
 * Reúne os elementos repetidos em todas as telas — campos de formulário,
 * tabelas, seções, selos, avisos e o gancho de carregamento de dados — para
 * que as páginas tratem do que é próprio de cada uma. Os componentes de
 * components/ui vêm da biblioteca shadcn/ui; estes são a camada do projeto
 * sobre eles, com os rótulos e o comportamento que o sistema espera.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft,
  ChevronsRight, ChevronsUpDown, ChevronUp, Info, TriangleAlert, X, Loader2, Inbox
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { rotulo } from './api.js';
import { STATUS, rotuloStatus } from './rotulos.js';
import { MASCARAS, EXEMPLOS } from './mascaras.js';
import LogoJabCar from './components/LogoJabCar.jsx';

/* ============================================================
   Blocos de layout
   ============================================================ */

export function Secao({ titulo, descricao, contador, acoes, className, children }) {
  return (
    <Card className={className}>
      {(titulo || acoes) && (
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-4">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              {titulo}
              {contador !== undefined && contador !== null && (
                <Badge variant="info" className="font-mono">{contador}</Badge>
              )}
            </CardTitle>
            {descricao && <CardDescription className="mt-1">{descricao}</CardDescription>}
          </div>
          {acoes && <div className="flex flex-wrap items-center gap-2 nao-imprimir">{acoes}</div>}
        </CardHeader>
      )}
      <CardContent className={cn(titulo || acoes ? 'pt-0' : 'pt-6')}>{children}</CardContent>
    </Card>
  );
}

const CORES_METRICA = {
  azul: 'border-l-primary text-primary',
  verde: 'border-l-success text-success',
  amarelo: 'border-l-warning text-warning',
  vermelho: 'border-l-destructive text-destructive',
  roxo: 'border-l-teal-600 text-teal-700 dark:text-teal-400',
  cinza: 'border-l-muted-foreground text-muted-foreground'
};

export function Metrica({ titulo, valor, cor = 'azul', icone: Icone }) {
  return (
    <Card className={cn('border-l-4', CORES_METRICA[cor]?.split(' ')[0])}>
      <CardContent className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className={cn('text-2xl font-bold leading-tight', CORES_METRICA[cor]?.split(' ').slice(1).join(' '))}>
            {valor}
          </p>
          <p className="mt-0.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{titulo}</p>
        </div>
        {Icone && <Icone className="h-8 w-8 shrink-0 opacity-20" />}
      </CardContent>
    </Card>
  );
}

export function Grade({ cols = 2, className, children }) {
  const mapa = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-2 lg:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4'
  };
  return <div className={cn('grid grid-cols-1 gap-4', mapa[cols], className)}>{children}</div>;
}

export function BarraFiltros({ className, children }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-end gap-3 nao-imprimir', className)}>{children}</div>
  );
}

export function Acoes({ className, children }) {
  return <div className={cn('flex flex-wrap items-center gap-2', className)}>{children}</div>;
}

export function Linha({ cols = 2, className, children }) {
  const mapa = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' };
  return <div className={cn('grid grid-cols-1 gap-3', mapa[cols], className)}>{children}</div>;
}

export function Bloco({ titulo, className, children }) {
  return (
    <fieldset className={cn('rounded-lg border p-4', className)}>
      {titulo && <legend className="px-1.5 text-sm font-semibold text-primary">{titulo}</legend>}
      <div className="space-y-3">{children}</div>
    </fieldset>
  );
}

export function ParDado({ label, children, className }) {
  return (
    <div className={className}>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-sm">{children ?? '-'}</div>
    </div>
  );
}

export function InfoGrade({ children, className }) {
  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4', className)}>
      {children}
    </div>
  );
}

/* ============================================================
   Avisos e estados
   ============================================================ */

const ICONES_AVISO = {
  info: Info,
  destructive: AlertCircle,
  success: CheckCircle2,
  warning: TriangleAlert
};

export function Aviso({ tipo = 'info', children, aoFechar, className }) {
  if (!children) return null;
  const Icone = ICONES_AVISO[tipo] || Info;
  return (
    <Alert variant={tipo} className={cn('mb-4', className)}>
      <Icone />
      <AlertDescription className="flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1">{children}</span>
        {aoFechar && (
          <button type="button" onClick={aoFechar} aria-label="Fechar aviso" className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        )}
      </AlertDescription>
    </Alert>
  );
}

export function Carregando({ linhas = 4 }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true" aria-live="polite">
      {Array.from({ length: linhas }).map((_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function CarregandoTela({ texto = 'Carregando...' }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-muted-foreground">
      <LogoJabCar className="h-20 w-20 animate-pulse text-primary" titulo="JabCar" />
      <div className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        <p className="text-sm">{texto}</p>
      </div>
    </div>
  );
}

export function Vazio({ children = 'Nenhum registro encontrado' }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
      <Inbox className="h-8 w-8 opacity-40" />
      <p>{children}</p>
    </div>
  );
}

/* ============================================================
   Selo de status
   ============================================================ */

const VARIANTE_SELO = {
  pendente: 'warning', agendada: 'warning', em_recurso: 'warning', aguardando: 'warning', medio: 'warning',
  media: 'warning', reservado: 'warning',
  aprovada: 'success', disponivel: 'success', concluida: 'success', paga: 'success', ativo: 'success',
  ativa: 'success', confirmada: 'success', habilitada: 'success', baixo: 'success',
  recusada: 'destructive', cancelada: 'destructive', inativo: 'destructive', inativa: 'destructive',
  alto: 'destructive', alta: 'destructive', critica: 'destructive', vencida: 'destructive', desativada: 'destructive',
  em_andamento: 'info', manutencao: 'info', em_uso: 'info', expirada: 'secondary', baixa: 'secondary'
};

export function Selo({ children, tipo, className }) {
  const base = tipo ?? (typeof children === 'string' ? children : '');
  const chave = String(base).toLowerCase().replaceAll(' ', '_');
  return (
    <Badge variant={VARIANTE_SELO[chave] || 'muted'} className={cn('whitespace-nowrap', className)}>
      {typeof children === 'string' ? rotuloStatus(children) : children}
    </Badge>
  );
}

/* ============================================================
   Tabela
   ============================================================ */

/**
 * Extrai o valor que a coluna usa para ordenar.
 * O campo pode ser o nome de uma propriedade ou uma função sobre a linha.
 */
function valorDaColuna(linha, campo) {
  return typeof campo === 'function' ? campo(linha) : linha?.[campo];
}

/** Texto é comparado ignorando acento e maiúscula; vazio vai sempre para o fim. */
function compararValores(a, b, tipo) {
  const vazioA = a === null || a === undefined || a === '';
  const vazioB = b === null || b === undefined || b === '';
  if (vazioA && vazioB) return 0;
  if (vazioA) return 1;
  if (vazioB) return -1;

  if (tipo === 'numero') return Number(a) - Number(b);
  if (tipo === 'data') {
    const da = new Date(String(a).replace(' ', 'T')).getTime();
    const db = new Date(String(b).replace(' ', 'T')).getTime();
    if (!Number.isNaN(da) && !Number.isNaN(db)) return da - db;
  }
  return String(a).localeCompare(String(b), 'pt-BR', { sensitivity: 'base', numeric: true });
}

/**
 * Tabela de listagem.
 *
 * Cada item de `colunas` pode ser um texto simples (coluna comum) ou um objeto
 * { texto, campo, tipo }. Quando tem campo, o cabeçalho vira botão e ordena a
 * listagem: o primeiro clique ordena crescente e o seguinte inverte.
 * O tipo aceita 'texto' (padrão), 'numero' e 'data'.
 */
export function TabelaSimples({ colunas, dados = [], vazio, renderLinha, ordemInicial }) {
  const [ordem, setOrdem] = useState(ordemInicial ?? null);

  const cols = colunas.map((c) => (c && typeof c === 'object' ? c : { texto: c }));

  const lista = useMemo(() => {
    if (!ordem) return dados;
    const col = cols.find((c) => c.campo && (c.campo === ordem.campo || c.texto === ordem.campo));
    if (!col) return dados;
    const sinal = ordem.direcao === 'desc' ? -1 : 1;
    return [...dados].sort((x, y) =>
      sinal * compararValores(valorDaColuna(x, col.campo), valorDaColuna(y, col.campo), col.tipo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, ordem]);

  if (!dados.length) return <Vazio>{vazio}</Vazio>;

  const alternar = (col) => {
    const chave = col.texto;
    setOrdem((o) =>
      o && o.campo === chave
        ? { campo: chave, direcao: o.direcao === 'asc' ? 'desc' : 'asc' }
        : { campo: chave, direcao: 'asc' });
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {cols.map((c, i) => {
            if (!c.campo) return <TableHead key={i}>{c.texto}</TableHead>;
            const ativa = ordem?.campo === c.texto;
            const Icone = !ativa ? ChevronsUpDown : ordem.direcao === 'asc' ? ChevronUp : ChevronDown;
            return (
              /*
               * O aria-sort fica no cabeçalho, não no botão.
               *
               * Ele estava no <button> e a auditoria do RNF010 apontou:
               * aria-sort só é válido em columnheader ou rowheader, papéis
               * que o <th> tem e o <button> não. Num leitor de tela, o
               * atributo fora de lugar é ignorado — a coluna ordenada
               * deixava de ser anunciada como tal, que é justamente a
               * informação que ele existe para dar.
               */
              <TableHead
                key={i}
                className="p-0"
                aria-sort={ativa ? (ordem.direcao === 'asc' ? 'ascending' : 'descending') : 'none'}
              >
                <button
                  type="button"
                  onClick={() => alternar(c)}
                  title={`Ordenar por ${c.texto}`}
                  className={cn(
                    'flex h-10 w-full items-center gap-1 px-3 text-left text-xs font-semibold',
                    'uppercase tracking-wide transition-colors hover:text-foreground',
                    ativa ? 'text-primary' : 'text-muted-foreground'
                  )}
                >
                  {c.texto}
                  <Icone className={cn('h-3.5 w-3.5 shrink-0', ativa ? 'opacity-100' : 'opacity-40')} />
                </button>
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      <TableBody>{lista.map(renderLinha)}</TableBody>
    </Table>
  );
}

export { TableRow as Linhas, TableCell as Celula };

/* ============================================================
   Campos de formulário
   ============================================================ */

export function Envolucro({ label, ajuda, obrigatorio, htmlFor, className, children }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <Label htmlFor={htmlFor}>
          {label}
          {obrigatorio && <span className="ml-0.5 text-destructive">*</span>}
        </Label>
      )}
      {children}
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
    </div>
  );
}

/**
 * Campo de texto, com máscara opcional de documento.
 *
 * Informada a prop `mascara` ("cpf", "telefone", "placa", "cnpj" ou "cnh"),
 * o valor é formatado a cada tecla e o exemplo do formato aparece como
 * texto de fundo. A tela que usa não precisa saber como cada documento se
 * escreve — declara o tipo e o resto vem pronto.
 *
 * O que sai no onChange é o texto já mascarado, que é o que fica no estado
 * e o que vai para a API. O servidor aceita com ou sem pontuação e grava na
 * forma que lhe convém, então a tela não precisa limpar nada antes.
 */
export function CampoTexto({
  label, ajuda, obrigatorio, className, envolucro, mascara, onChange, value, ...props
}) {
  const id = useId();
  const formatar = mascara ? MASCARAS[mascara] : null;

  const aoDigitar = (evento) => {
    if (!formatar) return onChange?.(evento);
    /*
     * O evento é repassado com o valor já formatado em vez de um valor
     * solto: quem usa o campo continua lendo e.target.value, como em
     * qualquer input, e não precisa saber que há máscara no caminho.
     */
    const formatado = formatar(evento.target.value);
    onChange?.({ ...evento, target: { ...evento.target, value: formatado } });
  };

  return (
    <Envolucro label={label} ajuda={ajuda} obrigatorio={obrigatorio} htmlFor={id} className={envolucro}>
      <Input
        id={id}
        className={className}
        value={formatar && value !== undefined ? formatar(value) : value}
        onChange={aoDigitar}
        placeholder={props.placeholder ?? (mascara ? EXEMPLOS[mascara] : undefined)}
        inputMode={mascara && mascara !== 'placa' ? 'numeric' : undefined}
        {...props}
      />
    </Envolucro>
  );
}

export function CampoArea({ label, ajuda, obrigatorio, className, envolucro, ...props }) {
  const id = useId();
  return (
    <Envolucro label={label} ajuda={ajuda} obrigatorio={obrigatorio} htmlFor={id} className={envolucro}>
      <Textarea id={id} className={className} {...props} />
    </Envolucro>
  );
}

const VALOR_VAZIO = '__vazio__';

/**
 * Campo de seleção baseado no Select do shadcn/ui (Radix).
 * `opções` aceita strings ou objetos { valor, texto }.
 * `onChange` recebe diretamente o valor selecionado (string), não um evento.
 */
export function CampoSelect({
  label, ajuda, obrigatorio, value, onChange, opcoes = [],
  placeholder = 'Selecione...', vazio, disabled, className, envolucro
}) {
  const id = useId();
  /*
   * A opção informada só pelo código usa a mesma tradução dos selos.
   *
   * Sem isso a lista mostrava "Manutencao" enquanto a tabela, ao lado,
   * mostrava "Manutenção": o mesmo estado aparecia escrito de dois jeitos na
   * mesma tela. Códigos fora da tabela de rótulos continuam no formato legível
   * genérico, que atende os grupos de cadastro auxiliar.
   */
  const lista = opcoes.map((o) => (
    typeof o === 'object' ? o : { valor: o, texto: STATUS[o] ?? rotulo(o) }));
  return (
    <Envolucro label={label} ajuda={ajuda} obrigatorio={obrigatorio} htmlFor={id} className={envolucro}>
      <Select
        value={value === '' || value === null || value === undefined ? VALOR_VAZIO : String(value)}
        onValueChange={(v) => onChange?.(v === VALOR_VAZIO ? '' : v)}
        disabled={disabled}
      >
        <SelectTrigger id={id} className={className}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {vazio && <SelectItem value={VALOR_VAZIO}>{vazio}</SelectItem>}
          {lista.map((o) => (
            <SelectItem key={String(o.valor)} value={String(o.valor)}>{o.texto}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Envolucro>
  );
}

/* ============================================================
   Modal
   ============================================================ */

export function Modal({ aberto, aoFechar, titulo, descricao, largo, rodape, children }) {
  return (
    <Dialog open={!!aberto} onOpenChange={(v) => !v && aoFechar?.()}>
      <DialogContent className={largo ? 'max-w-3xl' : 'max-w-lg'}>
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descricao && <DialogDescription>{descricao}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        {rodape && <DialogFooter>{rodape}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================
   Gráfico de barras (sem dependência externa)
   ============================================================ */

export function Barras({ dados = [], formatar = (v) => v }) {
  if (!dados.length) return <Vazio>Sem dados no período</Vazio>;
  const max = Math.max(1, ...dados.map((d) => Number(d.valor) || 0));
  return (
    <div className="space-y-2.5">
      {dados.map((d, i) => (
        <div key={i} className="grid grid-cols-1 items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(110px,190px)_1fr_auto]">
          <span className="truncate text-sm" title={d.rotulo}>{d.rotulo}</span>
          <div className="h-5 overflow-hidden rounded bg-muted">
            <div
              className="h-full rounded bg-gradient-to-r from-primary to-primary/70"
              style={{ width: `${Math.max(1, (Number(d.valor) / max) * 100)}%` }}
            />
          </div>
          <span className="text-sm font-semibold tabular-nums">{formatar(d.valor)}</span>
        </div>
      ))}
    </div>
  );
}

/* ============================================================
   Calendário mensal
   ============================================================ */

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
               'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const soData = (v) => String(v || '').slice(0, 10);
const chaveDoDia = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Grade do mês com os itens distribuídos pelo dia.
 *
 * Cada item precisa de uma data (`campoData`) e é desenhado por `renderItem`.
 * A grade sempre mostra seis semanas completas, para a altura não pular quando
 * o mês muda. Os dias de outro mês aparecem apagados.
 */
export function Calendario({
  itens = [], campoData = 'data', renderItem, aoClicarDia,
  mesInicial, legenda, vazio = 'Nenhum compromisso neste mês.'
}) {
  const [refer, setRefer] = useState(() => {
    const base = mesInicial ? new Date(`${soData(mesInicial)}T12:00:00`) : new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  const hoje = chaveDoDia(new Date());

  const porDia = useMemo(() => {
    const mapa = {};
    for (const item of itens) {
      const dia = soData(item?.[campoData]);
      if (!dia) continue;
      (mapa[dia] ||= []).push(item);
    }
    return mapa;
  }, [itens, campoData]);

  /* A grade começa no domingo da semana em que o mês cai. */
  const primeiro = new Date(refer.getFullYear(), refer.getMonth(), 1);
  const inicio = new Date(primeiro);
  inicio.setDate(1 - primeiro.getDay());
  const celulas = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(inicio);
    d.setDate(inicio.getDate() + i);
    return d;
  });

  const noMes = itens.filter((i) => soData(i?.[campoData]).startsWith(
    `${refer.getFullYear()}-${String(refer.getMonth() + 1).padStart(2, '0')}`)).length;

  const mover = (n) => setRefer(new Date(refer.getFullYear(), refer.getMonth() + n, 1));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => mover(-1)} aria-label="Mês anterior">
            <ChevronLeft />
          </Button>
          <Button size="sm" variant="outline" onClick={() => mover(1)} aria-label="Próximo mês">
            <ChevronRight />
          </Button>
          <p className="ml-2 text-base font-semibold">
            <span className="capitalize">{MESES[refer.getMonth()]}</span> de {refer.getFullYear()}
          </p>
          <Badge variant="info" className="ml-1 font-mono">{noMes}</Badge>
        </div>
        <div className="flex items-center gap-2">
          {legenda}
          <Button size="sm" variant="ghost"
            onClick={() => { const h = new Date(); setRefer(new Date(h.getFullYear(), h.getMonth(), 1)); }}>
            Hoje
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border">
        <div className="grid grid-cols-7 border-b bg-muted/50">
          {DIAS_SEMANA.map((d) => (
            <div key={d} className="px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {celulas.map((d, i) => {
            const chave = chaveDoDia(d);
            const doMes = d.getMonth() === refer.getMonth();
            const eHoje = chave === hoje;
            const doDia = porDia[chave] || [];
            return (
              <div
                key={chave}
                onClick={() => aoClicarDia?.(chave, doDia)}
                className={cn(
                  'min-h-[104px] border-b border-r p-1.5 align-top',
                  i % 7 === 6 && 'border-r-0',
                  i >= 35 && 'border-b-0',
                  !doMes && 'bg-muted/30',
                  aoClicarDia && 'cursor-pointer hover:bg-muted/50'
                )}
              >
                <span className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded-full text-xs',
                  eHoje && 'bg-primary font-semibold text-primary-foreground',
                  !doMes && 'text-muted-foreground/60'
                )}>
                  {d.getDate()}
                </span>
                <div className="mt-1 space-y-1">
                  {doDia.map((item, j) => <div key={j}>{renderItem(item)}</div>)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {noMes === 0 && <p className="text-center text-sm text-muted-foreground">{vazio}</p>}
    </div>
  );
}

/* ============================================================
   Paginação
   ============================================================ */

/**
 * Navegação entre páginas de uma listagem.
 *
 * Recebe a página atual, o total de páginas e o total de registros,
 * e devolve a nova página pelo aoMudar.
 */
export function Paginacao({ pagina = 1, paginas = 1, total = 0, exibidos = 0, aoMudar }) {
  if (!total) return null;
  const primeira = pagina <= 1;
  const ultima = pagina >= paginas;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
      <p className="text-xs text-muted-foreground">
        {paginas > 1
          ? `Página ${pagina} de ${paginas} — ${exibidos} de ${total} registros`
          : `${total} registro${total > 1 ? 's' : ''}`}
      </p>
      {paginas > 1 && (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" disabled={primeira} onClick={() => aoMudar(1)}
            aria-label="Primeira página">
            <ChevronsLeft />
          </Button>
          <Button size="sm" variant="outline" disabled={primeira} onClick={() => aoMudar(pagina - 1)}>
            <ChevronLeft />Anterior
          </Button>
          <Button size="sm" variant="outline" disabled={ultima} onClick={() => aoMudar(pagina + 1)}>
            Próxima<ChevronRight />
          </Button>
          <Button size="sm" variant="outline" disabled={ultima} onClick={() => aoMudar(paginas)}
            aria-label="Última página">
            <ChevronsRight />
          </Button>
        </div>
      )}
    </div>
  );
}

/* ============================================================
   Hook de carregamento
   ============================================================ */

/*
 * O ESLint não reconhece este nome como hook.
 *
 * A convenção do React é que hook comece por "use", e a regra que verifica
 * a ordem das chamadas se apoia nisso para saber o que inspecionar. Este
 * projeto nomeia tudo em português, e renomear só estas três funções —
 * usarAuth, usarTema e usarDados, esta última em uso em quinze telas —
 * criaria a única exceção em inglês de toda a base.
 *
 * A dispensa é pontual: a regra continua valendo para os componentes, onde
 * de fato pega chamada de hook dentro de condição ou de laço.
 */
/* eslint-disable react-hooks/rules-of-hooks */
/**
 * Atrasa o valor até a digitação parar.
 *
 * Existe porque cada tecla, sem isso, vira uma consulta ao servidor. Numa
 * base pequena a diferença não aparece; com alguns milhares de registros e
 * uma busca que usa LIKE em quatro colunas, as consultas se empilham e as
 * respostas voltam fora de ordem — a tela passa a exibir o resultado de uma
 * busca anterior, e dá a impressão de que o filtro não funciona.
 *
 * Quatrocentos milissegundos é o intervalo que separa a pausa entre teclas
 * da pausa de quem terminou de escrever. Menos que isso ainda dispara no
 * meio de uma palavra; muito mais, e a tela parece travada.
 */
export function usarAtraso(valor, ms = 400) {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return atrasado;
}

export function usarDados(carregador, deps = []) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);

  /*
   * Mudar de consulta descarta o resultado da anterior.
   *
   * Recarregar a mesma consulta mantém os dados na tela de propósito, para a
   * lista não piscar a cada atualização. Mas quando as dependências mudam, a
   * pergunta é outra: entregar o resultado antigo faz a tela nova receber
   * dados com formato diferente. Era o que derrubava a página de relatórios
   * ao trocar de aba — o componente de pendências recebia o objeto do
   * relatório de consumo e quebrava ao ler uma lista que não existia ali.
   *
   * O ajuste é feito durante a renderização, e não em um efeito, porque o
   * efeito só roda depois que a tela já tentou desenhar com o dado errado.
   */
  const chave = JSON.stringify(deps);
  const [chaveAtual, setChaveAtual] = useState(chave);
  if (chave !== chaveAtual) {
    setChaveAtual(chave);
    setDados(null);
    setErro('');
  }

  useEffect(() => {
    let vivo = true;
    setErro('');
    Promise.resolve(carregador())
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(e.message));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, versao]);

  return { dados, erro, recarregar: () => setVersao((v) => v + 1), setDados };
}
/* eslint-enable react-hooks/rules-of-hooks */

export { Button, Badge };
