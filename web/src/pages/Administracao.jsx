/**
 * Área exclusiva da Administração (RF006 a RF010, RF036, RF043, RF060).
 *
 * Reúne o que governa o sistema em vez de operá-lo: supervisão, trilha de
 * auditoria, permissões por perfil, regras de negócio com histórico de
 * versões, cadastros auxiliares e os canais externos de notificação.
 */
import { useState } from 'react';
import { Download, Plus, Trash2, X } from 'lucide-react';

import { get, put, post, del, fmtData, fmtDataHora, fmtNum } from '../api.js';
import { rotuloAcao, rotuloEntidade, rotuloPerfilCurto, rotuloStatus } from '../rotulos.js';
import { MARCADORES } from '../marcadores.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, Barras, BarraFiltros, Bloco, CampoArea, CampoSelect, CampoTexto, Carregando,
  Grade, Metrica, Modal, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

export default function Administracao() {
  return (
    <Tabs defaultValue="supervisao">
      <TabsList className="w-full flex-wrap sm:w-auto">
        <TabsTrigger value="supervisao">Dashboard de supervisão</TabsTrigger>
        <TabsTrigger value="auditoria">Auditoria</TabsTrigger>
        <TabsTrigger value="permissoes">Permissões</TabsTrigger>
        <TabsTrigger value="regras">Regras e parâmetros</TabsTrigger>
        <TabsTrigger value="auxiliares">Cadastros auxiliares</TabsTrigger>
        <TabsTrigger value="canais">Notificações</TabsTrigger>
      </TabsList>
      <TabsContent value="supervisao"><Supervisao /></TabsContent>
      <TabsContent value="auditoria"><Auditoria /></TabsContent>
      <TabsContent value="permissoes"><Permissoes /></TabsContent>
      <TabsContent value="regras"><Regras /></TabsContent>
      <TabsContent value="auxiliares"><Auxiliares /></TabsContent>
      <TabsContent value="canais"><Canais /></TabsContent>
    </Tabs>
  );
}

/* RF010 */
function Supervisao() {
  const { dados: d, erro } = usarDados(() => get('/relatorios/supervisao'));
  if (erro) return <Aviso tipo="destructive">{erro}</Aviso>;
  if (!d) return <Carregando linhas={6} />;

  const totalDecisoes = d.decisoes_por_usuario.reduce((s, x) => s + x.total, 0);

  return (
    <div className="space-y-4">
      <Grade cols={3}>
        <Metrica titulo="Decisões registradas" valor={totalDecisoes} cor="azul" />
        <Metrica titulo="Tempo médio de decisão" valor={`${fmtNum(d.tempo_medio_decisao_horas, 1)} h`} cor="roxo" />
        <Metrica titulo="Ocorrências registradas"
          valor={d.ocorrencias_por_severidade.reduce((s, x) => s + x.total, 0)} cor="vermelho" />
      </Grade>

      <Grade cols={2}>
        <Secao titulo="Desempenho da equipe de coordenação">
          <TabelaSimples
            colunas={['Usuário', 'Decisões', 'Aprovadas', 'Recusadas']}
            dados={d.decisoes_por_usuario}
            vazio="Nenhuma decisão registrada."
            renderLinha={(u) => (
              <TableRow key={u.nome}>
                <TableCell>{u.nome}</TableCell>
                <TableCell className="tabular-nums">{u.total}</TableCell>
                <TableCell className="tabular-nums">{u.aprovadas}</TableCell>
                <TableCell className="tabular-nums">{u.recusadas}</TableCell>
              </TableRow>
            )}
          />
        </Secao>
        <Secao titulo="Solicitações por mês">
          <Barras dados={d.solicitacoes_por_mes.map((m) => ({ rotulo: m.mes, valor: m.total }))} />
        </Secao>
        <Secao titulo="Ações mais frequentes no sistema">
          <Barras dados={d.acoes_por_tipo.map((a) => ({ rotulo: rotuloAcao(a.acao), valor: a.total }))} />
        </Secao>
        <Secao titulo="Ocorrências por severidade">
          <Barras dados={d.ocorrencias_por_severidade.map((o) => ({ rotulo: rotuloStatus(o.severidade), valor: o.total }))} />
        </Secao>
      </Grade>
    </div>
  );
}

/* RF007 */
function Auditoria() {
  const VAZIO = {
    usuario_id: '', perfil: '', acao: '', entidade: '', entidade_id: '',
    busca: '', de: '', ate: '', limite: '300'
  };
  const [f, setF] = useState(VAZIO);
  const { dados: opcoes } = usarDados(() => get('/auditoria/opcoes'));

  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { dados, erro } = usarDados(() => get(`/auditoria?${q}`), [q]);

  const registros = dados?.registros ?? [];
  const temFiltro = Object.entries(f).some(([k, v]) => v && k !== 'limite');

  function exportar() {
    const cab = ['id', 'criado_em', 'usuario_nome', 'perfil', 'acao', 'entidade', 'entidade_id', 'detalhes'];
    const titulos = ['ID', 'Data e hora', 'Usuário', 'Perfil', 'Ação', 'Entidade', 'ID da entidade', 'Detalhes'];
    const linha = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      titulos.map(linha).join(';'),
      ...registros.map((l) => cab.map((c) => {
        if (c === 'perfil') return linha(rotuloPerfilCurto(l[c]));
        if (c === 'acao') return linha(rotuloAcao(l[c]));
        if (c === 'entidade') return linha(rotuloEntidade(l[c]));
        return linha(l[c]);
      }).join(';'))
    ].join('\n');

    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria-jabcar-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <Secao titulo="Filtros de consulta">
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <CampoSelect
              label="Usuário"
              value={f.usuario_id}
              onChange={(v) => setF({ ...f, usuario_id: v })}
              vazio="Todos os usuários"
              opcoes={(opcoes?.usuarios ?? []).map((u) => ({ valor: u.id, texto: u.nome }))}
            />
            <CampoSelect
              label="Perfil"
              value={f.perfil}
              onChange={(v) => setF({ ...f, perfil: v })}
              vazio="Todos os perfis"
              opcoes={(opcoes?.perfis ?? []).map((p) => ({ valor: p, texto: rotuloPerfilCurto(p) }))}
            />
            <CampoSelect
              label="Ação"
              value={f.acao}
              onChange={(v) => setF({ ...f, acao: v })}
              vazio="Todas as ações"
              opcoes={(opcoes?.acoes ?? []).map((a) => ({ valor: a, texto: rotuloAcao(a) }))}
            />
            <CampoSelect
              label="Entidade"
              value={f.entidade}
              onChange={(v) => setF({ ...f, entidade: v })}
              vazio="Todas as entidades"
              opcoes={(opcoes?.entidades ?? []).map((e) => ({ valor: e, texto: rotuloEntidade(e) }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <CampoTexto label="Período de" type="date" value={f.de}
              onChange={(e) => setF({ ...f, de: e.target.value })} />
            <CampoTexto label="até" type="date" value={f.ate}
              onChange={(e) => setF({ ...f, ate: e.target.value })} />
            <CampoTexto label="Nº do registro" type="number" value={f.entidade_id}
              onChange={(e) => setF({ ...f, entidade_id: e.target.value })}
              placeholder="Ex.: 9" ajuda="Identificador da solicitação, viagem ou veículo" />
            <CampoSelect label="Máximo de linhas" value={f.limite}
              onChange={(v) => setF({ ...f, limite: v })}
              opcoes={[
                { valor: '100', texto: '100 registros' },
                { valor: '300', texto: '300 registros' },
                { valor: '1000', texto: '1.000 registros' },
                { valor: '2000', texto: '2.000 registros' }
              ]} />
          </div>

          <CampoTexto
            label="Busca livre"
            value={f.busca}
            onChange={(e) => setF({ ...f, busca: e.target.value })}
            placeholder="Procura no nome do usuário, na ação e no conteúdo do registro"
          />

          <Acoes>
            <Button variant="outline" disabled={!temFiltro} onClick={() => setF(VAZIO)}>
              <X />Limpar filtros
            </Button>
            <Button variant="outline" disabled={!registros.length} onClick={exportar}>
              <Download />Exportar CSV
            </Button>
            {dados && (
              <span className="text-sm text-muted-foreground">
                {dados.total === 0
                  ? 'Nenhum registro encontrado'
                  : dados.exibidos < dados.total
                    ? `Exibindo ${dados.exibidos} de ${dados.total} registros`
                    : `${dados.total} registro${dados.total > 1 ? 's' : ''} encontrado${dados.total > 1 ? 's' : ''}`}
              </span>
            )}
          </Acoes>
        </div>
      </Secao>

      <Aviso tipo="destructive">{erro}</Aviso>

      {dados && dados.exibidos < dados.total && (
        <Aviso tipo="info">
          A consulta encontrou {dados.total} registros e a tela está mostrando os {dados.exibidos} mais
          recentes. Refine o período ou aumente o máximo de linhas para ver os demais.
        </Aviso>
      )}

      <Secao titulo="Registro de auditoria" contador={registros.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={['Quando', 'Usuário', 'Perfil', 'Ação', 'Entidade', 'Detalhes']}
            dados={registros}
            vazio="Nenhum registro corresponde aos filtros aplicados."
            renderLinha={(a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap">{fmtDataHora(a.criado_em)}</TableCell>
                <TableCell>{a.usuario_nome}</TableCell>
                <TableCell><Selo tipo="neutro">{rotuloPerfilCurto(a.perfil)}</Selo></TableCell>
                <TableCell className="font-medium">{rotuloAcao(a.acao)}</TableCell>
                <TableCell>
                  {rotuloEntidade(a.entidade)}
                  {a.entidade_id ? <span className="text-muted-foreground"> nº {a.entidade_id}</span> : ''}
                </TableCell>
                <TableCell className="max-w-[360px] break-words text-xs text-muted-foreground">
                  {String(a.detalhes || '').slice(0, 220)}
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>
    </div>
  );
}

/* RF006 */
const RECURSOS = {
  frota: 'Gestão da frota (veículos, garagens, acessórios)',
  manutencao: 'Gestão de manutenção',
  abastecimento: 'Gestão de abastecimento',
  licenciamento: 'Gestão de licenciamento e multas',
  operacional: 'Gestão operacional (agendamentos e aprovações)',
  usuarios: 'Gestão de usuários',
  relatorios: 'Emissão de relatórios',
  configuracoes: 'Configuração de regras e parâmetros'
};

function Permissoes() {
  const { dados, erro, recarregar } = usarDados(() => get('/permissoes'));
  const [msg, setMsg] = useState('');
  const valor = (rec) => dados?.find((p) => p.perfil === 'COORDENACAO' && p.recurso === rec)?.habilitado ?? 1;

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="info">
        Defina quais funcionalidades ficam disponíveis para o perfil <strong>Coordenação de Transporte</strong>.
        O Administrador mantem acesso irrestrito a todas elas.
      </Aviso>

      <Secao titulo="Permissões da Coordenação de Transporte">
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={['Funcionalidade', 'Situação', 'Ação']}
            dados={Object.entries(RECURSOS).map(([k, v]) => ({ k, v }))}
            renderLinha={({ k, v }) => (
              <TableRow key={k}>
                <TableCell>
                  {v}
                  <p className="font-mono text-xs text-muted-foreground">{k}</p>
                </TableCell>
                <TableCell>
                  <Selo tipo={valor(k) ? 'habilitada' : 'desativada'}>{valor(k) ? 'Habilitada' : 'Desativada'}</Selo>
                </TableCell>
                <TableCell>
                  <Button size="sm" variant={valor(k) ? 'destructive' : 'success'} onClick={async () => {
                    await put('/permissoes', { perfil: 'COORDENACAO', recurso: k, habilitado: valor(k) ? 0 : 1 });
                    setMsg('Permissão atualizada e registrada na auditoria.');
                    recarregar();
                  }}>
                    {valor(k) ? 'Desativar' : 'Habilitar'}
                  </Button>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>
    </div>
  );
}

/* RF036 / RF009 */
function Regras() {
  const { dados, erro, recarregar } = usarDados(() => get('/regras'));
  const [edicao, setEdicao] = useState({});
  const [alvo, setAlvo] = useState(null);      // { regra, acao }
  const [historico, setHistorico] = useState(null);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  const emVigor = (r) => r.ativa && (!r.vigencia || r.vigencia <= new Date().toISOString().slice(0, 10));

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{erro || falha}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="info">
        As regras abaixo são aplicadas automaticamente pelo sistema na validação de solicitações e viagens.
        Toda alteração exige um motivo, gera uma nova versão e entra no histórico da regra.
        Regras inativas ou com vigência futura não são aplicadas.
      </Aviso>

      <Secao titulo="Regras e parâmetros operacionais">
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={['Parâmetro', 'Descrição', 'Valor', 'Vigência', 'Versão', 'Situação', 'Ações']}
            dados={dados}
            renderLinha={(r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs">{r.chave}</TableCell>
                <TableCell>{r.descricao}</TableCell>
                <TableCell className="min-w-[140px]">
                  <Input value={edicao[r.chave] ?? r.valor}
                    onChange={(e) => setEdicao({ ...edicao, [r.chave]: e.target.value })} />
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">
                  {r.vigencia ? fmtData(r.vigencia) : 'Imediata'}
                </TableCell>
                <TableCell><Selo tipo="neutro">v{r.versao}</Selo></TableCell>
                <TableCell>
                  {!r.ativa
                    ? <Selo tipo="inativa">Inativa</Selo>
                    : emVigor(r)
                      ? <Selo tipo="ativa">Em vigor</Selo>
                      : <Selo tipo="medio">Programada</Selo>}
                </TableCell>
                <TableCell>
                  <Acoes>
                    <Button size="sm"
                      disabled={(edicao[r.chave] ?? r.valor) === r.valor}
                      onClick={() => setAlvo({ regra: r, acao: 'editar', valor: edicao[r.chave] })}>
                      Salvar
                    </Button>
                    <Button size="sm" variant="outline"
                      onClick={() => setAlvo({ regra: r, acao: r.ativa ? 'inativar' : 'ativar' })}>
                      {r.ativa ? 'Inativar' : 'Reativar'}
                    </Button>
                    <Button size="sm" variant="outline" onClick={async () => {
                      setHistorico({ chave: r.chave, linhas: await get(`/regras/${r.chave}/historico`) });
                    }}>
                      Histórico
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Excluir ${r.chave}`}
                      onClick={() => setAlvo({ regra: r, acao: 'excluir' })}>
                      <Trash2 />
                    </Button>
                  </Acoes>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {alvo && (
        <MotivoRegra
          alvo={alvo}
          aoFechar={() => setAlvo(null)}
          aoConfirmar={async ({ motivo, vigencia }) => {
            const { regra, acao, valor } = alvo;
            if (acao === 'editar') {
              await put('/regras', { chave: regra.chave, valor, vigencia, motivo });
              setMsg(`Regra "${regra.chave}" atualizada.`);
            } else if (acao === 'excluir') {
              await del(`/regras/${regra.id}`, { motivo });
              setMsg(`Regra "${regra.chave}" excluída.`);
            } else {
              await put(`/regras/${regra.id}/ativacao`, { ativa: acao === 'ativar', motivo });
              setMsg(`Regra "${regra.chave}" ${acao === 'ativar' ? 'reativada' : 'inativada'}.`);
            }
            setAlvo(null);
            setEdicao({});
            recarregar();
          }} />
      )}

      {historico && (
        <HistoricoRegra chave={historico.chave} linhas={historico.linhas}
          aoFechar={() => setHistorico(null)} />
      )}
    </div>
  );
}

/** RF036 - toda mudança de regra passa por aqui, porque o motivo é obrigatório. */
function MotivoRegra({ alvo, aoFechar, aoConfirmar }) {
  const { regra, acao, valor } = alvo;
  const [motivo, setMotivo] = useState('');
  const [vigencia, setVigencia] = useState(regra.vigencia || '');
  const [falha, setFalha] = useState('');
  const [salvando, setSalvando] = useState(false);

  const titulos = {
    editar: `Alterar "${regra.chave}"`,
    ativar: `Reativar "${regra.chave}"`,
    inativar: `Inativar "${regra.chave}"`,
    excluir: `Excluir "${regra.chave}"`
  };

  return (
    <Modal aberto aoFechar={aoFechar} titulo={titulos[acao]}
      descricao={acao === 'editar' ? `De "${regra.valor}" para "${valor}".` : regra.descricao}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button variant={acao === 'excluir' ? 'destructive' : 'default'}
            disabled={!motivo.trim() || salvando}
            onClick={async () => {
              setFalha(''); setSalvando(true);
              try { await aoConfirmar({ motivo: motivo.trim(), vigencia: vigencia || null }); }
              catch (e) { setFalha(e.message); } finally { setSalvando(false); }
            }}>
            Confirmar
          </Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>
      {acao === 'editar' && (
        <CampoTexto label="Passa a vigorar em" type="date" value={vigencia}
          onChange={(e) => setVigencia(e.target.value)}
          ajuda="Deixe em branco para valer imediatamente." />
      )}
      <CampoArea label="Motivo" obrigatorio value={motivo} onChange={(e) => setMotivo(e.target.value)}
        ajuda="Fica registrado no histórico da regra." />
    </Modal>
  );
}

function HistoricoRegra({ chave, linhas, aoFechar }) {
  const rotulo = { CRIAR: 'Criada', EDITAR: 'Alterada', ATIVAR: 'Reativada', INATIVAR: 'Inativada', EXCLUIR: 'Excluída' };
  return (
    <Modal largo aberto aoFechar={aoFechar} titulo={`Histórico — ${chave}`}
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}>
      {!linhas?.length ? (
        <p className="text-sm text-muted-foreground">Nenhuma alteração registrada.</p>
      ) : (
        <ol className="divide-y rounded-md border">
          {linhas.map((h) => (
            <li key={h.id} className="px-3 py-2">
              <p className="text-sm">
                <strong>v{h.versao}</strong> · {rotulo[h.acao] || h.acao}
                {h.valor_anterior !== h.valor_novo && h.valor_novo != null
                  && <> · de <code>{h.valor_anterior ?? '—'}</code> para <code>{h.valor_novo}</code></>}
              </p>
              <p className="text-xs text-muted-foreground">
                {h.usuario_nome || 'sistema'} · {fmtDataHora(h.criado_em)}
                {h.vigencia ? ` · vigência ${fmtData(h.vigencia)}` : ''}
              </p>
              {h.motivo && <p className="mt-1 text-sm">{h.motivo}</p>}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

/* RF043 */
function Auxiliares() {
  const { dados, erro, recarregar } = usarDados(() => get('/cadastros_auxiliares'));
  const [f, setF] = useState({ grupo: '', novoGrupo: '', valor: '' });
  const [edicao, setEdicao] = useState(null);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');
  const grupos = [...new Set((dados || []).map((d) => d.grupo))];
  const grupoFinal = f.novoGrupo.trim() || f.grupo;

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{erro || falha}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Adicionar item" descricao="Listas de opções reutilizadas nos formulários do sistema.">
        <BarraFiltros className="mb-0">
          {/*
            Os dois campos de grupo são excludentes: escolher um grupo existente
            desabilita o de grupo novo, e vice-versa. Antes era possível
            preencher os dois, e só o novo valia, sem que a tela avisasse.
          */}
          <CampoSelect label="Grupo existente" value={f.grupo}
            onChange={(v) => setF({ ...f, grupo: v, novoGrupo: '' })}
            opcoes={grupos} envolucro="w-52" disabled={!!f.novoGrupo.trim()} />
          <CampoTexto label="Ou novo grupo" value={f.novoGrupo}
            onChange={(e) => setF({ ...f, novoGrupo: e.target.value, grupo: '' })}
            disabled={!!f.grupo} envolucro="w-52" />
          {(f.grupo || f.novoGrupo.trim()) && (
            <Button variant="ghost" size="sm" className="self-end"
              onClick={() => setF({ ...f, grupo: '', novoGrupo: '' })}>
              Trocar grupo
            </Button>
          )}
          <CampoTexto label="Valor" obrigatorio value={f.valor}
            onChange={(e) => setF({ ...f, valor: e.target.value })} envolucro="w-56" />
          <Button disabled={!grupoFinal || !f.valor.trim()} onClick={async () => {
            setFalha('');
            try {
              await post('/cadastros_auxiliares', { grupo: grupoFinal, valor: f.valor.trim() });
              setF({ grupo: grupoFinal, novoGrupo: '', valor: '' });
              setMsg('Item adicionado.');
              recarregar();
            } catch (e) { setFalha(e.message); }
          }}>
            <Plus />Adicionar
          </Button>
        </BarraFiltros>
      </Secao>

      {grupos.map((g) => (
        <Secao key={g} titulo={g.replaceAll('_', ' ')} contador={dados.filter((d) => d.grupo === g).length}>
          <Acoes>
            {dados.filter((d) => d.grupo === g).map((d) => (
              <span key={d.id}
                className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground">
                <button type="button" title="Renomear" className="hover:text-foreground hover:underline"
                  onClick={() => setEdicao(d)}>
                  {d.valor}
                </button>
                {/* A contagem antecipa o bloqueio: item em uso não pode ser excluído. */}
                {d.em_uso > 0 && (
                  <span title={`Em uso por ${d.em_uso} registro${d.em_uso > 1 ? 's' : ''}`}
                    className="rounded bg-background px-1 text-xs tabular-nums">{d.em_uso}</span>
                )}
                <button type="button" aria-label={`Remover ${d.valor}`}
                  className={d.em_uso > 0 ? 'cursor-not-allowed opacity-40' : 'hover:text-destructive'}
                  disabled={d.em_uso > 0}
                  onClick={async () => {
                    setFalha('');
                    try { await del(`/cadastros_auxiliares/${d.id}`); setMsg('Item removido.'); recarregar(); }
                    catch (e) { setFalha(e.message); }
                  }}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </Acoes>
        </Secao>
      ))}

      {edicao && (
        <RenomearAuxiliar
          item={edicao}
          aoFechar={() => setEdicao(null)}
          aoSalvar={(resultado) => {
            setEdicao(null);
            setMsg(resultado.propagados
              ? `Item renomeado. ${resultado.propagados} registro(s) atualizado(s).`
              : 'Item renomeado.');
            recarregar();
          }} />
      )}
    </div>
  );
}

/** RF043 - renomear um item leva junto os registros que o utilizam. */
function RenomearAuxiliar({ item, aoFechar, aoSalvar }) {
  const [valor, setValor] = useState(item.valor);
  const [falha, setFalha] = useState('');
  const [salvando, setSalvando] = useState(false);

  return (
    <Modal aberto aoFechar={aoFechar} titulo={`Renomear "${item.valor}"`}
      descricao={item.em_uso > 0
        ? `Este item é usado por ${item.em_uso} registro(s), que serão atualizados junto.`
        : 'Item ainda não utilizado em nenhum registro.'}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button disabled={!valor.trim() || valor.trim() === item.valor || salvando}
            onClick={async () => {
              setFalha(''); setSalvando(true);
              try { aoSalvar(await put(`/cadastros_auxiliares/${item.id}`, { valor: valor.trim() })); }
              catch (e) { setFalha(e.message); } finally { setSalvando(false); }
            }}>
            Salvar
          </Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>
      <CampoTexto label="Novo valor" obrigatorio value={valor} onChange={(e) => setValor(e.target.value)} />
    </Modal>
  );
}

/*
 * RF060 — canais externos de notificação.
 *
 * Reúne as três exigências do requisito em uma tela: o estado das
 * credenciais, os modelos de mensagem e o log de envio com as falhas.
 *
 * As credenciais em si não aparecem nem podem ser editadas aqui. Token de
 * bot e senha de SMTP são segredos do servidor e ficam no arquivo de
 * configuração: colocá-los no banco os levaria para dentro de todo backup, e
 * exibi-los na tela os mostraria a quem passasse atrás da cadeira.
 */
function Canais() {
  const { dados, erro, recarregar } = usarDados(() => get('/canais'));
  const { dados: modelos, recarregar: recModelos } = usarDados(() => get('/canais/templates'));
  const { dados: historico, recarregar: recHistorico } = usarDados(() => get('/canais/historico'));
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');
  const [editando, setEditando] = useState(null);
  const [testando, setTestando] = useState('');

  async function testar(canal) {
    setMsg(''); setFalha(''); setTestando(canal);
    try {
      const r = await post('/canais/testar', { canal });
      if (r.ok) setMsg(`Mensagem de teste entregue por ${canal.toLowerCase()} em ${r.destino}.`);
      else setFalha(`Falha no envio por ${canal.toLowerCase()}: ${r.erro}`);
      recarregar(); recHistorico();
    } catch (e) { setFalha(e.message); }
    finally { setTestando(''); }
  }

  if (!dados) return <Carregando linhas={6} />;

  const porStatus = (canal, status) =>
    dados.resumo.find((r) => r.canal === canal && r.status === status)?.total || 0;

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      <Secao titulo="Provedores"
        descricao="As credenciais ficam no arquivo de configuração do servidor, fora do banco de dados.">
        <Grade cols={2}>
          {[['TELEGRAM', 'Telegram', dados.provedores.telegram],
            ['EMAIL', 'E-mail', dados.provedores.email]].map(([canal, nome, info]) => (
            <Bloco key={canal} titulo={nome}>
              <div className="space-y-3">
                <Selo tipo={info.configurado ? 'aprovada' : 'pendente'}>
                  {info.configurado ? 'Configurado' : 'Não configurado'}
                </Selo>
                <p className="text-sm text-muted-foreground">{info.detalhe}</p>
                {canal === 'TELEGRAM' && dados.bot && (
                  <p className="text-xs text-muted-foreground">
                    Bot: @{dados.bot} — cada pessoa precisa enviar /start a ele e vincular
                    a conta em Meu perfil.
                  </p>
                )}
                <div className="flex gap-4 text-xs text-muted-foreground">
                  <span>{porStatus(canal, 'ENVIADA')} entregue(s)</span>
                  <span>{porStatus(canal, 'PENDENTE')} na fila</span>
                  <span>{porStatus(canal, 'FALHA')} com falha</span>
                </div>
                <Button variant="outline" size="sm" disabled={!info.configurado || !!testando}
                  onClick={() => testar(canal)}>
                  {testando === canal ? 'Enviando...' : 'Enviar teste para mim'}
                </Button>
              </div>
            </Bloco>
          ))}
        </Grade>
      </Secao>

      {dados.falhas.length > 0 && (
        <Aviso tipo="warning">
          <strong>{dados.falhas.length} envio(s) sem entrega.</strong> O sistema tenta três vezes
          antes de desistir e avisa a Coordenação. Motivo do mais recente: {dados.falhas[0].erro}
        </Aviso>
      )}

      <Secao titulo="Modelos de mensagem" contador={modelos?.length}
        descricao="O texto de cada aviso, nos dois canais. Os marcadores entre chaves são trocados pelos dados reais no envio.">
        {!modelos ? <Carregando /> : (
          <TabelaSimples
            colunas={['Aviso', 'Assunto do e-mail', 'Telegram', 'Situação', '']}
            dados={modelos}
            vazio="Nenhum modelo cadastrado."
            renderLinha={(m) => (
              <TableRow key={m.chave}>
                <TableCell>
                  <p className="font-medium">{m.descricao || m.chave}</p>
                  <p className="text-xs text-muted-foreground">{m.chave}</p>
                </TableCell>
                <TableCell className="max-w-xs truncate">{m.assunto}</TableCell>
                <TableCell>
                  {/*
                    * A coluna mostra se o canal tem texto próprio, e não o
                    * texto em si: o que a pessoa precisa saber ao percorrer a
                    * lista é onde já houve personalização, para não reescrever
                    * sem querer o que outra pessoa ajustou.
                    */}
                  {m.corpo_telegram
                    ? <Selo tipo="aprovada">Texto próprio</Selo>
                    : <Selo tipo="neutro">Igual ao e-mail</Selo>}
                </TableCell>
                <TableCell>
                  <Selo tipo={m.ativo ? 'aprovada' : 'neutro'}>{m.ativo ? 'Ativo' : 'Inativo'}</Selo>
                </TableCell>
                <TableCell>
                  <Button size="sm" variant="outline" onClick={() => setEditando(m)}>Editar</Button>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      <Secao titulo="Log de envio" contador={historico?.length}
        descricao="Toda tentativa de entrega por canal externo, com o resultado e o motivo da falha.">
        {!historico ? <Carregando /> : (
          <TabelaSimples
            colunas={['Quando', 'Canal', 'Destinatário', 'Assunto', 'Tentativas', 'Situação']}
            dados={historico}
            vazio="Nenhum envio externo registrado ainda."
            renderLinha={(n) => (
              <TableRow key={n.id}>
                <TableCell className="whitespace-nowrap text-xs">
                  {fmtDataHora(n.enviado_em || n.criado_em)}
                </TableCell>
                <TableCell><Selo tipo="neutro">{n.canal}</Selo></TableCell>
                <TableCell className="text-xs">
                  {n.usuario_nome || '—'}
                  <p className="text-muted-foreground">{n.destino}</p>
                </TableCell>
                <TableCell className="max-w-xs truncate text-sm">{n.titulo}</TableCell>
                <TableCell className="tabular-nums">{n.tentativas}</TableCell>
                <TableCell>
                  <Selo tipo={n.status === 'ENVIADA' ? 'aprovada'
                    : n.status === 'FALHA' ? 'reprovada' : 'pendente'}>
                    {n.status}
                  </Selo>
                  {n.erro && <p className="mt-1 text-xs text-destructive">{n.erro}</p>}
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {editando && (
        <EditarModelo modelo={editando} aoFechar={() => setEditando(null)}
          aoSalvar={() => { setEditando(null); setMsg('Modelo atualizado.'); recModelos(); }} />
      )}
    </div>
  );
}

/**
 * RF060 — edição do texto de um aviso, nos dois canais.
 *
 * Os canais ficam em abas dentro do mesmo formulário, e não em telas
 * separadas, porque são dois textos do mesmo aviso: quem ajusta um costuma
 * querer ver o outro, e manter os dois aqui permite salvar a mudança
 * completa de uma vez.
 *
 * A lista de marcadores fica à vista, com o que cada um devolve. Sem isso,
 * "data_saida" não diz se vem formatado ou cru, e a única forma de
 * descobrir seria salvar e esperar o próximo aviso real — que pode levar
 * dias e chega a outra pessoa.
 */
function EditarModelo({ modelo, aoFechar, aoSalvar }) {
  const [f, setF] = useState({
    assunto: modelo.assunto,
    corpo: modelo.corpo,
    corpo_telegram: modelo.corpo_telegram || '',
    ativo: Boolean(modelo.ativo)
  });
  const [falha, setFalha] = useState('');
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setFalha(''); setSalvando(true);
    try {
      await put(`/canais/templates/${modelo.chave}`, f);
      aoSalvar();
    } catch (e) { setFalha(e.message); }
    finally { setSalvando(false); }
  }

  /* Só os marcadores deste modelo: mostrar os treze confundiria mais que ajudar. */
  const usados = String(modelo.variaveis || '')
    .split(',').map((v) => v.trim()).filter(Boolean);

  const inserir = (campo, marcador) => {
    setF((atual) => ({ ...atual, [campo]: `${atual[campo] || ''}{{${marcador}}}` }));
  };

  const Marcadores = ({ campo }) => (
    <div className="rounded-md border border-border bg-muted/30 p-3">
      <p className="mb-2 text-sm font-medium">Marcadores deste aviso</p>
      <div className="space-y-2">
        {usados.map((v) => {
          const m = MARCADORES[v];
          return (
            <div key={v} className="flex items-start gap-3 text-sm">
              <button
                type="button"
                onClick={() => inserir(campo, v)}
                title={`Inserir {{${v}}} no fim do texto`}
                className="shrink-0 rounded border border-border bg-background px-2 py-0.5 font-mono text-xs hover:bg-accent"
              >
                {`{{${v}}}`}
              </button>
              <span className="min-w-0">
                <span className="font-medium">{m?.descreve || 'Valor do sistema'}</span>
                {m?.exemplo && (
                  <span className="text-muted-foreground"> — sai como “{m.exemplo}”</span>
                )}
                {m?.nota && <p className="text-xs text-muted-foreground">{m.nota}</p>}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Clique num marcador para inseri-lo no fim do texto. Um marcador escrito errado,
        ou que não exista nesta lista, sai vazio na mensagem — não dá erro.
      </p>
    </div>
  );

  return (
    <Modal largo aberto aoFechar={aoFechar}
      titulo={modelo.descricao || modelo.chave}
      descricao={`Marcadores: ${modelo.variaveis}`}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar nos dois canais'}
          </Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      <Tabs defaultValue="email">
        <TabsList>
          <TabsTrigger value="email">E-mail</TabsTrigger>
          <TabsTrigger value="telegram">
            Telegram
            {!f.corpo_telegram && (
              <span className="ml-2 text-xs opacity-70">igual ao e-mail</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="email" className="space-y-4 pt-4">
          <CampoTexto label="Assunto" obrigatorio value={f.assunto}
            onChange={(e) => setF({ ...f, assunto: e.target.value })}
            ajuda="Aparece na lista da caixa de entrada; é por ele que a pessoa decide abrir." />
          <CampoArea label="Mensagem" obrigatorio value={f.corpo} rows={11}
            onChange={(e) => setF({ ...f, corpo: e.target.value })} />
          <Marcadores campo="corpo" />
          <CampoSelect label="Situação" value={f.ativo ? '1' : '0'}
            onChange={(v) => setF({ ...f, ativo: v === '1' })} envolucro="w-52"
            opcoes={[{ valor: '1', texto: 'Ativo' }, { valor: '0', texto: 'Inativo' }]}
            ajuda="Inativo interrompe este aviso nos dois canais." />
        </TabsContent>

        <TabsContent value="telegram" className="space-y-4 pt-4">
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
            Em branco, o Telegram usa o mesmo texto do e-mail. Vale escrever um próprio
            quando a mensagem for longa: a notificação do celular mostra as primeiras
            linhas, e saudação e despedida empurram para fora delas o que interessa —
            data, destino e ponto de embarque. O assunto do e-mail é usado como primeira
            linha também aqui.
          </p>

          <CampoArea label="Mensagem no Telegram" value={f.corpo_telegram} rows={9}
            onChange={(e) => setF({ ...f, corpo_telegram: e.target.value })} />

          {f.corpo_telegram && (
            <Button variant="ghost" size="sm" type="button"
              onClick={() => setF({ ...f, corpo_telegram: '' })}>
              <X />Voltar a usar o texto do e-mail
            </Button>
          )}

          <Marcadores campo="corpo_telegram" />

          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Ver o texto do e-mail, para comparar
            </summary>
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{f.corpo}</p>
          </details>
        </TabsContent>
      </Tabs>
    </Modal>
  );
}
