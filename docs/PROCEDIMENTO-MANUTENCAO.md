# Procedimento de manutenção

Documento exigido pelo critério de aceitação do RNF004, que pede
"procedimento de manutenção documentado" ao lado do monitoramento de
disponibilidade. Vale também para o RNF005, cuja rotina de backup aparece
aqui como atividade programada.

O JabCar foi desenvolvido como protótipo acadêmico e não está publicado em
servidor institucional. Este procedimento descreve, portanto, duas coisas
diferentes, e a distinção importa para a leitura: o que **é feito hoje**, no
ambiente de desenvolvimento e demonstração, e o que **precisaria ser feito**
numa publicação real. Apresentar o segundo como se fosse o primeiro seria
descrever um sistema que não existe.

---

## 1. Classificação das paradas

| tipo | o que é | conta contra a disponibilidade? |
|---|---|---|
| **Programada** | Anunciada antes de acontecer, em janela definida | Não — o requisito prevê "janelas de manutenção previstas e comunicadas" |
| **Corretiva urgente** | Falha que exige intervenção imediata | Sim |
| **Não programada** | Queda sem causa identificada | Sim |

A diferença entre a primeira e as outras duas é o anúncio **prévio**. Uma
parada declarada como programada depois de ter acontecido é outra coisa: é
reclassificação de resultado. O monitor recusa janelas registradas com data
retroativa justamente para que essa linha não possa ser atravessada por
descuido.

---

## 2. Manutenção programada

### Quando

Fora do horário de operação declarado nas regras do sistema, que vai de
**05:00 às 23:00** (parâmetros `horario_inicio` e `horario_fim`, alteráveis
na tela de Administração). A janela natural é entre 23:00 e 05:00.

Isso não é detalhe de conveniência: é o mesmo intervalo em que o sistema
recusa solicitações de saída de veículo. Manter as duas coisas alinhadas
significa que a manutenção acontece quando não há viagem para registrar.

### Como anunciar

Antes de interromper o serviço, registre a janela:

```
npm run rnf004:manutencao -- 10 "atualizacao de dependencias"
```

O primeiro argumento é a duração em minutos; o segundo, o motivo. A partir
desse momento, o que ocorrer dentro da janela sai do cálculo de
disponibilidade e entra no relatório como parada prevista.

Numa publicação real, o anúncio técnico não substitui o aviso às pessoas: a
Coordenação de Transporte precisaria ser avisada com antecedência, e os
solicitantes informados por aviso na tela ou mensagem, porque uma parada
silenciosa — mesmo curta e programada — chega ao usuário como defeito.

### Sequência

1. Anuncie a janela (comando acima).
2. Gere uma cópia do banco fora de hora: `npm run backup`. A cópia diária
   das 2h pode ser de muitas horas antes, e o que se quer é o estado
   imediatamente anterior à mudança.
3. Aplique a mudança.
4. Confirme que o sistema voltou: `http://localhost:3333/api/health` deve
   responder, e uma entrada no sistema deve chegar ao painel.
5. Se a mudança tocou o banco, rode `npm run rnf` — as quatro verificações
   diretas levam menos de dois minutos e pegam quebra de autorização,
   criptografia ou camadas.
6. Se a mudança tocou a interface, rode `npm run bloco3`.

O passo 2 é o que separa manutenção de aposta. Mudança que mexe em esquema
de banco sem cópia imediatamente anterior não tem volta.

---

## 3. Atividades programadas

| atividade | frequência | como |
|---|---|---|
| Cópia do banco | diária, 02:00 | tarefa `JabCar-Backup` no agendador, chamando `npm run backup` |
| Teste de restauração | mensal | `npm run rnf005` — comprova que as cópias prestam e mede o RTO |
| Análise de dependências | antes de cada entrega | `npm run rnf006` — reprova se houver vulnerabilidade crítica em produção |
| Verificação de autorização e criptografia | antes de cada entrega | `npm run rnf` |
| Rotação da chave de criptografia | anual, ou ao suspeitar de exposição | `npm run rotacionar-chave` |

A cadência do teste de restauração é deliberadamente diferente da cópia.
Backup sem restauração testada é esperança; restauração testada toda
madrugada é desperdício, e criaria um banco descartável por dia.

---

## 4. Em caso de indisponibilidade não programada

1. **Confirme o alcance.** A rota `/api/health` responde? O MariaDB está no
   ar? Se o banco caiu, a API responde mas as telas ficam vazias — sintomas
   diferentes, causas diferentes.
2. **Registre o horário de início.** O monitor já grava, mas a anotação
   humana do que se observou na tela é o que permite entender depois.
3. **Verifique o log.** A saída da API mostra o erro; a tarefa de backup
   grava em `backups/backup.log`.
4. **Restaure somente se houver perda de dados.** Indisponibilidade não é
   perda: reiniciar o serviço resolve a maioria dos casos, e restaurar sem
   necessidade descarta tudo que entrou desde a última cópia.
5. **Se restaurar for necessário:** o procedimento está verificado e
   cronometrado em `npm run rnf005`, com RTO medido de poucos segundos para
   a base atual. A restauração manual segue os mesmos passos que o script
   executa, apontando para o banco de produção em vez do descartável.
6. **Depois.** Registre causa, duração e correção. O percentual de
   disponibilidade sozinho não ensina nada; a lista de causas, sim.

---

## 5. Limitações a declarar

Três, e nenhuma delas é remediável sem publicação real:

**Ambiente.** O sistema roda em máquina de desenvolvimento, com MariaDB
local via XAMPP. Não há redundância, balanceamento nem servidor de reserva.
A disponibilidade medida é do processo, não de uma infraestrutura.

**Período.** A observação cobre 24 horas, que é o período que o requisito
manda considerar — "o período de observação definido para os testes". Uma
amostra dessa duração não captura falha de hardware, esgotamento gradual de
recurso nem manutenção de infraestrutura, que são as causas de
indisponibilidade em prazos longos. O resultado não é previsão de
disponibilidade anual.

**Operação.** Não há plantão, alerta automático nem acordo de nível de
serviço. Uma queda às 3h da manhã seria descoberta no dia seguinte. Em
publicação institucional, o alvo de 99,9% exigiria monitoramento externo com
notificação, e isso é dimensionamento de operação, não de software.
