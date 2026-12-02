# RNF004 — passo a passo

Você vai trabalhar com **três janelas**. Vale deixá-las visíveis ao mesmo
tempo, porque o momento de agir no ensaio é curto.

| janela | qual é | o que faz |
|---|---|---|
| **A** | "JabCar API" — abre sozinha pelo INICIAR.bat | é a que você derruba e religa |
| **B** | a principal do INICIAR.bat (interface, Vite) | não toca nela |
| **C** | um PowerShell novo, na pasta JabCar | roda o monitor |

O monitor sonda a **API, na porta 3333**. A interface, na 5173, pode continuar
rodando o tempo todo — ela não entra na medição.

---

## Parte 1 — Ensaio: provar que o monitor detecta falha (4 minutos)

Faça isto **antes** da observação de 24 horas. Serve para mostrar que o
monitor mede alguma coisa: um relatório dizendo "100% de disponibilidade"
vindo de um monitor nunca testado é indistinguível de um monitor quebrado.

### 1. Deixe o sistema rodando

Pelo INICIAR.bat, como de costume. Confira que
`http://localhost:3333/api/health` responde no navegador.

### 2. Abra uma TERCEIRA janela

PowerShell, na pasta do projeto:

```
cd "<PASTA-DO-PROJETO>"
npm run rnf004:ensaio
```

Ele começa a sondar e repete na tela o que fazer.

### 3. Espere cerca de 1 minuto

O monitor precisa de leituras boas antes da queda, para ter com o que
comparar. Vai aparecendo o contador na tela.

### 4. Derrube a API

Clique na janela **"JabCar API"** e pressione **Ctrl+C**.

Se perguntar *"Terminar o arquivo em lotes (S/N)?"*, responda **S**.

A janela continua aberta no prompt — ela foi aberta com `cmd /k`, que
mantém o terminal vivo depois do comando encerrar.

Na janela do ensaio devem começar a aparecer linhas `FALHA detectada`.

### 5. Espere 20 a 40 segundos

Conte mentalmente, ou olhe o relógio. Não precisa ser exato: o relatório
depois mostra quantos segundos ele mediu, e você compara.

### 6. Suba a API de novo

Na mesma janela "JabCar API", digite:

```
npm start --prefix server
```

Na janela do ensaio deve aparecer `API respondeu de novo`.

### 7. Deixe o ensaio terminar

Faltam uns 2 minutos. No fim ele calcula e julga a si mesmo:

- **ENSAIO APROVADO** — detectou e mediu a queda. Pode seguir.
- **ENSAIO SEM RESULTADO** — não registrou nada. Não siga: ou a API não caiu
  de verdade, ou o monitor está sondando o lugar errado.

O relatório mostra a duração medida. Esperado: até 5 segundos de diferença
em cada ponta do que você contou, porque a queda começa em algum instante
entre duas sondas e o monitor só pode saber na seguinte.

> O ensaio grava em arquivos próprios (`rnf004-ensaio.jsonl`). A observação
> oficial não é afetada, e a queda deliberada não consome o orçamento dela.

---

## Parte 2 — Observação oficial (24 horas)

### 1. Garanta que a API está no ar

Depois do ensaio ela deve estar rodando de novo. Confirme no navegador.

### 2. Inicie

Na terceira janela:

```
npm run rnf004
```

Deixe aberta. Resumo a cada 10 minutos; ao completar 24 horas, calcula e
encerra sozinho.

### 3. Durante as 24 horas

**Não deixe o computador suspender.** Se ele dormir, o monitor para e o
período vira "lacuna de observação" — não conta contra a disponibilidade,
mas encurta a amostra. Em Configurações → Sistema → Energia, deixe a
suspensão em "Nunca" enquanto durar.

**Antes de reiniciar a API para mexer no código**, anuncie:

```
npm run rnf004:manutencao -- 5 "reinicio para aplicar correcao"
```

Isso tira a parada do cálculo, o que o requisito permite ao falar de
"janelas de manutenção previstas e comunicadas". Mas só vale anunciada
**antes**: o script recusa janela com data retroativa.

Sem o anúncio, a parada conta — e o orçamento de 24 horas a 99,9% é de
**86 segundos no total**. Uma reinicialização sem aviso consome metade.

### 4. Ver o parcial a qualquer momento

Em outra janela, sem interromper a observação:

```
npm run rnf004:relatorio
```

### 5. Se precisar interromper

**Ctrl+C** na janela do monitor. Nada se perde: cada sonda é gravada em
disco na hora. Ele calcula o que mediu até ali e encerra.

Para retomar depois, `npm run rnf004` de novo — o intervalo entre as duas
sessões aparece como lacuna de observação, declarada no relatório.

---

## Depois

Me mande a saída do relatório final e eu registro a evidência na planilha.
Com o RNF004 fechado, são **12 de 12** requisitos não funcionais verificados.
