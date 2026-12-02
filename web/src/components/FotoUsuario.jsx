import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Aviso, Modal } from '../componentes.jsx';
import Avatar from './Avatar.jsx';

const LADO = 320;          // a foto é normalizada para 320x320
const QUALIDADE = 0.85;    // compressão JPEG
const TAMANHO_MAXIMO = 8 * 1024 * 1024;

/**
 * Reduz a imagem a um quadrado de 320x320, recortando pelo centro,
 * e devolve uma data URL em JPEG. Evita enviar arquivos grandes ao servidor.
 */
function normalizar(origem) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const lado = Math.min(img.width, img.height);
      const x = (img.width - lado) / 2;
      const y = (img.height - lado) / 2;

      const canvas = document.createElement('canvas');
      canvas.width = LADO;
      canvas.height = LADO;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, x, y, lado, lado, 0, 0, LADO, LADO);
      resolve(canvas.toDataURL('image/jpeg', QUALIDADE));
    };
    img.onerror = () => reject(new Error('Não foi possível ler a imagem'));
    img.src = origem;
  });
}

/**
 * RF003 - foto de perfil do usuário.
 *
 * A própria foto é o botão: ao clicar nela abre a janela de edição, com a
 * imagem ampliada e as opções de enviar arquivo, tirar foto pela webcam ou
 * remover. A imagem é recortada, reduzida e comprimida no navegador antes
 * de ser enviada ao servidor.
 */
export default function FotoUsuario({ foto, nome, aoAlterar, ocupado, tamanho = 'h-24 w-24' }) {
  const [aberto, setAberto] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label={foto ? 'Alterar foto de perfil' : 'Adicionar foto de perfil'}
        title={foto ? 'Alterar foto de perfil' : 'Adicionar foto de perfil'}
      >
        <Avatar foto={foto} nome={nome} className={tamanho} tamanhoTexto="text-2xl" />

        <span className={cn(
          'absolute inset-0 flex flex-col items-center justify-center gap-0.5 rounded-full',
          'bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100'
        )}>
          {ocupado
            ? <Loader2 className="h-5 w-5 animate-spin" />
            : (
              <>
                <Camera className="h-5 w-5" />
                <span className="text-[10px] font-medium leading-none">Alterar</span>
              </>
            )}
        </span>
      </button>

      <ModalFoto
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        foto={foto}
        nome={nome}
        ocupado={ocupado}
        aoAlterar={aoAlterar}
      />
    </>
  );
}

/** Janela de edição da foto: prévia ampliada e as três opções. */
function ModalFoto({ aberto, aoFechar, foto, nome, ocupado, aoAlterar }) {
  const [erro, setErro] = useState('');
  const [camera, setCamera] = useState(false);
  const arquivoRef = useRef(null);

  useEffect(() => {
    if (!aberto) { setErro(''); setCamera(false); }
  }, [aberto]);

  /* Não é async: a espera acontece dentro do onload do leitor, não aqui. */
  function selecionarArquivo(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = '';
    if (!arquivo) return;

    setErro('');
    if (!arquivo.type.startsWith('image/')) {
      setErro('Selecione um arquivo de imagem (JPG, PNG ou WEBP).');
      return;
    }
    if (arquivo.size > TAMANHO_MAXIMO) {
      setErro('A imagem escolhida passa de 8 MB. Escolha uma menor.');
      return;
    }

    const leitor = new FileReader();
    leitor.onload = async () => {
      try {
        await aoAlterar(await normalizar(leitor.result));
        aoFechar();
      } catch (err) {
        setErro(err.message);
      }
    };
    leitor.onerror = () => setErro('Falha ao ler o arquivo.');
    leitor.readAsDataURL(arquivo);
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Foto de perfil"
      descricao="A imagem é recortada em quadrado e reduzida automaticamente antes do envio."
      rodape={<Button variant="outline" onClick={aoFechar}>Fechar</Button>}
    >
      <Aviso tipo="destructive" aoFechar={() => setErro('')}>{erro}</Aviso>

      <div className="flex flex-col items-center gap-5 py-2">
        <div className="relative">
          <Avatar foto={foto} nome={nome} className="h-40 w-40" tamanhoTexto="text-5xl" />
          {ocupado && (
            <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white">
              <Loader2 className="h-7 w-7 animate-spin" />
            </span>
          )}
        </div>

        <p className="text-center text-sm text-muted-foreground">
          {foto ? 'Escolha uma nova imagem ou remova a atual.' : 'Este perfil ainda não tem foto.'}
        </p>

        <div className="grid w-full max-w-xs gap-2">
          <Button variant="outline" disabled={ocupado} onClick={() => arquivoRef.current?.click()}>
            <Upload />Enviar arquivo do computador
          </Button>
          <Button variant="outline" disabled={ocupado} onClick={() => { setErro(''); setCamera(true); }}>
            <Camera />Tirar foto agora
          </Button>
          {foto && (
            <Button variant="ghost" disabled={ocupado}
              onClick={async () => { await aoAlterar(''); aoFechar(); }}>
              <Trash2 />Remover foto
            </Button>
          )}
        </div>

        <input ref={arquivoRef} type="file" accept="image/png,image/jpeg,image/webp"
          className="hidden" onChange={selecionarArquivo} />
      </div>

      <ModalCamera
        aberto={camera}
        aoFechar={() => setCamera(false)}
        aoCapturar={async (imagem) => {
          setCamera(false);
          try {
            await aoAlterar(await normalizar(imagem));
            aoFechar();
          } catch (err) {
            setErro(err.message);
          }
        }}
      />
    </Modal>
  );
}

/** Captura pela webcam, com prévia antes de confirmar. */
function ModalCamera({ aberto, aoFechar, aoCapturar }) {
  const videoRef = useRef(null);
  const fluxoRef = useRef(null);
  const [erro, setErro] = useState('');
  const [previa, setPrevia] = useState('');
  const [pronta, setPronta] = useState(false);

  useEffect(() => {
    if (!aberto) return undefined;

    let cancelado = false;
    setErro('');
    setPrevia('');
    setPronta(false);

    async function ligar() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErro('Este navegador não permite acesso a câmera.');
        return;
      }
      try {
        const fluxo = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
          audio: false
        });
        if (cancelado) {
          fluxo.getTracks().forEach((t) => t.stop());
          return;
        }
        fluxoRef.current = fluxo;

        /*
         * O elemento <video> só existe depois que o Modal monta o conteúdo, e
         * isso pode acontecer depois da permissão ser concedida. Sem esta
         * espera, o fluxo era obtido mas nunca chegava ao elemento, e a tela
         * ficava parada em "Iniciando a câmera..." com o botão desabilitado.
         */
        for (let tentativa = 0; tentativa < 40 && !videoRef.current; tentativa++) {
          await new Promise((r) => setTimeout(r, 50));
          if (cancelado) break;
        }
        if (cancelado) {
          fluxo.getTracks().forEach((t) => t.stop());
          return;
        }
        if (!videoRef.current) {
          setErro('Não foi possível exibir a imagem da câmera. Feche e abra a janela novamente.');
          fluxo.getTracks().forEach((t) => t.stop());
          return;
        }

        videoRef.current.srcObject = fluxo;
        await videoRef.current.play().catch(() => {});
        setPronta(true);
      } catch (e) {
        const mensagens = {
          NotAllowedError: 'Permissão de câmera negada. Autorize o acesso pelo icone na barra de endereço do navegador.',
          NotFoundError: 'Nenhuma câmera encontrada neste computador.',
          NotReadableError: 'A câmera está sendo usada por outro programa.'
        };
        setErro(mensagens[e.name] || `Não foi possível abrir a câmera: ${e.message}`);
      }
    }

    ligar();

    return () => {
      cancelado = true;
      fluxoRef.current?.getTracks().forEach((t) => t.stop());
      fluxoRef.current = null;
    };
  }, [aberto]);

  function capturar() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    setPrevia(canvas.toDataURL('image/jpeg', 0.92));
  }

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Tirar foto"
      descricao={previa ? 'Confira o resultado antes de usar a foto.' : 'Posicione-se e clique em Capturar.'}
      rodape={
        <>
          <Button variant="outline" onClick={aoFechar}>Cancelar</Button>
          {previa
            ? (
              <>
                <Button variant="secondary" onClick={() => setPrevia('')}>
                  <RefreshCw />Tirar outra
                </Button>
                <Button onClick={() => aoCapturar(previa)}>Usar esta foto</Button>
              </>
            )
            : <Button onClick={capturar} disabled={!pronta}><Camera />Capturar</Button>}
        </>
      }
    >
      <Aviso tipo="destructive">{erro}</Aviso>

      {!erro && (
        <div className="mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-lg border bg-muted">
          {previa
            ? <img src={previa} alt="Prévia da foto" className="h-full w-full object-cover" />
            : <video ref={videoRef} playsInline muted className="h-full w-full -scale-x-100 object-cover" />}
        </div>
      )}

      {!erro && !pronta && !previa && (
        <p className="text-center text-sm text-muted-foreground">Iniciando a câmera...</p>
      )}
    </Modal>
  );
}
