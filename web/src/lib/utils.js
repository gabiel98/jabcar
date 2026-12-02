import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Combina classes do Tailwind resolvendo conflitos (padrão shadcn/ui). */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
