import { cn } from '@/lib/utils';

/** Iniciais do nome, usadas quando o usuário não tem foto. */
export function iniciais(nome = '') {
  const partes = String(nome).trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

/**
 * Foto do usuário em formato circular.
 * Sem foto cadastrada, exibe as iniciais sobre o tom institucional.
 */
export default function Avatar({ foto, nome, className, tamanhoTexto = 'text-sm' }) {
  const base = 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full';

  if (foto) {
    return (
      <img
        src={foto}
        alt={nome ? `Foto de ${nome}` : 'Foto do usuário'}
        className={cn(base, 'border border-border object-cover', className)}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(base, 'bg-primary/10 font-semibold text-primary', tamanhoTexto, className)}
    >
      {iniciais(nome)}
    </span>
  );
}
