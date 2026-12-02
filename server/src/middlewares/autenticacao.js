import jwt from 'jsonwebtoken';
import { ambiente } from '../config/ambiente.js';
import { Usuario } from '../models/Usuario.js';
import { Permissao, Regra } from '../models/Sistema.js';
import { erroNaoAutorizado, erroProibido } from '../utils/ErroApp.js';
import { PERFIS_GESTAO, PERFIS_TOTAIS, temAcessoTotal } from '../utils/constantes.js';

export { PERFIS_GESTAO, PERFIS_TOTAIS };

/**
 * Gera o token JWT de sessão (RF001).
 *
 * O critério pede timeout configurável, e a regra timeout_sessao_horas existe
 * na tela de administração desde o início — mas a validade vinha do .env, de
 * modo que alterar a regra não mudava nada. Um controle que aparece na tela e
 * não produz efeito é pior do que não existir, porque quem administra acredita
 * ter reduzido a janela de sessão e não reduziu.
 *
 * O valor do ambiente continua como reserva, para o login não depender de uma
 * consulta ao banco em caso de falha na leitura da regra.
 */
export async function assinarToken(usuario) {
  let validade = ambiente.tokenExpira;
  try {
    const horas = Number(await Regra.valor('timeout_sessao_horas', null));
    if (Number.isFinite(horas) && horas > 0) validade = `${horas}h`;
  } catch {
    /* mantém o valor do ambiente */
  }

  return jwt.sign(
    { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil },
    ambiente.jwtSegredo,
    { expiresIn: validade }
  );
}

/** Valida o token e injeta req.usuario. */
export async function autenticar(req, res, proximo) {
  try {
    const cabecalho = req.headers.authorization || '';
    const token = cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : null;
    if (!token) throw erroNaoAutorizado();

    let dados;
    try {
      dados = jwt.verify(token, ambiente.jwtSegredo);
    } catch {
      throw erroNaoAutorizado('Sessão expirada. Faça login novamente.');
    }

    const usuario = await Usuario.buscarPerfil(dados.id);
    if (!usuario) throw erroNaoAutorizado('Sessão inválida');

    const completo = await Usuario.buscarPorId(dados.id);
    if (!completo?.ativo) throw erroNaoAutorizado('Usuário inativo');

    req.usuario = usuario;
    proximo();
  } catch (erro) {
    proximo(erro);
  }
}

/**
 * RF002 - barra o sistema enquanto a troca de senha obrigatória estiver pendente.
 *
 * A interface já escondia todas as telas nesse estado, mas esconder tela não
 * é controle de acesso: o token entregue no login continuava valendo em
 * qualquer rota, e quem soubesse chamar a API — ou tivesse recebido a senha
 * padrão de outra pessoa — operava o sistema inteiro sem nunca trocá-la.
 *
 * É a mesma classe de falha que a avaliação do RNF007 encontrou nos RF009 e
 * RF010: a opção sumia do menu e a rota continuava aberta. A correção é a
 * mesma — a regra passa a valer no servidor, e a interface deixa de ser o
 * único lugar onde ela existe.
 *
 * O 403 traz `trocar_senha` no corpo para que a interface distinga este caso
 * de uma permissão negada comum e leve a pessoa para a tela de troca, em vez
 * de mostrar "acesso negado" a quem só precisa definir uma senha.
 */
export function exigirSenhaDefinida(req, res, proximo) {
  if (req.usuario?.trocar_senha) {
    return proximo(erroProibido(
      'Defina uma senha pessoal antes de usar o sistema. '
      + 'Sua conta ainda está com a senha padrão institucional.',
      { trocar_senha: true }));
  }
  proximo();
}

/** Restringe a rota aos perfis informados (RBAC - RNF007). */
export function permitir(...perfis) {
  return (req, res, proximo) => {
    if (!req.usuario) return proximo(erroNaoAutorizado());
    // O Desenvolvedor/Tester atravessa qualquer restrição de perfil
    if (temAcessoTotal(req.usuario.perfil)) return proximo();
    if (!perfis.includes(req.usuario.perfil)) return proximo(erroProibido());
    proximo();
  };
}

/** Bloqueia quando o Administrador desativou o recurso para o perfil (RF006). */
export function exigirRecurso(recurso) {
  return async (req, res, proximo) => {
    try {
      if (temAcessoTotal(req.usuario.perfil)) return proximo();
      const liberado = await Permissao.habilitada(req.usuario.perfil, recurso);
      if (!liberado) throw erroProibido(`Funcionalidade "${recurso}" desativada para o seu perfil`);
      proximo();
    } catch (erro) {
      proximo(erro);
    }
  };
}

/** Escrita restrita a gestão; leitura liberada a qualquer autenticado. */
export function escritaRestrita(...perfis) {
  return (req, res, proximo) =>
    (req.method === 'GET' ? proximo() : permitir(...perfis)(req, res, proximo));
}

/**
 * RF006 - bloqueia gravações em um recurso desativado pelo Administrador.
 *
 * As consultas (GET) seguem liberadas de propósito: desativar a "frota" não
 * pode impedir a Coordenação de escolher um veículo ao agendar uma viagem.
 * O acesso a tela do módulo e barrado na interface, que consulta
 * GET /api/minhas-permissoes.
 */
export function escritaExigeRecurso(recurso) {
  return (req, res, proximo) =>
    (req.method === 'GET' ? proximo() : exigirRecurso(recurso)(req, res, proximo));
}
