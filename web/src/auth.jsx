import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, token, post, get } from './api.js';

const Ctx = createContext(null);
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
export const usarAuth = () => useContext(Ctx);

/**
 * Perfis com acesso irrestrito. O Desenvolvedor/Tester é de uso exclusivo
 * da equipe de desenvolvimento (seção 4.3.1 do documento de requisitos).
 */
export const PERFIS_TOTAIS = ['DESENVOLVEDOR', 'ADMIN'];
export const PERFIS_GESTAO = ['DESENVOLVEDOR', 'ADMIN', 'COORDENACAO'];

export function ProvedorAuth({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [permissoes, setPermissoes] = useState(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    if (!token.get()) { setCarregando(false); return; }
    api('/auth/me')
      .then(setUsuario)
      .catch(() => token.limpar())
      .finally(() => setCarregando(false));
  }, []);

  // RF006 - recursos liberados para o perfil de quem está logado
  const carregarPermissoes = useCallback(() => {
    if (!token.get()) return Promise.resolve();
    return get('/minhas-permissoes').then(setPermissoes).catch(() => setPermissoes(null));
  }, []);

  useEffect(() => { if (usuario) carregarPermissoes(); }, [usuario, carregarPermissoes]);

  /*
   * RF002 - o servidor pode exigir a troca de senha no meio da sessão.
   *
   * É o caso de o Administrador redefinir a senha de alguém que está com o
   * sistema aberto: a interface não teria como saber sozinha, e a pessoa
   * passaria a receber recusa em tudo. O evento vem de api.js, que marca as
   * respostas 403 com trocar_senha, e aqui ele leva para a tela de troca.
   */
  useEffect(() => {
    const aoExigir = () => setUsuario((u) => (u ? { ...u, trocar_senha: 1 } : u));
    window.addEventListener('jabcar:trocar-senha', aoExigir);
    return () => window.removeEventListener('jabcar:trocar-senha', aoExigir);
  }, []);

  async function entrar(email, senha) {
    const r = await post('/auth/login', { email, senha });
    token.set(r.token);
    setUsuario(r.usuario);
    return r.usuario;
  }

  async function sair() {
    try { await post('/auth/logout'); } catch { /* sessão já encerrada */ }
    token.limpar();
    setUsuario(null);
    location.href = '/login';
  }

  /** Chamado após a troca obrigatória de senha (RF002). */
  function senhaTrocada() {
    setUsuario((u) => (u ? { ...u, trocar_senha: 0 } : u));
  }

  /** Um recurso só é negado quando a resposta veio e diz explicitamente que não. */
  const podeAcessar = (recurso) => !recurso || !permissoes || permissoes[recurso] !== false;

  const ehGestao = !!usuario && PERFIS_GESTAO.includes(usuario.perfil);
  const ehAdmin = !!usuario && PERFIS_TOTAIS.includes(usuario.perfil);
  const ehDesenvolvedor = usuario?.perfil === 'DESENVOLVEDOR';
  const precisaTrocarSenha = !!usuario && Boolean(Number(usuario.trocar_senha));

  return (
    <Ctx.Provider value={{
      usuario, setUsuario, carregando, entrar, sair, senhaTrocada,
      ehGestao, ehAdmin, ehDesenvolvedor, precisaTrocarSenha,
      permissoes, podeAcessar, carregarPermissoes
    }}>
      {children}
    </Ctx.Provider>
  );
}
