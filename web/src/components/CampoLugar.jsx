import { useEffect, useId, useRef, useState } from 'react';
import { MapPin, Loader2 } from 'lucide-react';
import { get } from '../api.js';
import { Envolucro, usarAtraso } from '../componentes.jsx';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * RF030 - campo de local com sugestão de endereço.
 *
 * Funciona como um campo de texto comum e acrescenta uma lista de sugestões
 * enquanto se digita. A diferença importa: o valor continua sendo texto
 * livre, e quem souber o nome do lugar pode escrever e ignorar a lista.
 *
 * Isso não é indecisão de desenho. Obrigar a escolher da lista quebraria o
 * registro de lugares que o OpenStreetMap não conhece, e no interior de
 * Roraima isso inclui comunidades, vicinais e pontos de referência que não
 * têm nome oficial em base nenhuma. Um sistema de frota que recusa "Vicinal
 * 12, altura do km 30" não serve para a frota que ele atende.
 *
 * O que a sugestão resolve é a dispersão: sem ela, o mesmo destino aparece
 * escrito de cinco formas e o relatório de movimentação conta cinco
 * destinos onde há um.
 */
export function CampoLugar({
  label, ajuda, obrigatorio, envolucro, className,
  value, onChange, onEscolher, placeholder, ...props
}) {
  const id = useId();
  const [sugestoes, setSugestoes] = useState([]);
  const [aberta, setAberta] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [indice, setIndice] = useState(-1);
  const [falhou, setFalhou] = useState(false);
  const caixa = useRef(null);

  /*
   * O texto digitado só vira busca depois da pausa.
   *
   * Sem o atraso, cada tecla é uma chamada ao serviço externo. Além de
   * desperdício, as respostas voltam fora de ordem e a lista pisca com
   * resultados de prefixos anteriores — o efeito é de um campo que se
   * comporta de forma errática enquanto se escreve.
   */
  const termo = usarAtraso(value, 450);

  /* Guarda o que foi escolhido, para não reabrir a lista logo em seguida. */
  const escolhido = useRef('');

  useEffect(() => {
    const consulta = String(termo || '').trim();
    if (consulta.length < 3 || consulta === escolhido.current) {
      setSugestoes([]);
      return;
    }

    let vivo = true;
    setBuscando(true);
    setFalhou(false);
    get(`/lugares?q=${encodeURIComponent(consulta)}`)
      .then((lista) => {
        if (!vivo) return;
        setSugestoes(lista || []);
        setIndice(-1);
        /*
         * Lista vazia depois de uma busca real significa que o serviço não
         * respondeu ou não conhece o lugar. A interface diz isso em uma
         * linha discreta, em vez de simplesmente não mostrar nada: sem o
         * aviso, quem digita fica esperando uma sugestão que não vem.
         */
        if (!lista || !lista.length) setFalhou(true);
      })
      .catch(() => { if (vivo) { setSugestoes([]); setFalhou(true); } })
      .finally(() => { if (vivo) setBuscando(false); });

    return () => { vivo = false; };
  }, [termo]);

  /* Fecha a lista ao clicar fora. */
  useEffect(() => {
    const fora = (e) => {
      if (caixa.current && !caixa.current.contains(e.target)) setAberta(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  const escolher = (s) => {
    escolhido.current = s.texto;
    onChange?.({ target: { value: s.texto } });
    onEscolher?.(s);
    setAberta(false);
    setSugestoes([]);
  };

  /*
   * Teclado: setas percorrem, Enter escolhe, Esc fecha.
   *
   * Sem isto o campo seria inoperável sem mouse, o que contraria o RNF010 —
   * e a lista flutuante é justamente o tipo de elemento que o teclado não
   * alcança por acidente.
   */
  const aoTeclar = (e) => {
    if (!aberta || !sugestoes.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndice((i) => (i + 1) % sugestoes.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndice((i) => (i <= 0 ? sugestoes.length - 1 : i - 1));
    } else if (e.key === 'Enter' && indice >= 0) {
      e.preventDefault();
      escolher(sugestoes[indice]);
    } else if (e.key === 'Escape') {
      setAberta(false);
    }
  };

  const mostrar = aberta && (sugestoes.length > 0 || buscando || falhou);

  return (
    <Envolucro label={label} ajuda={ajuda} obrigatorio={obrigatorio} htmlFor={id} className={envolucro}>
      <div className="relative" ref={caixa}>
        <Input
          id={id}
          className={cn('pr-9', className)}
          value={value ?? ''}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={mostrar}
          aria-autocomplete="list"
          aria-controls={`${id}-lista`}
          onChange={(e) => { escolhido.current = ''; setAberta(true); onChange?.(e); }}
          onFocus={() => setAberta(true)}
          onKeyDown={aoTeclar}
          {...props}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
          {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
        </span>

        {mostrar && (
          <ul
            id={`${id}-lista`}
            role="listbox"
            className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover p-1 shadow-md"
          >
            {buscando && !sugestoes.length && (
              <li className="px-3 py-2 text-sm text-muted-foreground">Procurando…</li>
            )}
            {!buscando && falhou && !sugestoes.length && (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                Nenhum endereço encontrado. Pode escrever o local à mão.
              </li>
            )}
            {sugestoes.map((s, i) => (
              <li key={`${s.texto}-${i}`} role="option" aria-selected={i === indice}>
                <button
                  type="button"
                  onMouseEnter={() => setIndice(i)}
                  onClick={() => escolher(s)}
                  className={cn(
                    'flex w-full items-start gap-2 rounded-sm px-3 py-2 text-left text-sm',
                    i === indice ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                  )}
                >
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">{s.texto}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Envolucro>
  );
}
