import { useRef, useState } from 'react';
import { Car, Loader2, Trash2, Upload } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Aviso } from '../componentes.jsx';

const LARGURA = 800;       // a foto é reduzida para no máximo 800 px de largura
const QUALIDADE = 0.82;    // compressão JPEG
const TAMANHO_MAXIMO = 8 * 1024 * 1024;

/**
 * Reduz a imagem mantendo a proporção e devolve uma data URL em JPEG.
 *
 * Diferente da foto de perfil, aqui o corte quadrado atrapalharia: a foto do
 * veículo é naturalmente deitada, então só a largura é limitada.
 */
function normalizar(origem) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, LARGURA / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', QUALIDADE));
    };
    img.onerror = () => reject(new Error('Não foi possível ler a imagem'));
    img.src = origem;
  });
}

/**
 * RF016 - foto do veículo.
 *
 * Mostra a prévia e os botões de escolher e remover. A imagem é reduzida no
 * navegador antes de virar data URL, para não mandar arquivo grande ao servidor.
 */
export default function FotoVeiculo({ valor, aoMudar, className }) {
  const arquivoRef = useRef(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function selecionar(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!arquivo) return;

    setErro('');
    if (!arquivo.type.startsWith('image/')) return setErro('Escolha um arquivo de imagem.');
    if (arquivo.size > TAMANHO_MAXIMO) return setErro('A imagem deve ter no máximo 8 MB.');

    setOcupado(true);
    try {
      const leitor = new FileReader();
      const bruta = await new Promise((resolve, reject) => {
        leitor.onload = () => resolve(leitor.result);
        leitor.onerror = () => reject(new Error('Falha ao ler o arquivo'));
        leitor.readAsDataURL(arquivo);
      });
      aoMudar(await normalizar(bruta));
    } catch (e) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className={cn('space-y-2', className)}>
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex h-28 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {ocupado ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : valor ? (
            <img src={valor} alt="Foto do veículo" className="h-full w-full object-cover" />
          ) : (
            <Car className="h-8 w-8 text-muted-foreground/40" />
          )}
        </div>

        <div className="space-y-2">
          <Button type="button" variant="outline" size="sm" disabled={ocupado}
            onClick={() => arquivoRef.current?.click()}>
            <Upload />{valor ? 'Trocar foto' : 'Escolher foto'}
          </Button>
          {valor && (
            <Button type="button" variant="ghost" size="sm" onClick={() => aoMudar('')}>
              <Trash2 />Remover
            </Button>
          )}
          <p className="max-w-xs text-xs text-muted-foreground">
            A imagem é reduzida para 800 px de largura antes do envio. Formatos aceitos: JPG, PNG e WebP,
            com até 8 MB.
          </p>
        </div>
      </div>

      <input ref={arquivoRef} type="file" accept="image/*" className="hidden" onChange={selecionar} />
    </div>
  );
}
