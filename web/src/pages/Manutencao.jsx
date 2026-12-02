/**
 * Manutenções da frota (RF021 a RF024, RF057).
 *
 * A manutenção com previsão de retorno recolhe o veículo e o devolve à frota
 * na data prevista, por rotina automática ou pelo encerramento manual. Sem
 * previsão, o lançamento é histórico e não altera a situação do veículo.
 */
import { useState } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';

import { get, post, del, fmtData, fmtMoeda, fmtNum, somar } from '../api.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Aviso, BarraFiltros, CampoSelect, CampoTexto, Carregando, Linha, Modal,
  Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';
import ImportadorCSV from './ImportadorCSV.jsx';

const EXEMPLO = `placa,tipo,data,descrição,custo,responsável,km
NAB1A23,PREVENTIVA,2026-03-15,Troca de óleo,420,Oficina Central,45000`;

export default function Manutencao() {
  return (
    <Tabs defaultValue="registros">
      <TabsList>
        <TabsTrigger value="registros">Manutenções realizadas</TabsTrigger>
        <TabsTrigger value="itens">Itens de manutenção</TabsTrigger>
        <TabsTrigger value="importar">Importar planilha</TabsTrigger>
      </TabsList>
      <TabsContent value="registros"><Registros /></TabsContent>
      <TabsContent value="itens"><Itens /></TabsContent>
      <TabsContent value="importar">
        <ImportadorCSV tipo="manutencoes"
          colunas={['placa', 'tipo', 'data', 'descricao', 'custo', 'responsavel', 'km']}
          exemplo={EXEMPLO} />
      </TabsContent>
    </Tabs>
  );
}

function Registros() {
  const { dados, erro, recarregar } = usarDados(() => get('/manutencoes'));
  const { dados: veiculos } = usarDados(() => get('/veiculos'));
  const [novo, setNovo] = useState(false);
  const [msg, setMsg] = useState('');

  const placa = (id) => (veiculos || []).find((v) => v.id === id)?.placa || `#${id}`;
  const total = somar(dados, 'custo');

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao
        titulo="Manutenções registradas"
        contador={dados?.length}
        descricao={`Custo total acumulado: ${fmtMoeda(total)}`}
        acoes={<Button onClick={() => setNovo(true)}><Plus />Registrar manutenção</Button>}
      >
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Data', campo: 'data', tipo: 'data' },
                { texto: 'Veículo', campo: (m) => placa(m.veiculo_id) },
                { texto: 'Tipo', campo: 'tipo' },
                { texto: 'Serviço', campo: 'descricao' },
                { texto: 'KM', campo: 'km', tipo: 'numero' },
                { texto: 'Custo', campo: 'custo', tipo: 'numero' },
                { texto: 'Responsável', campo: 'responsavel' },
                { texto: 'Situação', campo: 'concluida_em' },
                ''
              ]}
            dados={dados}
            vazio="Nenhuma manutenção registrada."
            renderLinha={(m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-nowrap">{fmtData(m.data)}</TableCell>
                <TableCell>{placa(m.veiculo_id)}</TableCell>
                <TableCell><Selo tipo={m.tipo === 'CORRETIVA' ? 'medio' : 'aprovada'}>{m.tipo}</Selo></TableCell>
                <TableCell>
                  {m.descricao}
                  {m.itens && <p className="text-xs text-muted-foreground">{m.itens}</p>}
                </TableCell>
                <TableCell className="tabular-nums">{m.km ? fmtNum(m.km) : '-'}</TableCell>
                <TableCell className="tabular-nums">{fmtMoeda(m.custo)}</TableCell>
                <TableCell>{m.responsavel || '-'}</TableCell>
                {/*
                  * RF057 - a manutenção em aberto é a que tem previsão e ainda
                  * não foi encerrada; é ela que segura o veículo fora da frota.
                  */}
                <TableCell className="whitespace-nowrap">
                  {m.concluida_em
                    ? <Selo tipo="aprovada">Encerrada em {fmtData(m.concluida_em)}</Selo>
                    : m.previsao_retorno
                      ? <Selo tipo="medio">Retorno previsto {fmtData(m.previsao_retorno)}</Selo>
                      : <span className="text-muted-foreground">Serviço avulso</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {!m.concluida_em && m.previsao_retorno && (
                    <Button size="sm" variant="outline" onClick={async () => {
                      const r = await post(`/manutencoes/${m.id}/concluir`, {});
                      setMsg(r.veiculo_liberado
                        ? 'Manutenção encerrada e veículo liberado para a frota.'
                        : 'Manutenção encerrada. O veículo não foi liberado porque mudou de situação.');
                      recarregar();
                    }}>
                      <CheckCircle2 />Encerrar
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Excluir manutenção de ${placa(m.veiculo_id)}`}
                    onClick={async () => {
                    if (!confirm('Excluir este registro?')) return;
                    await del(`/manutencoes/${m.id}`);
                    setMsg('Registro excluído.');
                    recarregar();
                  }}>
                    <Trash2 />
                  </Button>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {novo && (
        <FormManutencao veiculos={veiculos || []} aoFechar={() => setNovo(false)}
          aoSalvar={() => { setNovo(false); setMsg('Manutenção registrada.'); recarregar(); }} />
      )}
    </div>
  );
}

function FormManutencao({ veiculos, aoFechar, aoSalvar }) {
  const { dados: itens } = usarDados(() => get('/itens_manutencao'));
  const [f, setF] = useState({
    veiculo_id: '', tipo: 'PREVENTIVA', data: '', descricao: '', itens: '', custo: '',
    responsavel: '', km: '', previsao_retorno: ''
  });
  const [erro, setErro] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function salvar() {
    setErro('');
    try {
      if (!f.veiculo_id || !f.data) throw new Error('Veículo e data são obrigatórios');
      if (f.previsao_retorno && f.previsao_retorno < f.data) {
        throw new Error('A previsão de retorno não pode ser anterior à data da manutenção');
      }
      await post('/manutencoes', {
        ...f, veiculo_id: Number(f.veiculo_id), custo: Number(f.custo) || 0,
        km: Number(f.km) || null, previsao_retorno: f.previsao_retorno || null
      });
      aoSalvar();
    } catch (e) { setErro(e.message); }
  }

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo="Registrar manutenção"
      rodape={<><Button variant="outline" onClick={aoFechar}>Cancelar</Button><Button onClick={salvar}>Salvar</Button></>}>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Linha cols={3}>
        <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={(v) => setF({ ...f, veiculo_id: v })}
          opcoes={veiculos.map((v) => ({ valor: v.id, texto: `${v.placa} — ${v.modelo}` }))} />
        <CampoSelect label="Tipo" value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })}
          opcoes={['PREVENTIVA', 'CORRETIVA', 'PREDITIVA']} />
        <CampoTexto label="Data" obrigatorio type="date" value={f.data} onChange={set('data')} />
      </Linha>
      <CampoTexto label="Descrição do serviço" value={f.descricao} onChange={set('descricao')} />
      <CampoSelect
        label="Item de manutenção (opcional)"
        value=""
        onChange={(v) => v && setF({ ...f, itens: f.itens ? `${f.itens}; ${v}` : v })}
        opcoes={(itens || []).map((i) => i.descricao)}
        ajuda={f.itens ? `Itens selecionados: ${f.itens}` : 'Selecione para acumular itens'}
      />
      <Linha cols={3}>
        <CampoTexto label="Custo (R$)" type="number" step="0.01" value={f.custo} onChange={set('custo')} />
        <CampoTexto label="Quilometragem" type="number" value={f.km} onChange={set('km')} />
        <CampoTexto label="Responsável / oficina" value={f.responsavel} onChange={set('responsavel')} />
      </Linha>
      <CampoTexto label="Previsão de retorno" type="date" value={f.previsao_retorno}
        onChange={set('previsao_retorno')} envolucro="w-56"
        ajuda="Com previsão preenchida, o veículo entra em manutenção e volta à frota nessa data. Deixe vazio para registrar um serviço já concluído." />
    </Modal>
  );
}

function Itens() {
  const { dados, erro, recarregar } = usarDados(() => get('/itens_manutencao'));
  const [f, setF] = useState({ descricao: '', periodicidade_km: '', periodicidade_dias: '', custo_medio: '' });
  const [msg, setMsg] = useState('');

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Cadastrar item de manutenção">
        <BarraFiltros className="mb-0">
          <CampoTexto label="Descrição" obrigatorio value={f.descricao}
            onChange={(e) => setF({ ...f, descricao: e.target.value })} envolucro="w-64" />
          <CampoTexto label="Periodicidade (km)" type="number" value={f.periodicidade_km}
            onChange={(e) => setF({ ...f, periodicidade_km: e.target.value })} envolucro="w-40" />
          <CampoTexto label="Periodicidade (dias)" type="number" value={f.periodicidade_dias}
            onChange={(e) => setF({ ...f, periodicidade_dias: e.target.value })} envolucro="w-40" />
          <CampoTexto label="Custo médio (R$)" type="number" step="0.01" value={f.custo_medio}
            onChange={(e) => setF({ ...f, custo_medio: e.target.value })} envolucro="w-40" />
          <Button disabled={!f.descricao} onClick={async () => {
            await post('/itens_manutencao', {
              descricao: f.descricao,
              periodicidade_km: Number(f.periodicidade_km) || null,
              periodicidade_dias: Number(f.periodicidade_dias) || null,
              custo_medio: Number(f.custo_medio) || 0
            });
            setF({ descricao: '', periodicidade_km: '', periodicidade_dias: '', custo_medio: '' });
            setMsg('Item cadastrado.');
            recarregar();
          }}>
            <Plus />Cadastrar
          </Button>
        </BarraFiltros>
      </Secao>

      <Secao titulo="Itens cadastrados" contador={dados?.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Descrição', campo: 'descricao' },
                { texto: 'A cada (km)', campo: 'periodicidade_km', tipo: 'numero' },
                { texto: 'A cada (dias)', campo: 'periodicidade_dias', tipo: 'numero' },
                { texto: 'Custo médio', campo: 'custo_medio', tipo: 'numero' },
                ''
              ]}
            dados={dados}
            vazio="Nenhum item cadastrado."
            renderLinha={(i) => (
              <TableRow key={i.id}>
                <TableCell className="font-medium">{i.descricao}</TableCell>
                <TableCell className="tabular-nums">{i.periodicidade_km ? fmtNum(i.periodicidade_km) : '-'}</TableCell>
                <TableCell className="tabular-nums">{i.periodicidade_dias || '-'}</TableCell>
                <TableCell className="tabular-nums">{fmtMoeda(i.custo_medio)}</TableCell>
                <TableCell>
                  <Button size="sm" variant="ghost" aria-label={`Remover item ${i.descricao}`}
                    onClick={async () => {
                    await del(`/itens_manutencao/${i.id}`);
                    setMsg('Item removido.');
                    recarregar();
                  }}>
                    <Trash2 />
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
