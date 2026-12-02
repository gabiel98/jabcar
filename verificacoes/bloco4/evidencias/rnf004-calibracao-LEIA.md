# Rodada de calibração do monitor (RNF004)

Arquivo: `rnf004-calibracao.jsonl`
Data: 14/10/2026, das 13h17 às 16h19 (3h02 de observação)

## O que é

Rodada com **interrupções induzidas de propósito**, para verificar que o
monitor detecta uma queda e mede sua duração. Não é a observação de
disponibilidade: é o teste do instrumento que faz a observação.

## O que mostrou

| | |
|---|---|
| Tempo observado | 3h02 (10.949 s, 2.189 sondas) |
| Interrupções detectadas | 3 |
| Durações medidas | 25 s, 20 s e 40 s |
| Total indisponível | 85 s |
| Disponibilidade na rodada | 99,222% |

As três paradas foram provocadas encerrando o processo da API e subindo em
seguida. As durações medidas correspondem ao tempo em que a API ficou fora,
com erro de até 5 s em cada ponta — a resolução da sondagem, já que a queda
começa em algum instante entre duas sondas e o monitor só pode registrá-la
na seguinte.

## Por que ela não é a medição de disponibilidade

Porque as interrupções foram causadas pelo teste, e não pelo sistema. Medir
disponibilidade numa rodada em que o observador derruba o observado não diz
nada sobre o serviço.

Também não serviria estendê-la: com 85 s de indisponibilidade induzida,
chegar a 99,9% exigiria 23,7 horas de observação, e o resultado ficaria com
1,4 s de margem — qualquer oscilação posterior o derrubaria. Esticar o
período até o número passar seria escolher o período em função do resultado,
que é o oposto de medir.

## O que ela vale

Vale como resposta à pergunta que um relatório de "100% de disponibilidade"
inevitavelmente levanta: **como se sabe que esse monitor estava medindo
alguma coisa?** Um monitor que nunca registrou falha é indistinguível de um
monitor quebrado, sondando o endereço errado ou travado.

Esta rodada mostra as três coisas funcionando: a detecção, a medição da
duração e o cálculo do percentual.

A observação de disponibilidade propriamente dita está em
`rnf004-sondas.jsonl`, sem interrupções induzidas.
