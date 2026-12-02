import { useState } from 'react';
import { Upload } from 'lucide-react';

import { post } from '../api.js';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import { Aviso, BarraFiltros, CampoTexto, Secao, TabelaSimples } from '../componentes.jsx';

/** RF024 / RF027 / RNF011 — importação de planilhas CSV com prévia e relatório de erros. */
export default function ImportadorCSV({ tipo, colunas, exemplo }) {
  const [linhas, setLinhas] = useState([]);
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState(null);
  const [nome, setNome] = useState('');

  function lerArquivo(e) {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;
    if (arquivo.size > 10 * 1024 * 1024) { setErro('Arquivo maior que 10 MB'); return; }
    setNome(arquivo.name);
    setErro('');
    setResultado(null);

    const leitor = new FileReader();
    leitor.onload = () => {
      try {
        const texto = String(leitor.result).replace(/\r/g, '').trim();
        const [cabecalho, ...resto] = texto.split('\n');
        const sep = cabecalho.includes(';') ? ';' : ',';
        const cols = cabecalho.split(sep).map((c) => c.trim().toLowerCase());
        const dados = resto.filter((l) => l.trim()).map((l) => {
          const partes = l.split(sep);
          return Object.fromEntries(cols.map((c, i) => [c, (partes[i] || '').trim()]));
        });
        if (dados.length > 10000) throw new Error('Limite de 10.000 registros por importação');
        setLinhas(dados);
      } catch (err) { setErro(err.message); }
    };
    leitor.readAsText(arquivo, 'utf-8');
  }

  async function importar() {
    setErro('');
    try { setResultado(await post(`/importar/${tipo}`, { linhas })); }
    catch (e) { setErro(e.message); }
  }

  return (
    <div className="space-y-4">
      <Secao titulo={`Importar ${tipo} a partir de planilha CSV`}>
        <Aviso tipo="info">
          O arquivo deve estar em CSV (separado por virgula ou ponto e virgula), com a primeira linha
          contendo os nomes das colunas:{' '}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">{colunas.join(', ')}</code>.
          Limite de 10 MB / 10.000 registros.
        </Aviso>

        <details className="mb-4">
          <summary className="cursor-pointer text-sm font-medium">Ver exemplo de arquivo</summary>
          <pre className="mt-2 overflow-x-auto rounded-md bg-muted p-3 text-xs">{exemplo}</pre>
        </details>

        <BarraFiltros className="mb-0">
          <CampoTexto label="Arquivo CSV" type="file" accept=".csv,text/csv" onChange={lerArquivo}
            envolucro="w-72" className="h-auto py-1.5 file:mr-3 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1" />
          <Button disabled={!linhas.length} onClick={importar}>
            <Upload />Importar {linhas.length || ''} registro(s)
          </Button>
        </BarraFiltros>

        <Aviso tipo="destructive" aoFechar={() => setErro('')} className="mt-4">{erro}</Aviso>
        {nome && (
          <p className="mt-3 text-sm text-muted-foreground">
            Arquivo: <span className="font-medium text-foreground">{nome}</span> — {linhas.length} linha(s) lida(s).
          </p>
        )}
      </Secao>

      {linhas.length > 0 && !resultado && (
        <Secao titulo="Prévia dos dados" contador={linhas.length}>
          <TabelaSimples
            colunas={Object.keys(linhas[0])}
            dados={linhas.slice(0, 20)}
            renderLinha={(l, i) => (
              <TableRow key={i}>
                {Object.keys(linhas[0]).map((c) => <TableCell key={c}>{l[c]}</TableCell>)}
              </TableRow>
            )}
          />
          {linhas.length > 20 && (
            <p className="mt-2 text-xs text-muted-foreground">Exibindo as 20 primeiras de {linhas.length} linhas.</p>
          )}
        </Secao>
      )}

      {resultado && (
        <Secao titulo="Resultado da importação">
          <Aviso tipo={resultado.erros.length ? 'warning' : 'success'}>
            {resultado.importados} de {resultado.total} registros importados com sucesso.
            {resultado.erros.length > 0 && ` ${resultado.erros.length} linha(s) com erro.`}
          </Aviso>
          {resultado.erros.length > 0 && (
            <TabelaSimples
              colunas={['Linha', 'Erro']}
              dados={resultado.erros}
              renderLinha={(e, i) => (
                <TableRow key={i}>
                  <TableCell>{e.linha}</TableCell>
                  <TableCell>{e.erro}</TableCell>
                </TableRow>
              )}
            />
          )}
        </Secao>
      )}
    </div>
  );
}
