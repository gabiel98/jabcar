/**
 * Relatórios gerenciais da frota (RF038 a RF042).
 *
 * Cinco recortes sobre o mesmo período: consumo de combustível com desvio
 * por veículo, pendências de taxas e multas, estado da frota, gastos com
 * manutenção e movimentação dos veículos. Todos imprimíveis em PDF pelo
 * próprio navegador.
 */
import { useState } from 'react';
import { Printer } from 'lucide-react';

import { get, fmtData, fmtDataHora, fmtMoeda, fmtNum, somar } from '../api.js';
import { rotuloStatus } from '../rotulos.js';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Aviso, Barras, BarraFiltros, CampoTexto, Carregando, Grade, Metrica,
  Secao, Selo, TabelaSimples, usarDados
} from '../componentes.jsx';

const RELATORIOS = [
  { id: 'consumo', nome: 'Consumo de combustível' },
  { id: 'pendencias', nome: 'Taxas e multas pendentes' },
  { id: 'frota', nome: 'Estado da frota' },
  { id: 'manutencao', nome: 'Gastos com manutenção' },
  { id: 'movimentacao', nome: 'Movimentação de veículos' }
];

const hoje = new Date().toISOString().slice(0, 10);
const umAnoAtras = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);

export default function Relatorios() {
  const [rel, setRel] = useState('consumo');
  const [periodo, setPeriodo] = useState({ de: umAnoAtras, ate: hoje });
  const q = `de=${periodo.de}&ate=${periodo.ate}`;
  const { dados, erro } = usarDados(() => get(`/relatorios/${rel}?${q}`), [rel, q]);

  return (
    <Tabs value={rel} onValueChange={setRel}>
      <TabsList className="w-full flex-wrap sm:w-auto">
        {RELATORIOS.map((r) => <TabsTrigger key={r.id} value={r.id}>{r.nome}</TabsTrigger>)}
      </TabsList>

      <BarraFiltros className="mt-4">
        <CampoTexto label="Período de" type="date" value={periodo.de}
          onChange={(e) => setPeriodo({ ...periodo, de: e.target.value })} envolucro="w-40" />
        <CampoTexto label="até" type="date" value={periodo.ate}
          onChange={(e) => setPeriodo({ ...periodo, ate: e.target.value })} envolucro="w-40" />
        <div className="flex-1" />
        <Button variant="outline" onClick={() => window.print()}><Printer />Imprimir / salvar PDF</Button>
      </BarraFiltros>

      <Aviso tipo="destructive">{erro}</Aviso>

      <TabsContent value={rel} forceMount className="space-y-4">
        {!dados ? <Carregando linhas={6} /> : (
          <>
            {rel === 'consumo' && <Consumo d={dados} />}
            {rel === 'pendencias' && <Pendencias d={dados} />}
            {rel === 'frota' && <Frota d={dados} />}
            {rel === 'manutencao' && <ManutencaoRel d={dados} />}
            {rel === 'movimentacao' && <Movimentacao d={dados} />}
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}

function Consumo({ d }) {
  return (
    <div className="space-y-4">
      <Grade cols={3}>
        <Metrica titulo="Média da frota (km/l)" valor={fmtNum(d.media_frota, 2)} cor="azul" />
        <Metrica titulo="Gasto total no período" valor={fmtMoeda(d.total_gasto)} cor="vermelho" />
        <Metrica titulo="Veículos analisados" valor={d.veiculos.length} cor="verde" />
      </Grade>

      <Secao titulo="Consumo por veículo (km/l)">
        <Barras dados={d.veiculos.map((v) => ({ rotulo: `${v.placa} ${v.modelo}`, valor: v.consumo_km_l }))}
          formatar={(v) => `${fmtNum(v, 2)} km/l`} />
      </Secao>

      <Secao titulo="Detalhamento">
        <TabelaSimples
          colunas={['Veículo', 'Abastec.', 'Litros', 'KM rodados', 'km/l', 'Desvio da média', 'Custo/km', 'Gasto']}
          dados={d.veiculos}
          vazio="Nenhum abastecimento no período."
          renderLinha={(v) => (
            <TableRow key={v.id}>
              <TableCell>
                {v.placa}
                <p className="text-xs text-muted-foreground">{v.modelo}</p>
              </TableCell>
              <TableCell className="tabular-nums">{v.abastecimentos}</TableCell>
              <TableCell className="tabular-nums">{fmtNum(v.litros, 1)}</TableCell>
              <TableCell className="tabular-nums">{fmtNum(v.km_rodados)}</TableCell>
              <TableCell className="font-semibold tabular-nums">{fmtNum(v.consumo_km_l, 2)}</TableCell>
              <TableCell>
                <Selo tipo={v.desvio_percentual < -10 ? 'alto' : v.desvio_percentual > 10 ? 'aprovada' : 'neutro'}>
                  {v.desvio_percentual > 0 ? '+' : ''}{fmtNum(v.desvio_percentual, 1)}%
                </Selo>
              </TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(v.custo_por_km)}</TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(v.gasto)}</TableCell>
            </TableRow>
          )}
        />
      </Secao>
    </div>
  );
}

function Pendencias({ d }) {
  const totalTaxas = somar(d.taxas, 'valor');
  const totalMultas = somar(d.multas, 'valor');

  return (
    <div className="space-y-4">
      <Grade cols={3}>
        <Metrica titulo="Taxas em aberto" valor={fmtMoeda(totalTaxas)} cor="amarelo" />
        <Metrica titulo="Multas em aberto" valor={fmtMoeda(totalMultas)} cor="vermelho" />
        <Metrica titulo="Total geral" valor={fmtMoeda(totalTaxas + totalMultas)} cor="roxo" />
      </Grade>

      <Secao titulo="Taxas a vencer / vencidas" contador={d.taxas.length}>
        <TabelaSimples
          colunas={['Veículo', 'Tipo', 'Valor', 'Vencimento', 'Dias restantes']}
          dados={d.taxas}
          vazio="Nenhuma taxa pendente no período."
          renderLinha={(t) => (
            <TableRow key={t.id}>
              <TableCell className="font-medium">{t.placa}</TableCell>
              <TableCell>{t.tipo}</TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(t.valor)}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtData(t.vencimento)}</TableCell>
              <TableCell>
                <Selo tipo={t.dias_restantes < 0 ? 'alto' : t.dias_restantes < 15 ? 'pendente' : 'neutro'}>
                  {t.dias_restantes < 0
                    ? `${Math.abs(Math.round(t.dias_restantes))} dias em atraso`
                    : `${Math.round(t.dias_restantes)} dias`}
                </Selo>
              </TableCell>
            </TableRow>
          )}
        />
      </Secao>

      <Secao titulo="Multas não quitadas" contador={d.multas.length}>
        <TabelaSimples
          colunas={['Veículo', 'Condutor', 'Infração', 'Órgão', 'Valor', 'Vencimento', 'Status']}
          dados={d.multas}
          vazio="Nenhuma multa pendente."
          renderLinha={(m) => (
            <TableRow key={m.id}>
              <TableCell className="font-medium">{m.placa}</TableCell>
              <TableCell>{m.condutor || '-'}</TableCell>
              <TableCell>{m.descricao}</TableCell>
              <TableCell>{m.orgao}</TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(m.valor)}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtData(m.vencimento)}</TableCell>
              <TableCell><Selo>{m.status}</Selo></TableCell>
            </TableRow>
          )}
        />
      </Secao>
    </div>
  );
}

function Frota({ d }) {
  return (
    <div className="space-y-4">
      <Grade cols={4}>
        <Metrica titulo="Veículos ativos" valor={d.total} cor="azul" />
        <Metrica titulo="Idade média (anos)" valor={fmtNum(d.idade_media, 1)} cor="roxo" />
        <Metrica titulo="KM total da frota" valor={fmtNum(d.km_total)} cor="verde" />
        <Metrica titulo="Em manutenção"
          valor={d.por_situacao.find((s) => s.situacao === 'MANUTENCAO')?.total || 0} cor="vermelho" />
      </Grade>

      <Grade cols={3}>
        <Secao titulo="Por situação">
          {/* O código vem do banco sem acento; a tela mostra o rótulo traduzido. */}
          <Barras dados={d.por_situacao.map((s) => ({ rotulo: rotuloStatus(s.situacao), valor: s.total }))} />
        </Secao>
        <Secao titulo="Por categoria">
          <Barras dados={d.por_categoria.map((s) => ({ rotulo: s.categoria, valor: s.total }))} />
        </Secao>
        <Secao titulo="Por combustível">
          <Barras dados={d.por_combustivel.map((s) => ({ rotulo: s.combustivel, valor: s.total }))} />
        </Secao>
      </Grade>

      <Secao titulo="Relação de veículos" contador={d.veiculos.length}>
        <TabelaSimples
          colunas={['Placa', 'Veículo', 'Ano', 'Lugares', 'KM', 'Situação']}
          dados={d.veiculos}
          renderLinha={(v) => (
            <TableRow key={v.id}>
              <TableCell className="font-medium">{v.placa}</TableCell>
              <TableCell>{v.marca} {v.modelo}</TableCell>
              <TableCell>{v.ano}</TableCell>
              <TableCell className="tabular-nums">{v.capacidade}</TableCell>
              <TableCell className="tabular-nums">{fmtNum(v.km_atual)}</TableCell>
              <TableCell><Selo>{v.situacao}</Selo></TableCell>
            </TableRow>
          )}
        />
      </Secao>
    </div>
  );
}

function ManutencaoRel({ d }) {
  return (
    <div className="space-y-4">
      <Grade cols={3}>
        <Metrica titulo="Gasto total no período" valor={fmtMoeda(d.total)} cor="vermelho" />
        <Metrica titulo="Veículos com manutenção" valor={d.por_veiculo.length} cor="azul" />
        <Metrica titulo="Custo médio por veículo"
          valor={fmtMoeda(d.por_veiculo.length ? d.total / d.por_veiculo.length : 0)} cor="roxo" />
      </Grade>

      <Grade cols={2}>
        <Secao titulo="Gasto por veículo">
          <Barras dados={d.por_veiculo.map((v) => ({ rotulo: `${v.placa} ${v.modelo}`, valor: v.total }))} formatar={fmtMoeda} />
        </Secao>
        <Secao titulo="Gasto por mês">
          <Barras dados={d.por_mes.map((m) => ({ rotulo: m.mes, valor: m.total }))} formatar={fmtMoeda} />
        </Secao>
      </Grade>

      <Secao titulo="Preventiva x corretiva">
        <TabelaSimples
          colunas={['Tipo', 'Quantidade', 'Custo total', 'Custo médio']}
          dados={d.por_tipo}
          renderLinha={(t) => (
            <TableRow key={t.tipo}>
              <TableCell><Selo tipo={t.tipo === 'CORRETIVA' ? 'medio' : 'aprovada'}>{t.tipo}</Selo></TableCell>
              <TableCell className="tabular-nums">{t.qtd}</TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(t.total)}</TableCell>
              <TableCell className="tabular-nums">{fmtMoeda(t.total / t.qtd)}</TableCell>
            </TableRow>
          )}
        />
      </Secao>
    </div>
  );
}

function Movimentacao({ d }) {
  return (
    <div className="space-y-4">
      <Grade cols={3}>
        <Metrica titulo="Viagens no período" valor={d.total_viagens} cor="azul" />
        <Metrica titulo="KM percorridos" valor={fmtNum(d.km_total)} cor="verde" />
        <Metrica titulo="Média por viagem"
          valor={`${fmtNum(d.total_viagens ? d.km_total / d.total_viagens : 0, 1)} km`} cor="roxo" />
      </Grade>

      <Secao titulo="Saídas e retornos" contador={d.viagens.length}>
        <TabelaSimples
          colunas={['Saída', 'Retorno', 'Veículo', 'Motorista', 'Destino', 'KM ini/fim', 'Percorrido', 'Pax', 'Status']}
          dados={d.viagens}
          vazio="Nenhuma movimentação no período."
          renderLinha={(v) => (
            <TableRow key={v.id}>
              <TableCell className="whitespace-nowrap">{fmtDataHora(v.data_saida)}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtDataHora(v.data_retorno)}</TableCell>
              <TableCell>{v.placa}</TableCell>
              <TableCell>{v.motorista}</TableCell>
              <TableCell>
                {v.destino}
                {v.solicitacao && <p className="text-xs text-muted-foreground">{v.solicitacao}</p>}
              </TableCell>
              <TableCell className="tabular-nums">{v.km_inicial ?? '-'} / {v.km_final ?? '-'}</TableCell>
              <TableCell className="tabular-nums">{v.km_percorrido > 0 ? `${fmtNum(v.km_percorrido)} km` : '-'}</TableCell>
              {/*
                * RF055 - a preferência do passageiro aparece aqui, e não só na
                * lista de embarque: quem lê o relatório precisa enxergar que a
                * viagem levava alguém com necessidade especial.
                */}
              <TableCell className="tabular-nums">
                {v.passageiros || 0}
                {v.passageiros_com_necessidades > 0 && (
                  <p className="text-xs font-normal text-destructive">
                    {v.passageiros_com_necessidades} com necessidade especial
                  </p>
                )}
              </TableCell>
              <TableCell><Selo>{v.status}</Selo></TableCell>
            </TableRow>
          )}
        />
      </Secao>
    </div>
  );
}
