/**
 * Taxas, licenciamento e multas do veículo (RF028 a RF030).
 *
 * A baixa de pagamento exige o comprovante anexado, e a multa separa dois
 * documentos distintos: a notificação da infração e o comprovante de
 * quitação. As providências registram os recursos apresentados e o
 * resultado de cada um.
 */
import { useState } from 'react';
import { CheckCircle2, Paperclip, Plus } from 'lucide-react';

import { get, post, put, fmtData, fmtMoeda } from '../api.js';
import { rotuloStatus } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableCell, TableRow } from '@/components/ui/table';
import Anexos, { lerAnexos } from '../components/Anexos.jsx';
import {
  Acoes, Aviso, BarraFiltros, Bloco, CampoArea, CampoSelect, CampoTexto, Carregando,
  Linha, Modal, Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

export default function Licenciamento() {
  return (
    <Tabs defaultValue="taxas">
      <TabsList>
        <TabsTrigger value="taxas">Taxas e licenciamento</TabsTrigger>
        <TabsTrigger value="multas">Multas e infrações</TabsTrigger>
      </TabsList>
      <TabsContent value="taxas"><Taxas /></TabsContent>
      <TabsContent value="multas"><Multas /></TabsContent>
    </Tabs>
  );
}

/* ---------- RF028 ---------- */
function Taxas() {
  const { dados, erro, recarregar } = usarDados(() => get('/taxas'));
  const { dados: veiculos } = usarDados(() => get('/veiculos'));
  const { dados: aux } = usarDados(() => get('/cadastros_auxiliares?grupo=tipo_taxa'));
  const [f, setF] = useState({ veiculo_id: '', tipo: '', descricao: '', valor: '', vencimento: '' });
  const [baixa, setBaixa] = useState(null);
  const [msg, setMsg] = useState('');
  const [falha, setFalha] = useState('');

  const placa = (id) => (veiculos || []).find((v) => v.id === id)?.placa || `#${id}`;
  const situacao = (t) => (t.pago_em ? 'PAGA' : (new Date(t.vencimento) < new Date() ? 'VENCIDA' : 'PENDENTE'));

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive" aoFechar={() => setFalha('')}>{erro || falha}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Cadastrar taxa do veículo">
        <BarraFiltros className="mb-0">
          <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={(v) => setF({ ...f, veiculo_id: v })}
            opcoes={(veiculos || []).map((v) => ({ valor: v.id, texto: v.placa }))} envolucro="w-40" />
          <CampoSelect label="Tipo" obrigatorio value={f.tipo} onChange={(v) => setF({ ...f, tipo: v })}
            opcoes={(aux || []).map((a) => a.valor)} envolucro="w-48" />
          <CampoTexto label="Descrição" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} envolucro="w-56" />
          <CampoTexto label="Valor (R$)" obrigatorio type="number" step="0.01" value={f.valor}
            onChange={(e) => setF({ ...f, valor: e.target.value })} envolucro="w-36" />
          <CampoTexto label="Vencimento" obrigatorio type="date" value={f.vencimento}
            onChange={(e) => setF({ ...f, vencimento: e.target.value })} envolucro="w-40" />
          <Button disabled={!f.veiculo_id || !f.tipo || !f.valor || !f.vencimento} onClick={async () => {
            try {
              await post('/taxas', { ...f, veiculo_id: Number(f.veiculo_id), valor: Number(f.valor) });
              setF({ veiculo_id: '', tipo: '', descricao: '', valor: '', vencimento: '' });
              setMsg('Taxa cadastrada.');
              recarregar();
            } catch (e) { setFalha(e.message); }
          }}>
            <Plus />Cadastrar
          </Button>
        </BarraFiltros>
      </Secao>

      <Secao titulo="Taxas cadastradas" contador={dados?.length}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Veículo', campo: (t) => placa(t.veiculo_id) },
                { texto: 'Tipo', campo: 'tipo' },
                { texto: 'Valor', campo: 'valor', tipo: 'numero' },
                { texto: 'Vencimento', campo: 'vencimento', tipo: 'data' },
                { texto: 'Situação', campo: (t) => rotuloStatus(situacao(t)) },
                'Pagamento'
              ]}
            dados={dados}
            vazio="Nenhuma taxa cadastrada."
            renderLinha={(t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium">{placa(t.veiculo_id)}</TableCell>
                <TableCell>
                  {t.tipo}
                  {t.descricao && <p className="text-xs text-muted-foreground">{t.descricao}</p>}
                </TableCell>
                <TableCell className="tabular-nums">{fmtMoeda(t.valor)}</TableCell>
                <TableCell className="whitespace-nowrap">{fmtData(t.vencimento)}</TableCell>
                <TableCell><Selo>{situacao(t)}</Selo></TableCell>
                <TableCell>
                  {t.pago_em ? `${fmtData(t.pago_em)} — ${fmtMoeda(t.valor_pago)}` : (
                    <Button size="sm" variant="success" onClick={() => setBaixa(t)}>
                      <CheckCircle2 />Registrar pagamento
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {baixa && (
        <RegistrarPagamento
          titulo={`Registrar pagamento — ${baixa.tipo}`}
          descricao={`${placa(baixa.veiculo_id)} — ${fmtMoeda(baixa.valor)} — vence em ${fmtData(baixa.vencimento)}`}
          valorSugerido={baixa.valor}
          pedirValor
          aoFechar={() => setBaixa(null)}
          aoConfirmar={async ({ comprovante, valorPago }) => {
            await put(`/taxas/${baixa.id}`, {
              pago_em: new Date().toISOString().slice(0, 10),
              valor_pago: valorPago,
              comprovante
            });
            setBaixa(null);
            setMsg('Pagamento registrado.');
            recarregar();
          }} />
      )}
    </div>
  );
}

/**
 * RF028 / RF029 - baixa de pagamento.
 *
 * A baixa só é concluída com o comprovante anexado. O servidor recusa a
 * gravação sem ele, e esta tela antecipa a exigência para o usuário não
 * preencher tudo e tomar o erro no fim.
 */
function RegistrarPagamento({ titulo, descricao, valorSugerido, pedirValor, aoFechar, aoConfirmar }) {
  const [comprovante, setComprovante] = useState(null);
  const [valorPago, setValorPago] = useState(valorSugerido ?? '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const temArquivo = lerAnexos(comprovante).length > 0;

  return (
    <Modal aberto aoFechar={aoFechar} titulo={titulo} descricao={descricao}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button variant="success" disabled={!temArquivo || salvando} onClick={async () => {
            setErro(''); setSalvando(true);
            try { await aoConfirmar({ comprovante, valorPago: Number(valorPago) }); }
            catch (e) { setErro(e.message); } finally { setSalvando(false); }
          }}>
            <CheckCircle2 />Confirmar pagamento
          </Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      {pedirValor && (
        <CampoTexto label="Valor pago (R$)" type="number" step="0.01"
          value={valorPago} onChange={(e) => setValorPago(e.target.value)} />
      )}
      <Anexos label="Comprovante de pagamento" valor={comprovante} aoMudar={setComprovante}
        ajuda="Obrigatório. Anexe o comprovante em imagem ou PDF." />
      {!temArquivo && (
        <p className="text-sm text-muted-foreground">
          A baixa só é registrada com o comprovante anexado.
        </p>
      )}
    </Modal>
  );
}

/* ---------- RF029 / RF030 ---------- */
function Multas() {
  const { dados, erro, recarregar } = usarDados(() => get('/multas'));
  const { dados: veiculos } = usarDados(() => get('/veiculos'));
  const { dados: motoristas } = usarDados(() => get('/usuarios?perfil=MOTORISTA'));
  const { dados: orgaos } = usarDados(() => get('/cadastros_auxiliares?grupo=orgao_transito'));
  const [nova, setNova] = useState(false);
  const [prov, setProv] = useState(null);
  const [anexo, setAnexo] = useState(null);
  const [baixa, setBaixa] = useState(null);
  const [msg, setMsg] = useState('');

  const placa = (id) => (veiculos || []).find((v) => v.id === id)?.placa || `#${id}`;
  const condutor = (id) => (motoristas || []).find((m) => m.id === id)?.nome || '-';

  return (
    <div className="space-y-4">
      <Aviso tipo="destructive">{erro}</Aviso>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <Secao titulo="Multas e infrações" contador={dados?.length}
        acoes={<Button onClick={() => setNova(true)}><Plus />Cadastrar multa</Button>}>
        {!dados ? <Carregando /> : (
          <TabelaSimples
            colunas={[
                { texto: 'Data', campo: 'data', tipo: 'data' },
                { texto: 'Veículo', campo: (m) => placa(m.veiculo_id) },
                { texto: 'Condutor', campo: (m) => condutor(m.condutor_id) },
                { texto: 'Órgão', campo: 'orgao' },
                { texto: 'Infração', campo: 'descricao' },
                { texto: 'Valor', campo: 'valor', tipo: 'numero' },
                { texto: 'Status', campo: (m) => rotuloStatus(m.status) },
                { texto: 'Notificação', campo: (m) => lerAnexos(m.anexo).length, tipo: 'numero' },
                'Ações'
              ]}
            dados={dados}
            vazio="Nenhuma multa cadastrada."
            renderLinha={(m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-nowrap">{fmtData(m.data)}</TableCell>
                <TableCell className="font-medium">{placa(m.veiculo_id)}</TableCell>
                <TableCell>{condutor(m.condutor_id)}</TableCell>
                <TableCell>{m.orgao || '-'}</TableCell>
                <TableCell>{m.descricao}</TableCell>
                <TableCell className="tabular-nums">{fmtMoeda(m.valor)}</TableCell>
                <TableCell><Selo>{m.status}</Selo></TableCell>
                <TableCell>
                  {/* A contagem é o próprio acesso aos anexos, para não somar mais um botão à linha. */}
                  <button type="button" onClick={() => setAnexo(m)}
                    title="Ver ou anexar a notificação da infração"
                    className="inline-flex items-center gap-1 tabular-nums text-sm hover:underline">
                    <Paperclip className="h-3.5 w-3.5 text-muted-foreground" />
                    {lerAnexos(m.anexo).length || 'anexar'}
                  </button>
                </TableCell>
                <TableCell>
                  <Acoes>
                    <Button size="sm" variant="outline" onClick={() => setProv(m)}>Providências</Button>
                    {m.status !== 'PAGA' && (
                      <Button size="sm" variant="success" onClick={() => setBaixa(m)}>
                        <CheckCircle2 />Marcar paga
                      </Button>
                    )}
                  </Acoes>
                </TableCell>
              </TableRow>
            )}
          />
        )}
      </Secao>

      {nova && (
        <FormMulta veiculos={veiculos || []} motoristas={motoristas || []} orgaos={(orgaos || []).map((o) => o.valor)}
          aoFechar={() => setNova(false)} aoSalvar={() => { setNova(false); setMsg('Multa cadastrada.'); recarregar(); }} />
      )}
      {prov && <Providencias multa={prov} placa={placa(prov.veiculo_id)} aoFechar={() => setProv(null)} />}
      {anexo && (
        <AnexosMulta multa={anexo} placa={placa(anexo.veiculo_id)}
          aoFechar={() => setAnexo(null)}
          aoSalvar={() => { setAnexo(null); setMsg('Anexos da multa atualizados.'); recarregar(); }} />
      )}
      {baixa && (
        <RegistrarPagamento
          titulo={`Marcar multa como paga — ${placa(baixa.veiculo_id)}`}
          descricao={`${baixa.descricao || 'Infração'} — ${fmtMoeda(baixa.valor)} — ${fmtData(baixa.data)}`}
          aoFechar={() => setBaixa(null)}
          aoConfirmar={async ({ comprovante }) => {
            await put(`/multas/${baixa.id}`, { status: 'PAGA', comprovante });
            setBaixa(null);
            setMsg('Multa marcada como paga.');
            recarregar();
          }} />
      )}
    </div>
  );
}

function FormMulta({ veiculos, motoristas, orgaos, aoFechar, aoSalvar }) {
  const [f, setF] = useState({
    veiculo_id: '', condutor_id: '', data: '', valor: '', orgao: '', descricao: '',
    vencimento: '', status: 'PENDENTE', anexo: null
  });
  const [erro, setErro] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setV = (k) => (v) => setF({ ...f, [k]: v });

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo="Cadastrar multa / infração"
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button onClick={async () => {
            setErro('');
            try {
              if (!f.veiculo_id || !f.data || !f.valor) throw new Error('Veículo, data e valor são obrigatórios');
              await post('/multas', {
                ...f,
                veiculo_id: Number(f.veiculo_id),
                condutor_id: f.condutor_id ? Number(f.condutor_id) : null,
                valor: Number(f.valor)
              });
              aoSalvar();
            } catch (e) { setErro(e.message); }
          }}>Salvar</Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Linha>
        <CampoSelect label="Veículo" obrigatorio value={f.veiculo_id} onChange={setV('veiculo_id')}
          opcoes={veiculos.map((v) => ({ valor: v.id, texto: `${v.placa} — ${v.modelo}` }))} />
        <CampoSelect label="Condutor identificado" value={f.condutor_id} onChange={setV('condutor_id')}
          opcoes={motoristas.map((m) => ({ valor: m.id, texto: m.nome }))} />
      </Linha>
      <Linha cols={3}>
        <CampoTexto label="Data da infração" obrigatorio type="date" value={f.data} onChange={set('data')} />
        <CampoTexto label="Vencimento" type="date" value={f.vencimento} onChange={set('vencimento')} />
        <CampoTexto label="Valor (R$)" obrigatorio type="number" step="0.01" value={f.valor} onChange={set('valor')} />
      </Linha>
      <Linha>
        <CampoSelect label="Órgão autuador" value={f.orgao} onChange={setV('orgao')} opcoes={orgaos} />
        <CampoSelect label="Status" value={f.status} onChange={setV('status')}
          opcoes={['PENDENTE', 'EM_RECURSO', 'PAGA', 'CANCELADA']} />
      </Linha>
      <CampoArea label="Descrição da infração" value={f.descricao} onChange={set('descricao')} />
      <Anexos label="Notificação da infração" valor={f.anexo} aoMudar={setV('anexo')}
        ajuda="Anexe a notificação recebida, em imagem ou PDF." />
    </Modal>
  );
}

/**
 * RF029 - anexos de uma multa já cadastrada.
 *
 * O mesmo componente usado no cadastro serve aqui; a diferença é que a gravação
 * vai por PUT, e o validador do servidor confere a lista no gancho de edição.
 */
function AnexosMulta({ multa, placa, aoFechar, aoSalvar }) {
  const [valor, setValor] = useState(multa.anexo || null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  return (
    <Modal aberto aoFechar={aoFechar} titulo={`Anexos — multa do veículo ${placa}`}
      descricao={`${multa.descricao || 'Infração'} — ${fmtMoeda(multa.valor)} — ${fmtData(multa.data)}`}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          <Button disabled={salvando} onClick={async () => {
            setErro(''); setSalvando(true);
            try {
              await put(`/multas/${multa.id}`, { anexo: valor });
              aoSalvar();
            } catch (e) { setErro(e.message); } finally { setSalvando(false); }
          }}>Salvar</Button>
        </>
      }>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>
      <Anexos label="Notificação da infração" valor={valor} aoMudar={setValor}
        ajuda="Anexe a notificação recebida, em imagem ou PDF." />
    </Modal>
  );
}

function Providencias({ multa, placa, aoFechar }) {
  const { dados, recarregar } = usarDados(() => get(`/providencias?multa_id=${multa.id}`), [multa.id]);
  const [f, setF] = useState({ descricao: '', data: '', responsavel: '', resultado: '' });
  const [msg, setMsg] = useState('');

  return (
    <Modal largo aberto aoFechar={aoFechar} titulo={`Providências — multa do veículo ${placa}`}
      descricao={`${multa.descricao || 'Infração'} — ${fmtMoeda(multa.valor)} — ${fmtData(multa.data)}`}
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}>
      <Aviso tipo="success" aoFechar={() => setMsg('')}>{msg}</Aviso>

      <TabelaSimples
        colunas={[
          { texto: 'Data', campo: 'data', tipo: 'data' },
          { texto: 'Providência', campo: 'descricao' },
          { texto: 'Responsável', campo: 'responsavel' },
          { texto: 'Resultado', campo: 'resultado' }
        ]}
        dados={dados || []}
        vazio="Nenhuma providência registrada."
        renderLinha={(p) => (
          <TableRow key={p.id}>
            <TableCell className="whitespace-nowrap">{fmtData(p.data)}</TableCell>
            <TableCell>{p.descricao}</TableCell>
            <TableCell>{p.responsavel || '-'}</TableCell>
            <TableCell>{p.resultado || '-'}</TableCell>
          </TableRow>
        )}
      />

      <Bloco titulo="Registrar providência">
        <Linha>
          <CampoTexto label="Data" obrigatorio type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
          <CampoTexto label="Responsável" value={f.responsavel} onChange={(e) => setF({ ...f, responsavel: e.target.value })} />
        </Linha>
        <CampoTexto label="Descrição" obrigatorio value={f.descricao}
          onChange={(e) => setF({ ...f, descricao: e.target.value })}
          placeholder="Ex.: recurso protocolado, pagamento efetuado..." />
        <CampoTexto label="Resultado" value={f.resultado} onChange={(e) => setF({ ...f, resultado: e.target.value })} />
        <Button disabled={!f.descricao || !f.data} onClick={async () => {
          await post('/providencias', { ...f, multa_id: multa.id });
          setF({ descricao: '', data: '', responsavel: '', resultado: '' });
          setMsg('Providência registrada.');
          recarregar();
        }}>
          <Plus />Registrar
        </Button>
      </Bloco>
    </Modal>
  );
}
