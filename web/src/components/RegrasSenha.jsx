import { Check } from 'lucide-react';
import { get } from '../api.js';
import { usarDados } from '../componentes.jsx';

/**
 * RNF007 - os requisitos de senha, mostrados antes de a pessoa digitar.
 *
 * A lista vem da API, e não está escrita aqui. Repetir a política na
 * interface criaria uma segunda fonte da verdade, e a segunda fonte diverge:
 * bastaria endurecer a regra no servidor para a tela passar a prometer o que
 * o sistema não aceita mais, ou — pior — a aceitar o que ele recusa, o que o
 * usuário descobre só ao enviar.
 *
 * Mostrar os requisitos antes é escolha deliberada. A alternativa comum é
 * deixar a pessoa tentar e recusar depois, o que custa uma tentativa perdida
 * a cada regra que ela não adivinhou — e, nas duas telas em que isto aparece
 * sem sessão, quem está do outro lado não tem a quem perguntar.
 */
export function RegrasSenha({ className }) {
  const { dados } = usarDados(() => get('/auth/regras-senha'), []);

  /*
   * Sem a lista, o componente não aparece.
   *
   * Um bloco vazio, ou um "carregando" onde deveria haver instrução, chama
   * mais atenção do que a ausência — e a falta dos requisitos não impede o
   * cadastro, porque a validação de verdade é a do servidor.
   */
  if (!dados?.regras?.length) return null;

  return (
    <div className={className}>
      <p className="text-xs font-medium text-muted-foreground">A senha precisa:</p>
      <ul className="mt-1 space-y-0.5">
        {dados.regras.map((regra) => (
          <li key={regra} className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Check className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            <span>{regra}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
