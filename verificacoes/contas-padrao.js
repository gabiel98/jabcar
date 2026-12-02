/**
 * As contas da carga de demonstração, sem depender de nada.
 *
 * Este arquivo existe separado de contas.js por uma restrição do k6: ele roda
 * numa máquina JavaScript própria, que não tem os módulos do Node. Um único
 * `import fs from 'node:fs'` em qualquer ponto da cadeia de importação
 * derruba a execução inteira com a mensagem "The moduleSpecifier node:fs
 * couldn't be recognised as something k6 supports" — que não indica qual
 * arquivo trouxe a dependência.
 *
 * Por isso aqui não há import algum, e não pode passar a haver. As
 * verificações de carga (RNF001 e RNF012) importam este módulo; as demais,
 * que rodam no Node, importam contas.js, que estende estes valores com o
 * arquivo gravado pelo redirecionamento de e-mails.
 *
 * A separação é a mesma informação em dois níveis de capacidade, e não duas
 * fontes da verdade: contas.js parte daqui e só acrescenta.
 */

export const CONTAS_PADRAO = {
  DESENVOLVEDOR: 'dev@jabcar.ufrr.br',
  ADMIN:         'admin@jabcar.ufrr.br',
  COORDENACAO:   'coordenacao@jabcar.ufrr.br',
  SOLICITANTE:   'ana.ribeiro@jabcar.ufrr.br',
  MOTORISTA:     'jose.motorista@jabcar.ufrr.br'
};

export const SENHA = 'jabcar123';
