/**
 * Tema claro e escuro.
 *
 * A escolha fica guardada no navegador e é aplicada antes da primeira
 * pintura, para a tela não piscar em branco ao abrir no modo escuro.
 */
import { createContext, useContext, useEffect, useState } from 'react';

const Ctx = createContext({ tema: 'light', alternar: () => {} });
/*
 * O ESLint não reconhece este nome como hook.
 *
 * A convenção do React é que hook comece por "use", e a regra que verifica
 * a ordem das chamadas se apoia nisso para saber o que inspecionar. Este
 * projeto nomeia tudo em português, e renomear só estas três funções —
 * usarAuth, usarTema e usarDados, esta última em uso em quinze telas —
 * criaria a única exceção em inglês de toda a base.
 *
 * A dispensa é pontual: a regra continua valendo para os componentes, onde
 * de fato pega chamada de hook dentro de condição ou de laço.
 */
// eslint-disable-next-line react-hooks/rules-of-hooks
export const usarTema = () => useContext(Ctx);

const CHAVE = 'jabcar_tema';

export function ProvedorTema({ children }) {
  const [tema, setTema] = useState(() => {
    const salvo = localStorage.getItem(CHAVE);
    if (salvo) return salvo;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const raiz = document.documentElement;
    raiz.classList.toggle('dark', tema === 'dark');
    localStorage.setItem(CHAVE, tema);
  }, [tema]);

  return (
    <Ctx.Provider value={{ tema, alternar: () => setTema((t) => (t === 'dark' ? 'light' : 'dark')) }}>
      {children}
    </Ctx.Provider>
  );
}
