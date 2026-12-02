/** Perfis de acesso do sistema. */
export const PERFIS = {
  DESENVOLVEDOR: 'DESENVOLVEDOR',
  ADMIN: 'ADMIN',
  COORDENACAO: 'COORDENACAO',
  SOLICITANTE: 'SOLICITANTE',
  MOTORISTA: 'MOTORISTA'
};

/**
 * Perfis com acesso irrestrito ao sistema.
 * O Desenvolvedor/Tester é de uso exclusivo da equipe de desenvolvimento
 * para testes e manutenção, conforme a seção 4.3.1 do documento de requisitos.
 */
export const PERFIS_TOTAIS = [PERFIS.DESENVOLVEDOR, PERFIS.ADMIN];

/** Perfis que respondem pela gestão operacional da frota. */
export const PERFIS_GESTAO = [PERFIS.DESENVOLVEDOR, PERFIS.ADMIN, PERFIS.COORDENACAO];

/**
 * Senha padrão institucional (RF002).
 * Atribuída a novos usuários e a toda redefinição feita pela administração.
 * O sistema obriga a troca no primeiro acesso.
 */
export const SENHA_PADRAO = 'Ufrr@2026';

export const temAcessoTotal = (perfil) => PERFIS_TOTAIS.includes(perfil);
export const ehGestao = (perfil) => PERFIS_GESTAO.includes(perfil);
