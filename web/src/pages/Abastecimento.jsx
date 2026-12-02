/**
 * Abastecimentos da frota (RF025 a RF027).
 *
 * Registra o abastecimento com o total calculado pelo sistema a partir de
 * litros e preço, mantém o cadastro de postos e recebe a importação de
 * planilhas. O consumo em quilômetros por litro é apurado no relatório, a
 * partir da diferença de odômetro entre abastecimentos.
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { get, post, del, fmtData, fmtMoeda, fmtNum, somar } from '../api.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Aviso, BarraFiltros, CampoSelect, CampoTexto, Carregando, Linha, Modal,
  Secao, TabelaSimples, usarDados
} from '../componentes.jsx';
import ImportadorCSV from './ImportadorCSV.jsx';

const EXEMPLO = `placa,data,litros,preco_litro,km
NAB1A23,2026-04-02,42.5,5.89,46320`;

export default function Abastecimento() {
  return (
    <Tabs defaultValue="registros">
      <TabsList>
        <TabsTrigger value="registros">Abastecimentos</TabsTrigger>
        <TabsTrigger value="postos">Estabelecimentos</TabsTrigger>
        <TabsTrigger value="importar">Importar planilha</TabsTrigger>
      </TabsList>
      <TabsContent value="registros"><Registros /></TabsContent>
      <TabsContent value="postos"><Postos /></TabsContent>
      <TabsContent value="importar">
        <ImportadorCSV tipo="abastecimentos" colunas={['placa', 'data', 'litros', 'preco_litro', 'km']} exemplo={EXEMPLO} />
      </TabsContent>
    </Tabs>
  );
}

function Registros() {
  const { dados, erro, recarregar } = usarDados(() => get('/abastecimentos'));
  const { dados: veiculos } = usarDados(() => get('/veiculos'));
  const { dados: postos } = usarDados(() => get('/estabelecimentos'));
  const [novo, setNovo] = useState(false);
  const [msg, setMsg] = useState('');

  const placa = (id) => (veiculos || []).find((v) => v.id === id)?.placa || `#${id}`;
  const posto = (id) => (postos || []).find((p) => p.id === id)?.nome || '-';
  const totalGasto = somar(dados, 'total');
  const totalLitros = somar(dados, 'litros');

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao
        titulo="Abastecimentos"
        contador={dados?.length}
        descricao={`Total registrado: ${fmtMoeda(totalGasto)} · ${fmtNum(totalLitros, 1)} litros`}
        acoes={<Button onClick={() => setNovo(true)}><Plus />Registrar abastecimento</Button>}
      >
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Data', campo: 'data', tipo: 'data' },
                { texto: 'Veículo', campo: (a) => placa(a.veiculo_id) },
                { texto: 'Estabelecimento', campo: (a) => posto(a.estabelecimento_id) },
                { texto: 'Litros', campo: 'litros', tipo: 'numero' },
                { texto: 'R$/litro', campo: 'preco_litro', tipo: 'numero' },
                { texto: 'Total', campo: 'total', tipo: 'numero' },
                { texto: 'KM', campo: 'km', tipo: 'numero' },
                ''
              ]}
            dados={dados}
            vazio="Nenhum abastecimento registrado."
            renderLinha={(a) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap">{fmtData(a.data)}</TableCell>
                <TableCell>{placa(a.veiculo_id)}</TableCell>
                <TableCell>{posto(a.estabelecimento_id)}</TableCell>
                <TableCell className="tabular-nums">{fmtNum(a.litros, 1)}</TableCell>
                <TableCell className="tabular-nums">{fmtMoeda(a.preco_litro)}</TableCell>
                <TableCell className="font-semibold tabular-nums">{fmtMoeda(a.total)}</TableCell>
                <TableCell className="tabular-nums">{fmtNum(a.km)}</TableCell>
                <TableCell>
                  <Button size="sm" variant="ghost" aria-label={`Excluir abastecimento de ${placa(a.veiculo_id)}`}
                    onClick={async () => {
                    if (!confirm('Excluir este abastecimento?')) return;
                    await del(`/abastecimentos/${a.id}`);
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
        <FormAbastecimento veiculos={veiculos || []} postos={postos || []} aoFechar={() => setNovo(false)}
          aoSalvar={() => { setNovo(false); setMsg('Abastecimento registrado.'); recarregar(); }} />
      )}
    </div>
  );
}

function FormAbastecimento({ veiculos, postos, aoFechar, aoSalvar }) {
  const { dados: motoristas } = usarDados(() => get('/usuarios?perfil=MOTORISTA'));
  const [f, setF] = useState({
    veiculo_id: '', estabelecimento_id: '', motorista_id: '', data: '', litros: '', preco_litro: '', km: ''
  });
  const [nota, setNota] = useState('');
  const [erro, setErro] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const total = (Number(f.litros) || 0) * (Number(f.preco_litro) || 0);

  async function salvar() {
    setErro('');
    try {
      if (!f.veiculo_id || !f.data || !f.litros || !f.preco_litro) {
        throw new Error('Veículo, data, litros e preço são obrigatórios');
      }
      await post('/abastecimentos', {
        ...f,
        veiculo_id: Number(f.veiculo_id),
        estabelecimento_id: f.estabelecimento_id ? Number(f.estabelecimento_id) : null,
        motorista_id: f.motorista_id ? Number(f.motorista_id) : null,
        litros: Number(f.litros),
        preco_litro: Number(f.preco_litro),
        km: Number(f.km) || 0,
        nota_fiscal: nota || null
      });
      aoSalvar();
    } catch (e) { setErro(e.message); }
  }

  function lerNota(e) {
    const arq = e.target.files?.[0];
    if (!arq) return;
    const l = new FileReader();
    l.onload = () => setNota(l.result);
    l.readAsDataURL(arq);
  }

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo="Registrar abastecimento"
      descricao={`Valor total calculado: ${fmtMoeda(total)}`}
      rodape={<><Button variant="outline" onClick={aoFechar}>Cancelar</Button><Button onClick={salvar}>Salvar</Button></>}>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Linha cols={3}>
        <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={(v) => setF({ ...f, veiculo_id: v })}
          opcoes={veiculos.map((v) => ({ valor: v.id, texto: `${v.placa} — ${v.modelo}` }))} />
        <CampoSelect label="Estabelecimento" value={f.estabelecimento_id} onChange={(v) => setF({ ...f, estabelecimento_id: v })}
          opcoes={postos.map((p) => ({ valor: p.id, texto: p.nome }))} />
        <CampoSelect label="Motorista" value={f.motorista_id} onChange={(v) => setF({ ...f, motorista_id: v })}
          opcoes={(motoristas || []).map((m) => ({ valor: m.id, texto: m.nome }))} />
      </Linha>
      <Linha cols={4}>
        <CampoTexto label="Data" obrigatorio type="date" value={f.data} onChange={set('data')} />
        <CampoTexto label="Litros" obrigatorio type="number" step="0.01" value={f.litros} onChange={set('litros')} />
        <CampoTexto label="Preço por litro (R$)" obrigatorio type="number" step="0.01" value={f.preco_litro} onChange={set('preco_litro')} />
        <CampoTexto label="KM no momento" type="number" value={f.km} onChange={set('km')} />
      </Linha>
      <CampoTexto label="Nota fiscal (opcional)" type="file" accept="image/*,.pdf" onChange={lerNota}
        className="h-auto py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1" />
    </Modal>
  );
}

function Postos() {
  const { dados, erro, recarregar } = usarDados(() => get('/estabelecimentos'));
  const [f, setF] = useState({ nome: '', endereco: '', cnpj: '' });
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{erro || falha}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Cadastrar estabelecimento">
        <BarraFiltros className="mb-0">
          <CampoTexto label="Nome" obrigatorio value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} envolucro="w-56" />
          <CampoTexto label="Endereço" value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} envolucro="w-72" />
          <CampoTexto label="CNPJ" mascara="cnpj" value={f.cnpj} onChange={(e) => setF({ ...f, cnpj: e.target.value })}
            placeholder="00.000.000/0000-00" envolucro="w-48" />
          <Button disabled={!f.nome} onClick={async () => {
            await post('/estabelecimentos', f);
            setF({ nome: '', endereco: '', cnpj: '' });
            setMsg('Estabelecimento cadastrado.');
            recarregar();
          }}>
            <Plus />Cadastrar
          </Button>
        </BarraFiltros>
      </Secao>

      <Secao titulo="Estabelecimentos" contador={dados?.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Nome', campo: 'nome' },
                { texto: 'Endereço', campo: 'endereco' },
                { texto: 'CNPJ', campo: 'cnpj' },
                ''
              ]}
            dados={dados}
            vazio="Nenhum estabelecimento cadastrado."
            renderLinha={(p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.nome}</TableCell>
                <TableCell>{p.endereco || '-'}</TableCell>
                <TableCell>{p.cnpj || '-'}</TableCell>
                <TableCell>
                  <Button size="sm" variant="ghost" aria-label={`Excluir estabelecimento ${p.nome}`}
                    onClick={async () => {
                    if (!confirm('Excluir?')) return;
                    try { await del(`/estabelecimentos/${p.id}`); setMsg('Removido.'); recarregar(); }
                    catch (e) { setFalha(e.message); }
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
