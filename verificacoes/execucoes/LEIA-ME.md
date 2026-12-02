# Execuções da verificação completa

Cada subpasta aqui é uma execução de `npm run verificar-tudo`, nomeada pela
data e hora de início.

## O que tem dentro de cada uma

| Arquivo | O que é |
|---|---|
| `RELATORIO.md` | O que aconteceu, em texto corrido. É por onde começar. |
| `resumo.json` | O mesmo, estruturado: duração por bloco, códigos de saída, caminhos. |
| `<bloco>.txt` | A saída completa daquele bloco, exatamente como apareceu no terminal. |

## O que NÃO tem aqui

Os arquivos de evidência dos requisitos. Eles ficam em
`bloco3/evidencias/` e `bloco4/evidencias/`, são sobrescritos a cada execução
(exceto os de carga, que levam data no nome) e são os que o texto do trabalho
cita.

A diferença importa: esta pasta guarda **o que aconteceu durante a execução**;
aquelas guardam **o que foi medido**. Quem quiser o número cita a evidência;
quem quiser saber se a execução correu limpa, lê o relatório daqui.

## Retenção

As dez execuções mais recentes são mantidas; as anteriores são descartadas
automaticamente. Dez cobre as últimas semanas de trabalho e evita que a pasta
vire um depósito em que o arquivo relevante fica difícil de achar.

Se precisar guardar uma execução específica para sempre — a que acompanha a
versão entregue, por exemplo —, copie a pasta para fora de `execucoes/` ou
renomeie-a com um prefixo que a tire da ordenação por data.

## O RNF004

Não entra nesta execução. A observação de disponibilidade leva 24 horas, e
rodá-la junto obrigaria a esperar um dia inteiro a cada verificação completa.

O relatório aproveita o resultado da última observação registrada em
`bloco4/evidencias/rnf004-resultado.json` e informa a data dela — justamente
para que ninguém o confunda com algo medido naquela passada.

Para refazer a observação: `npm run rnf004`, num terminal que possa ficar
aberto por 24 horas, com a suspensão automática da máquina desligada.
