import { useRef, useState } from 'react';
import { FileText, Image as Icone, Loader2, Paperclip, Trash2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Aviso } from '../componentes.jsx';

/*
 * RF019 / RF029 / RF044 - anexos de um registro.
 *
 * Os arquivos ficam na própria coluna `anexo` (MEDIUMTEXT) como um JSON com a
 * lista de { nome, tipo, tamanho, dados }. Isso evita criar uma tabela nova e
 * um servidor de arquivos, o que estaria fora do escopo do protótipo, sem
 * deixar de atender ao critério de aceitação.
 */

const LARGURA_IMAGEM = 1280;
const QUALIDADE = 0.8;
const MAXIMO_ARQUIVO = 1 * 1024 * 1024;   // 1 MB por arquivo
const MAXIMO_TOTAL = 2 * 1024 * 1024;     // 2 MB somados
const TIPOS = ['image/', 'application/pdf'];

/** Converte a lista guardada em texto de volta para array, tolerando lixo. */
export function lerAnexos(valor) {
  if (!valor) return [];
  if (Array.isArray(valor)) return valor;
  try {
    const lista = JSON.parse(valor);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

export const gravarAnexos = (lista) => (lista.length ? JSON.stringify(lista) : null);

const formatarTamanho = (bytes) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

/** Reduz a imagem antes de guardar; documentos vão como estão. */
function reduzirImagem(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.width <= LARGURA_IMAGEM) return resolve(dataUrl);
      const escala = LARGURA_IMAGEM / img.width;
      const canvas = document.createElement('canvas');
      canvas.width = LARGURA_IMAGEM;
      canvas.height = Math.round(img.height * escala);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', QUALIDADE));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Campo de anexos.
 *
 * @param valor    JSON guardado no registro (ou array já lido)
 * @param aoMudar  recebe o JSON pronto para gravar, ou null quando esvazia
 */
/**
 * `somenteLeitura` serve às telas de consulta: a lista continua clicável para
 * abrir cada arquivo, mas sem o botão de enviar e sem a lixeira. Evita um
 * segundo componente só para exibir o que já foi anexado.
 */
export default function Anexos({ valor, aoMudar, label = 'Anexos', ajuda, className, somenteLeitura }) {
  const arquivoRef = useRef(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const lista = lerAnexos(valor);

  const totalAtual = lista.reduce((soma, a) => soma + (a.tamanho || 0), 0);

  async function selecionar(evento) {
    const arquivos = [...(evento.target.files || [])];
    evento.target.value = '';
    if (!arquivos.length) return;

    setErro('');
    setOcupado(true);
    const novos = [...lista];
    const recusados = [];

    for (const arquivo of arquivos) {
      if (!TIPOS.some((t) => arquivo.type.startsWith(t))) {
        recusados.push(`${arquivo.name}: só imagens e PDF`);
        continue;
      }
      if (arquivo.size > MAXIMO_ARQUIVO) {
        recusados.push(`${arquivo.name}: passa de ${formatarTamanho(MAXIMO_ARQUIVO)}`);
        continue;
      }
      const somado = novos.reduce((s, a) => s + (a.tamanho || 0), 0) + arquivo.size;
      if (somado > MAXIMO_TOTAL) {
        recusados.push(`${arquivo.name}: o total passaria de ${formatarTamanho(MAXIMO_TOTAL)}`);
        continue;
      }

      try {
        const leitor = new FileReader();
        const bruto = await new Promise((resolve, reject) => {
          leitor.onload = () => resolve(leitor.result);
          leitor.onerror = () => reject(new Error('falha ao ler'));
          leitor.readAsDataURL(arquivo);
        });
        const dados = arquivo.type.startsWith('image/') ? await reduzirImagem(bruto) : bruto;
        novos.push({
          nome: arquivo.name,
          tipo: arquivo.type,
          tamanho: Math.round(dados.length * 0.75),
          dados
        });
      } catch {
        recusados.push(`${arquivo.name}: não foi possível ler o arquivo`);
      }
    }

    setOcupado(false);
    if (recusados.length) setErro(recusados.join(' · '));
    if (novos.length !== lista.length) aoMudar(gravarAnexos(novos));
  }

  const remover = (i) => aoMudar(gravarAnexos(lista.filter((_, j) => j !== i)));

  const abrir = (anexo) => {
    const aba = window.open();
    if (!aba) return;
    aba.document.write(
      anexo.tipo.startsWith('image/')
        ? `<img src="${anexo.dados}" style="max-width:100%">`
        : `<iframe src="${anexo.dados}" style="border:0;width:100%;height:100%"></iframe>`);
    aba.document.title = anexo.nome;
  };

  return (
    <div className={cn('space-y-2', className)}>
      {label && (
        <p className="text-sm font-medium">
          {label}
          {!!lista.length && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {lista.length} arquivo{lista.length > 1 ? 's' : ''} · {formatarTamanho(totalAtual)}
            </span>
          )}
        </p>
      )}

      <Aviso tipo="warning" aoFechar={() => setErro('')}>{erro}</Aviso>

      {!!lista.length && (
        <ul className="divide-y rounded-md border">
          {lista.map((a, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-2">
              {a.tipo?.startsWith('image/')
                ? <Icone className="h-4 w-4 shrink-0 text-muted-foreground" />
                : <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <button type="button" onClick={() => abrir(a)}
                className="min-w-0 flex-1 truncate text-left text-sm hover:underline">
                {a.nome}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">{formatarTamanho(a.tamanho)}</span>
              {!somenteLeitura && (
                <Button type="button" size="sm" variant="ghost" aria-label={`Remover ${a.nome}`}
                  onClick={() => remover(i)}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {somenteLeitura ? (
        !lista.length && <p className="text-sm text-muted-foreground">Nenhum arquivo anexado.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={ocupado}
              onClick={() => arquivoRef.current?.click()}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Paperclip />}
              {lista.length ? 'Anexar mais' : 'Anexar arquivo'}
            </Button>
            <p className="text-xs text-muted-foreground">
              {ajuda || `Fotos e PDF, até ${formatarTamanho(MAXIMO_ARQUIVO)} cada e ${formatarTamanho(MAXIMO_TOTAL)} no total.`}
            </p>
          </div>

          <input ref={arquivoRef} type="file" multiple accept="image/*,application/pdf"
            className="hidden" onChange={selecionar} />
        </>
      )}
    </div>
  );
}
