import { useState } from 'react';
import { Bell, BellRing, CheckCheck, Inbox } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { post, fmtDataHora } from '../api.js';

const LIMITE = 6;

/**
 * Sino do cabeçalho.
 *
 * Abre um painel com as notificações mais recentes e um atalho para a
 * lista completa, que fica em Meu perfil.
 */
export default function SinoNotificacoes({ notificacoes = [], aoRecarregar }) {
  const navegar = useNavigate();
  const [aberto, setAberto] = useState(false);
  const naoLidas = notificacoes.filter((n) => !n.lida).length;
  const recentes = notificacoes.slice(0, LIMITE);

  async function marcarLidas() {
    await post('/notificacoes/ler');
    aoRecarregar?.();
  }

  return (
    <DropdownMenu open={aberto} onOpenChange={setAberto}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={naoLidas ? `Notificações, ${naoLidas} não lidas` : 'Notificações'}
        >
          {naoLidas ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          {naoLidas > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
              {naoLidas > 9 ? '9+' : naoLidas}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <div>
            <p className="text-sm font-semibold">Notificações</p>
            <p className="text-xs text-muted-foreground">
              {naoLidas ? `${naoLidas} não lida${naoLidas > 1 ? 's' : ''}` : 'Nenhuma pendente'}
            </p>
          </div>
          {naoLidas > 0 && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={marcarLidas}>
              <CheckCheck />Marcar lidas
            </Button>
          )}
        </div>

        <Separator />

        {recentes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <Inbox className="h-7 w-7 text-muted-foreground opacity-40" />
            <p className="text-sm text-muted-foreground">Você não tem notificações.</p>
          </div>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rolagem-fina">
            {recentes.map((n) => (
              <li
                key={n.id}
                className={cn('px-3 py-2.5', !n.lida && 'bg-primary/[0.04]')}
              >
                <div className="flex items-start gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                      n.lida ? 'bg-transparent' : 'bg-primary'
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-sm leading-snug', !n.lida && 'font-medium')}>{n.titulo}</p>
                    {n.mensagem && (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.mensagem}</p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground">{fmtDataHora(n.criado_em)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <Separator />

        <div className="p-2">
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => { setAberto(false); navegar('/perfil#notificacoes'); }}
          >
            Ver todas as notificações
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
