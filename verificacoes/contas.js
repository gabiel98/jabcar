import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTAS_PADRAO, SENHA } from './contas-padrao.js';

/**
 * Contas usadas pelas verificações que rodam no Node.
 *
 * Existe num lugar só porque no JabCar o e-mail é o login, e isso tem uma
 * consequência que já custou duas rodadas de teste: apontar os avisos para
 * uma caixa real, com "npm run email-demo", troca as credenciais junto.
 * Quando os endereços estão escritos dentro de cada verificação, todas
 * param de entrar ao mesmo tempo, e a falha aparece como erro de navegação
 * — "não saiu da tela de login" — sem dizer que o problema é a credencial.
 *
 * O arquivo contas.json, que aquele script grava, tem precedência sobre os
 * endereços da carga de demonstração. Assim as duas situações convivem: a
 * base recém-carregada funciona sem configuração, e a base apontada para
 * uma caixa real também.
 *
 * As verificações de carga NÃO importam deste arquivo: o k6 roda numa
 * máquina JavaScript que não tem os módulos do Node, e a leitura do
 * contas.json derrubaria a execução. Elas usam contas-padrao.js, que não
 * importa nada, e por isso não enxergam o redirecionamento — o que não as
 * afeta, porque medem tempo de resposta e vazão, e não entrega de aviso.
 */

function carregar() {
  try {
    const arquivo = path.join(
      path.dirname(fileURLToPath(import.meta.url)), 'bloco3', 'contas.json');
    if (!fs.existsSync(arquivo)) return CONTAS_PADRAO;
    const { contas } = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    return { ...CONTAS_PADRAO, ...contas };
  } catch {
    /*
     * Arquivo ausente ou corrompido cai no padrão em vez de interromper.
     * Uma verificação que não roda por causa do arquivo de apoio é pior do
     * que uma que roda com as contas de demonstração: no segundo caso, se
     * as contas estiverem erradas, a falha diz exatamente isso.
     */
    return CONTAS_PADRAO;
  }
}

export const CONTAS = carregar();
export { SENHA };

/** Endereço de um perfil, com o padrão como alternativa. */
export const contaDe = (perfil) => CONTAS[perfil] || CONTAS_PADRAO[perfil];
