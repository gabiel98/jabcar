import { useState } from 'react';
import { CheckCircle2, Gauge, Loader2, Paperclip, Plus, Trash2, X } from 'lucide-react';

import { get, post, put, del, fmtNum, fmtData, fmtMoeda } from '../api.js';
import { rotuloStatus } from '../rotulos.js';
import FotoVeiculo from '../components/FotoVeiculo.jsx';
import Anexos, { lerAnexos } from '../components/Anexos.jsx';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Acoes, Aviso, BarraFiltros, Bloco, CampoSelect, CampoTexto, Carregando,
  InfoGrade, Linha, Modal, ParDado, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

/*
 * Situação é o estado operacional do veículo, que muda conforme o uso.
 * A saída definitiva da frota fica no campo "Registro ativo", que é decisão
 * administrativa e preserva o histórico. Manter "Inativo" nos dois lugares
 * fazia o mesmo veículo aparecer como inativo duas vezes.
 */
const SITUACOES = ['DISPONIVEL', 'EM_USO', 'MANUTENCAO', 'RESERVADO'];

export default function Frota() {
  return (
    <Tabs defaultValue="veiculos">
      <TabsList>
        <TabsTrigger value="veiculos">Veículos</TabsTrigger>
        <TabsTrigger value="garagens">Garagens</TabsTrigger>
      </TabsList>
      <TabsContent value="veiculos"><Veiculos /></TabsContent>
      <TabsContent value="garagens"><Garagens /></TabsContent>
    </Tabs>
  );
}

/* ============ VEICULOS (RF015, RF016, RF018–RF020) ============ */
const FILTRO_FROTA = { busca: '', situacao: '', garagem_id: '', registro: '' };

function Veiculos() {
  const { dados, erro, recarregar } = usarDados(() => get('/veiculos'));
  const { dados: garagens } = usarDados(() => get('/garagens'));
  const { dados: aux } = usarDados(() => get('/cadastros_auxiliares'));
  const [editando, setEditando] = useState(null);
  const [ficha, setFicha] = useState(null);
  const [filtro, setFiltro] = useState(FILTRO_FROTA);
  const [msg, setMsg] = useState('');

  const opcoes = (grupo) => (aux || []).filter((a) => a.grupo === grupo).map((a) => a.valor);
  const mudar = (campo) => (valor) => setFiltro({ ...filtro, [campo]: valor });
  const temFiltro = Object.values(filtro).some(Boolean);

  /*
   * A frota tem poucas dezenas de veículos, então o filtro roda no cliente:
   * a lista já veio inteira, e ir ao servidor a cada tecla daria uma espera
   * sem ganho. Telas de alto volume, como a agenda, filtram no servidor.
   */
  const visiveis = (dados || []).filter((v) => {
    const termo = filtro.busca.trim().toLowerCase();
    if (termo && ![v.placa, v.marca, v.modelo, v.categoria, v.tipo_uso, v.cor]
      .some((c) => String(c || '').toLowerCase().includes(termo))) return false;
    if (filtro.situacao && v.situacao !== filtro.situacao) return false;
    if (filtro.garagem_id && String(v.garagem_id) !== String(filtro.garagem_id)) return false;
    if (filtro.registro === 'ativo' && !v.ativo) return false;
    if (filtro.registro === 'fora' && v.ativo) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Filtros de consulta">
        <BarraFiltros className="mb-0">
          <CampoTexto label="Busca livre" value={filtro.busca}
            onChange={(e) => mudar('busca')(e.target.value)} envolucro="w-72"
            placeholder="Procure pela placa, marca, modelo ou categoria" />
          <CampoSelect label="Situação" value={filtro.situacao} onChange={mudar('situacao')}
            opcoes={SITUACOES} placeholder="Todas" envolucro="w-44" />
          <CampoSelect label="Garagem" value={filtro.garagem_id} onChange={mudar('garagem_id')}
            opcoes={(garagens || []).map((g) => ({ valor: g.id, texto: g.nome }))}
            placeholder="Todas" envolucro="w-52" />
          <CampoSelect label="Registro" value={filtro.registro} onChange={mudar('registro')}
            opcoes={[{ valor: 'ativo', texto: 'Ativo na frota' }, { valor: 'fora', texto: 'Fora da frota' }]}
            placeholder="Todos" envolucro="w-44" />
          {temFiltro && (
            <Button variant="ghost" size="sm" className="self-end"
              onClick={() => setFiltro(FILTRO_FROTA)}>
              <X />Limpar filtros
            </Button>
          )}
          {dados && (
            <p className="self-end pb-2 text-sm text-muted-foreground">
              {visiveis.length} de {dados.length} veículo{dados.length === 1 ? '' : 's'}
            </p>
          )}
        </BarraFiltros>
      </Secao>

      <Secao titulo="Veículos da frota" contador={visiveis.length}
        acoes={<Button onClick={() => setEditando({})}><Plus />Cadastrar veículo</Button>}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
              { texto: 'Placa', campo: 'placa' },
              { texto: 'Veículo', campo: (v) => `${v.marca} ${v.modelo}` },
              { texto: 'Ano', campo: 'ano', tipo: 'numero' },
              { texto: 'Lugares', campo: 'capacidade', tipo: 'numero' },
              { texto: 'KM atual', campo: 'km_atual', tipo: 'numero' },
              { texto: 'Situação', campo: (v) => rotuloStatus(v.situacao) },
              { texto: 'Registro', campo: (v) => (v.ativo ? 'Ativo' : 'Fora da frota') },
              'Ações'
            ]}
            dados={visiveis}
            vazio={temFiltro ? 'Nenhum veículo atende aos filtros.' : 'Nenhum veículo cadastrado.'}
            renderLinha={(v) => (
              <TableRow key={v.id}>
                <TableCell className="font-semibold">{v.placa}</TableCell>
                <TableCell>
                  {v.marca} {v.modelo}
                  <p className="text-xs text-muted-foreground">{v.combustivel} · {v.categoria}</p>
                </TableCell>
                <TableCell>{v.ano || '-'}</TableCell>
                <TableCell className="tabular-nums">{v.capacidade}</TableCell>
                <TableCell className="tabular-nums">{fmtNum(v.km_atual)}</TableCell>
                <TableCell><Selo>{v.situacao}</Selo></TableCell>
                <TableCell>
                  {v.ativo
                    ? <Selo tipo="ativo">Ativo</Selo>
                    : <Selo tipo="inativo">Fora da frota</Selo>}
                </TableCell>
                <TableCell>
                  <Acoes>
                    <Button size="sm" variant="outline" onClick={() => setFicha(v)}>Ficha</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditando(v)}>Editar</Button>
                  </Acoes>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {editando && (
        <FormVeiculo veiculo={editando} garagens={garagens || []} opcoes={opcoes}
          aoFechar={() => setEditando(null)}
          aoSalvar={(m) => { setEditando(null); setMsg(m); recarregar(); }} />
      )}
      {ficha && <FichaVeiculo veiculo={ficha} aoFechar={() => setFicha(null)} aoMudar={recarregar} />}
    </div>
  );
}

function FormVeiculo({ veiculo, garagens, opcoes, aoFechar, aoSalvar }) {
  const [f, setF] = useState({
    placa: '', marca: '', modelo: '', ano: '', cor: '', combustivel: '', categoria: '', tipo_uso: '',
    indisponivel_de: '', indisponivel_ate: '', motivo_indisponibilidade: '',
    foto: '', codigo_fipe: '',
    tipo_propriedade: 'PROPRIO', capacidade: 5, km_atual: 0, situacao: 'DISPONIVEL', garagem_id: '', ativo: 1,
    ...veiculo
  });
  const [erro, setErro] = useState('');
  const novo = !veiculo.id;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setV = (k) => (v) => setF({ ...f, [k]: v });

  async function salvar() {
    setErro('');
    try {
      if (!f.placa || !f.marca || !f.modelo || !f.capacidade) {
        throw new Error('Placa, marca, modelo e capacidade são obrigatórios');
      }
      const corpo = {
        ...f,
        placa: String(f.placa).toUpperCase().trim(),
        ano: Number(f.ano) || null,
        capacidade: Number(f.capacidade),
        km_atual: Number(f.km_atual) || 0,
        garagem_id: f.garagem_id ? Number(f.garagem_id) : null,
        ativo: Number(f.ativo)
      };
      delete corpo.criado_em;
      if (novo) await post('/veiculos', corpo);
      else await put(`/veiculos/${veiculo.id}`, corpo);
      aoSalvar(novo ? 'Veículo cadastrado com sucesso.' : 'Veículo atualizado.');
    } catch (e) { setErro(e.message); }
  }

  async function excluir() {
    if (!confirm('Excluir este veículo? Se houver histórico vinculado, prefira inativa-lo.')) return;
    try { await del(`/veiculos/${veiculo.id}`); aoSalvar('Veículo excluído.'); }
    catch (e) { setErro(e.message); }
  }

  return (
    <Modal
      largo
      aberto
      aoFechar={aoFechar}
      titulo={novo ? 'Cadastrar veículo' : `Editar veículo ${veiculo.placa}`}
      rodape={
        <>
          {!novo && <Button variant="destructive" className="sm:mr-auto" onClick={excluir}><Trash2 />Excluir</Button>}
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={salvar}>Salvar</Button>
        </>
      }
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

      <BuscaFipe aoAplicar={(d) => setF((atual) => ({ ...atual, ...d }))} />

      <Bloco titulo="Identificação">
        <Linha cols={3}>
          <CampoTexto label="Placa" mascara="placa" obrigatorio value={f.placa} onChange={set('placa')}
            ajuda="Padrão Mercosul (ABC1D23) ou antigo (ABC1234)" />
          <CampoTexto label="Marca" obrigatorio value={f.marca} onChange={set('marca')} />
          <CampoTexto label="Modelo" obrigatorio value={f.modelo} onChange={set('modelo')} />
        </Linha>
        <Linha cols={3}>
          <CampoTexto label="Ano" type="number" value={f.ano || ''} onChange={set('ano')} />
          <CampoTexto label="Cor" value={f.cor || ''} onChange={set('cor')} />
          <CampoSelect label="Combustível" value={f.combustivel || ''} onChange={setV('combustivel')} opcoes={opcoes('combustivel')} />
        </Linha>
      </Bloco>

      <Bloco titulo="Classificação e operação">
        <Linha cols={3}>
          <CampoSelect label="Categoria" value={f.categoria || ''} onChange={setV('categoria')} opcoes={opcoes('tipo_veiculo')} />
          <CampoSelect label="Tipo de uso" value={f.tipo_uso || ''} onChange={setV('tipo_uso')} opcoes={opcoes('tipo_uso')} />
          <CampoSelect label="Propriedade" value={f.tipo_propriedade || 'PROPRIO'} onChange={setV('tipo_propriedade')}
            opcoes={['PROPRIO', 'ALUGADO', 'CEDIDO']} />
        </Linha>
        <Linha cols={3}>
          <CampoTexto label="Capacidade de passageiros" obrigatorio type="number" min="1" value={f.capacidade} onChange={set('capacidade')} />
          <CampoTexto label="Quilometragem atual" type="number" value={f.km_atual} onChange={set('km_atual')}
            ajuda={novo ? '' : 'Use a ficha do veículo para atualizações com histórico'} />
          <CampoSelect label="Situação" value={f.situacao} onChange={setV('situacao')} opcoes={SITUACOES} />
        </Linha>
        <Linha>
          <CampoSelect label="Garagem padrão" value={f.garagem_id || ''} onChange={setV('garagem_id')}
            opcoes={garagens.map((g) => ({ valor: g.id, texto: g.nome }))} />
          <CampoSelect label="Registro" value={String(f.ativo)} onChange={setV('ativo')}
            ajuda="Use “Fora da frota” para veículos vendidos ou devolvidos, preservando o histórico."
            opcoes={[{ valor: '1', texto: 'Ativo na frota' }, { valor: '0', texto: 'Fora da frota' }]} />
        </Linha>
      </Bloco>

      {/* RF016 - foto do veículo */}
      <Bloco titulo="Foto do veículo">
        <FotoVeiculo valor={f.foto || ''} aoMudar={(v) => setF({ ...f, foto: v })} />
      </Bloco>

      {/* RF015 - período em que o veículo não pode ser reservado */}
      <Bloco titulo="Indisponibilidade programada">
        <Linha cols={3}>
          <CampoTexto label="Indisponível de" type="date" value={f.indisponivel_de || ''}
            onChange={set('indisponivel_de')} />
          <CampoTexto label="Indisponível até" type="date" value={f.indisponivel_ate || ''}
            onChange={set('indisponivel_ate')} />
          <CampoTexto label="Motivo" value={f.motivo_indisponibilidade || ''}
            onChange={set('motivo_indisponibilidade')} placeholder="Revisão programada, cessão..." />
        </Linha>
        <p className="text-xs text-muted-foreground">
          Enquanto o período estiver valendo, o veículo não pode ser reservado. Deixe as datas em branco
          para liberar.
        </p>
      </Bloco>
    </Modal>
  );
}

function FichaVeiculo({ veiculo, aoFechar, aoMudar }) {
  const { dados, erro, recarregar } = usarDados(() => get(`/veiculos/${veiculo.id}/ficha`), [veiculo.id]);
  const [km, setKm] = useState('');
  const [acessorio, setAcessorio] = useState({ tipo: '', descricao: '', data_instalacao: '' });
  const [evento, setEvento] = useState({ tipo: '', data: '', descricao: '', anexo: null });
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  async function exec(fn, ok) {
    setFalha('');
    setMsg('');
    try { await fn(); setMsg(ok); recarregar(); aoMudar?.(); }
    catch (e) { setFalha(e.message); }
  }

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo={`Ficha do veículo ${veiculo.placa}`}
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}>
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{falha}</Aviso>

      {!dados ? <Carregando linhas={6} /> : (
        <>
          <div className="flex flex-col gap-4 sm:flex-row">
            {dados.veiculo.foto && (
              <img
                src={dados.veiculo.foto}
                alt={`Foto do veículo ${dados.veiculo.placa}`}
                className="h-32 w-full shrink-0 rounded-lg border object-cover sm:w-56"
              />
            )}
            <div className="min-w-0 flex-1">
              <InfoGrade>
                <ParDado label="Veículo">{dados.veiculo.marca} {dados.veiculo.modelo} ({dados.veiculo.ano})</ParDado>
                <ParDado label="Situação"><Selo>{dados.veiculo.situacao}</Selo></ParDado>
                <ParDado label="KM atual">{fmtNum(dados.veiculo.km_atual)} km</ParDado>
                <ParDado label="Capacidade">{dados.veiculo.capacidade} passageiros</ParDado>
                {dados.veiculo.codigo_fipe && (
                  <ParDado label="Código FIPE">
                    <span className="font-mono">{dados.veiculo.codigo_fipe}</span>
                  </ParDado>
                )}
                {(dados.veiculo.indisponivel_de || dados.veiculo.indisponivel_ate) && (
                  <ParDado label="Indisponível">
                    {fmtData(dados.veiculo.indisponivel_de)} a {fmtData(dados.veiculo.indisponivel_ate)}
                    {dados.veiculo.motivo_indisponibilidade && (
                      <p className="text-xs text-muted-foreground">{dados.veiculo.motivo_indisponibilidade}</p>
                    )}
                  </ParDado>
                )}
              </InfoGrade>
            </div>
          </div>

          <Bloco titulo="Atualizar quilometragem">
            <BarraFiltros className="mb-0">
              <CampoTexto label="Nova quilometragem" type="number" value={km} onChange={(e) => setKm(e.target.value)}
                ajuda={`Deve ser maior que ${fmtNum(dados.veiculo.km_atual)}`} envolucro="w-48" />
              <Button disabled={!km} onClick={async () => {
                await exec(() => post(`/veiculos/${veiculo.id}/km`, { km_atual: Number(km) }), 'Quilometragem atualizada.');
                setKm('');
              }}>
                <Gauge />Atualizar
              </Button>
            </BarraFiltros>
          </Bloco>

          <Bloco titulo="Acessórios">
            <TabelaSimples
              colunas={[
                { texto: 'Tipo', campo: 'tipo' },
                { texto: 'Descrição', campo: 'descricao' },
                { texto: 'Instalado em', campo: 'data_instalacao', tipo: 'data' },
                ''
              ]}
              dados={dados.acessorios}
              vazio="Nenhum acessório cadastrado."
              renderLinha={(a) => (
                <TableRow key={a.id}>
                  <TableCell>{a.tipo}</TableCell>
                  <TableCell>{a.descricao}</TableCell>
                  <TableCell>{fmtData(a.data_instalacao)}</TableCell>
                  <TableCell>
                    <Button size="sm" variant="ghost" aria-label={`Remover acessório ${a.descricao}`}
                      onClick={() => exec(() => del(`/acessorios/${a.id}`), 'Acessório removido.')}>
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              )}
            />
            <BarraFiltros className="mb-0 mt-3">
              <CampoTexto label="Tipo" value={acessorio.tipo}
                onChange={(e) => setAcessorio({ ...acessorio, tipo: e.target.value })} envolucro="w-40" />
              <CampoTexto label="Descrição" value={acessorio.descricao}
                onChange={(e) => setAcessorio({ ...acessorio, descricao: e.target.value })} envolucro="w-56" />
              <CampoTexto label="Data de instalação" type="date" value={acessorio.data_instalacao}
                onChange={(e) => setAcessorio({ ...acessorio, data_instalacao: e.target.value })} envolucro="w-44" />
              <Button variant="outline" disabled={!acessorio.tipo} onClick={async () => {
                await exec(() => post('/acessorios', { ...acessorio, veiculo_id: veiculo.id }), 'Acessório adicionado.');
                setAcessorio({ tipo: '', descricao: '', data_instalacao: '' });
              }}>
                <Plus />Adicionar
              </Button>
            </BarraFiltros>
          </Bloco>

          <Bloco titulo="Eventos do veículo">
            <TabelaSimples
              colunas={[
                { texto: 'Data', campo: 'data', tipo: 'data' },
                { texto: 'Tipo', campo: 'tipo' },
                { texto: 'Descrição', campo: 'descricao' },
                'Anexos'
              ]}
              dados={dados.eventos}
              vazio="Nenhum evento registrado."
              renderLinha={(e) => (
                <TableRow key={e.id}>
                  <TableCell>{fmtData(e.data)}</TableCell>
                  <TableCell>{e.tipo}</TableCell>
                  <TableCell>{e.descricao}</TableCell>
                  <TableCell><ListaAnexos valor={e.anexo} /></TableCell>
                </TableRow>
              )}
            />
            <div className="mt-3 space-y-3">
              <BarraFiltros className="mb-0">
                <CampoTexto label="Tipo" value={evento.tipo} onChange={(e) => setEvento({ ...evento, tipo: e.target.value })}
                  placeholder="Acidente, sinistro, vistoria..." envolucro="w-48" />
                <CampoTexto label="Data" type="date" value={evento.data}
                  onChange={(e) => setEvento({ ...evento, data: e.target.value })} envolucro="w-40" />
                <CampoTexto label="Descrição" value={evento.descricao}
                  onChange={(e) => setEvento({ ...evento, descricao: e.target.value })} envolucro="w-56" />
              </BarraFiltros>
              <Anexos
                valor={evento.anexo}
                aoMudar={(v) => setEvento({ ...evento, anexo: v })}
                label="Anexos do evento"
                ajuda="Fotos do dano, boletim de ocorrência, laudo. Imagens e PDF."
              />
              <Button variant="outline" disabled={!evento.tipo || !evento.data} onClick={async () => {
                await exec(() => post('/eventos_veiculo', { ...evento, veiculo_id: veiculo.id }),
                  'Evento registrado e coordenação notificada.');
                setEvento({ tipo: '', data: '', descricao: '', anexo: null });
              }}>
                <Plus />Registrar evento
              </Button>
            </div>
          </Bloco>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Secao titulo="Histórico de manutenção" contador={dados.manutencoes.length}>
              <TabelaSimples
                colunas={[
                  { texto: 'Data', campo: 'data', tipo: 'data' },
                  { texto: 'Tipo', campo: (m) => rotuloStatus(m.tipo) },
                  { texto: 'Serviço', campo: 'descricao' },
                  { texto: 'Custo', campo: 'custo', tipo: 'numero' }
                ]}
                dados={dados.manutencoes}
                vazio="Sem registros."
                renderLinha={(m) => (
                  <TableRow key={m.id}>
                    <TableCell>{fmtData(m.data)}</TableCell>
                    <TableCell><Selo tipo={m.tipo === 'CORRETIVA' ? 'medio' : 'aprovada'}>{m.tipo}</Selo></TableCell>
                    <TableCell>{m.descricao}</TableCell>
                    <TableCell>{fmtMoeda(m.custo)}</TableCell>
                  </TableRow>
                )}
              />
            </Secao>

            <Secao titulo="Taxas e multas" contador={dados.taxas.length + dados.multas.length}>
              <TabelaSimples
                colunas={[
                  { texto: 'Tipo', campo: 'rot' },
                  { texto: 'Vencimento', campo: 'venc', tipo: 'data' },
                  { texto: 'Valor', campo: 'valor', tipo: 'numero' },
                  { texto: 'Situação', campo: (x) => rotuloStatus(x.sit) }
                ]}
                dados={[
                  ...dados.taxas.map((t) => ({ ...t, _k: `t${t.id}`, rot: t.tipo, venc: t.vencimento, sit: t.pago_em ? 'PAGA' : 'PENDENTE' })),
                  ...dados.multas.map((m) => ({ ...m, _k: `m${m.id}`, rot: `Multa — ${m.orgao || ''}`, venc: m.vencimento, sit: m.status }))
                ]}
                vazio="Sem pendências."
                renderLinha={(x) => (
                  <TableRow key={x._k}>
                    <TableCell>{x.rot}</TableCell>
                    <TableCell>{fmtData(x.venc)}</TableCell>
                    <TableCell>{fmtMoeda(x.valor)}</TableCell>
                    <TableCell><Selo>{x.sit}</Selo></TableCell>
                  </TableRow>
                )}
              />
            </Secao>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ============ GARAGENS (RF017) ============ */
function Garagens() {
  const { dados, erro, recarregar } = usarDados(() => get('/garagens'));
  const [f, setF] = useState({ nome: '', endereco: '', tipo: 'PROPRIA' });
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  async function exec(fn, ok) {
    setFalha('');
    setMsg('');
    try { await fn(); setMsg(ok); recarregar(); }
    catch (e) { setFalha(e.message); }
  }

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{erro || falha}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Cadastrar garagem">
        <BarraFiltros className="mb-0">
          <CampoTexto label="Nome" obrigatorio value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} envolucro="w-56" />
          <CampoTexto label="Endereço" value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} envolucro="w-72" />
          <CampoSelect label="Tipo" value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })}
            opcoes={['PROPRIA', 'ALUGADA', 'CEDIDA']} envolucro="w-40" />
          <Button disabled={!f.nome} onClick={async () => {
            await exec(() => post('/garagens', f), 'Garagem cadastrada.');
            setF({ nome: '', endereco: '', tipo: 'PROPRIA' });
          }}>
            <Plus />Cadastrar
          </Button>
        </BarraFiltros>
      </Secao>

      <Secao titulo="Garagens" contador={dados?.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
              { texto: 'Nome', campo: 'nome' },
              { texto: 'Endereço', campo: 'endereco' },
              { texto: 'Tipo', campo: 'tipo' },
              { texto: 'Situação', campo: (g) => (g.ativo ? 'Ativa' : 'Inativa') },
              ''
            ]}
            dados={dados}
            vazio="Nenhuma garagem cadastrada."
            renderLinha={(g) => (
              <TableRow key={g.id}>
                <TableCell className="font-medium">{g.nome}</TableCell>
                <TableCell>{g.endereco || '-'}</TableCell>
                <TableCell>{g.tipo}</TableCell>
                <TableCell><Selo tipo={g.ativo ? 'ativa' : 'inativa'}>{g.ativo ? 'Ativa' : 'Inativa'}</Selo></TableCell>
                <TableCell>
                  <Button size="sm" variant="outline"
                    onClick={() => exec(() => put(`/garagens/${g.id}`, { ativo: g.ativo ? 0 : 1 }), 'Situação alterada.')}>
                    {g.ativo ? 'Inativar' : 'Reativar'}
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

/**
 * RF016 - busca na tabela FIPE.
 *
 * São três listas encadeadas: escolher a marca carrega os modelos, escolher o
 * modelo carrega os anos, e escolher o ano preenche marca, modelo, ano,
 * combustível e o código FIPE no formulário. Nada é obrigatório: se a consulta
 * falhar, o aviso aparece e os campos continuam preenchíveis à mão.
 */
function BuscaFipe({ aoAplicar }) {
  const [tipo, setTipo] = useState('carros');
  const [marca, setMarca] = useState('');
  const [modelo, setModelo] = useState('');
  const [ano, setAno] = useState('');
  const [listas, setListas] = useState({ marcas: [], modelos: [], anos: [] });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState(null);

  async function carregar(fn, campo) {
    setErro('');
    setOcupado(true);
    try {
      const dados = await fn();
      setListas((atual) => ({ ...atual, [campo]: dados }));
    } catch (e) { setErro(e.message); }
    finally { setOcupado(false); }
  }

  const abrir = () => {
    if (listas.marcas.length) return;
    carregar(() => get(`/fipe/marcas?tipo=${tipo}`), 'marcas');
  };

  const trocarTipo = (v) => {
    setTipo(v);
    setMarca(''); setModelo(''); setAno(''); setResultado(null);
    setListas({ marcas: [], modelos: [], anos: [] });
    carregar(() => get(`/fipe/marcas?tipo=${v}`), 'marcas');
  };

  const escolherMarca = (v) => {
    setMarca(v); setModelo(''); setAno(''); setResultado(null);
    setListas((a) => ({ ...a, modelos: [], anos: [] }));
    if (v) carregar(() => get(`/fipe/marcas/${v}/modelos?tipo=${tipo}`), 'modelos');
  };

  const escolherModelo = (v) => {
    setModelo(v); setAno(''); setResultado(null);
    setListas((a) => ({ ...a, anos: [] }));
    if (v) carregar(() => get(`/fipe/marcas/${marca}/modelos/${v}/anos?tipo=${tipo}`), 'anos');
  };

  async function escolherAno(v) {
    setAno(v);
    if (!v) return setResultado(null);
    setErro('');
    setOcupado(true);
    try {
      const d = await get(`/fipe/marcas/${marca}/modelos/${modelo}/anos/${v}?tipo=${tipo}`);
      setResultado(d);
      /* Zero quilômetro não tem ano de modelo na FIPE; o campo fica livre. */
      aoAplicar({
        marca: d.marca, modelo: d.modelo, ano: d.ano || '',
        combustivel: d.combustivel || '', codigo_fipe: d.codigo_fipe || ''
      });
    } catch (e) { setErro(e.message); }
    finally { setOcupado(false); }
  }

  return (
    <Bloco titulo="Consulta à tabela FIPE">
      <p className="text-xs text-muted-foreground">
        Escolha marca, modelo e ano para preencher os campos automaticamente. É opcional — dá para
        digitar tudo à mão.
      </p>
      <Aviso tipo="warning" aoFechar={() => setErro('')}>{erro}</Aviso>

      <Linha cols={4}>
        <CampoSelect label="Tipo" value={tipo} onChange={trocarTipo}
          opcoes={[
            { valor: 'carros', texto: 'Carros' },
            { valor: 'motos', texto: 'Motos' },
            { valor: 'caminhoes', texto: 'Caminhões' }
          ]} />
        <div onClick={abrir}>
          <CampoSelect label="Marca" value={marca} onChange={escolherMarca} vazio="Selecione..."
            opcoes={listas.marcas.map((m) => ({ valor: String(m.codigo), texto: m.nome }))} />
        </div>
        <CampoSelect label="Modelo" value={modelo} onChange={escolherModelo} vazio="Selecione..."
          disabled={!marca || !listas.modelos.length}
          opcoes={listas.modelos.map((m) => ({ valor: String(m.codigo), texto: m.nome }))} />
        <CampoSelect label="Ano" value={ano} onChange={escolherAno} vazio="Selecione..."
          disabled={!modelo || !listas.anos.length}
          opcoes={listas.anos.map((a) => ({ valor: String(a.codigo), texto: a.nome }))} />
      </Linha>

      {ocupado && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />Consultando a tabela FIPE...
        </p>
      )}

      {resultado && (
        <div className="rounded-lg border border-success/40 bg-success/5 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-success">
            <CheckCircle2 className="h-4 w-4" />
            Campos preenchidos pela tabela FIPE
          </p>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ParDado label="Marca e modelo">{resultado.marca} {resultado.modelo}</ParDado>
            <ParDado label="Ano do modelo">
              {resultado.zero_km ? 'Zero quilômetro' : (resultado.ano || '-')}
            </ParDado>
            <ParDado label="Combustível">{resultado.combustivel || '-'}</ParDado>
            <ParDado label="Código FIPE">
              <span className="font-mono">{resultado.codigo_fipe}</span>
            </ParDado>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2 border-t border-success/20 pt-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Valor de referência
              </p>
              <p className="text-2xl font-bold leading-tight text-success">{resultado.valor}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Tabela consultada
              </p>
              <p className="text-sm first-letter:uppercase">{resultado.referencia}</p>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            O valor de referência é o preço médio de mercado que a FIPE publica para esse modelo e ano,
            revisado todo mês. Serve de base para seguro, inventário patrimonial e cálculo de depreciação.
            Ele <strong>não é gravado</strong> no cadastro justamente porque muda a cada tabela; o que fica
            guardado é o código FIPE, que permite reconsultar o valor atualizado quando for preciso.
          </p>
        </div>
      )}
    </Bloco>
  );
}

/**
 * RF019 / RF029 / RF044 - anexos de um registro, no modo somente leitura.
 *
 * Usado dentro das tabelas: mostra quantos arquivos existem e abre cada um
 * numa aba nova ao clicar.
 */
export function ListaAnexos({ valor }) {
  const lista = lerAnexos(valor);
  if (!lista.length) return <span className="text-xs text-muted-foreground">—</span>;

  const abrir = (a) => {
    const aba = window.open();
    if (!aba) return;
    aba.document.write(
      a.tipo?.startsWith('image/')
        ? `<img src="${a.dados}" style="max-width:100%">`
        : `<iframe src="${a.dados}" style="border:0;width:100%;height:100%"></iframe>`);
    aba.document.title = a.nome;
  };

  return (
    <div className="flex flex-wrap gap-1">
      {lista.map((a, i) => (
        <button key={i} type="button" onClick={() => abrir(a)} title={a.nome}
          className="flex max-w-[10rem] items-center gap-1 rounded border px-1.5 py-0.5 text-xs hover:bg-muted">
          <Paperclip className="h-3 w-3 shrink-0 opacity-60" />
          <span className="truncate">{a.nome}</span>
        </button>
      ))}
    </div>
  );
}
