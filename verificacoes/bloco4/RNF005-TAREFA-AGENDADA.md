# Agendar a cópia diária (fecha o RPO do RNF005)

O RPO de 24 horas não sai de medição: ele decorre de a cópia acontecer todo
dia sem ninguém precisar lembrar. É a tarefa agendada que o sustenta.

## O que agendar, e o que não agendar

| script | o que faz | cadência |
|---|---|---|
| `npm run backup` | gera a cópia e remove as mais antigas | **diária, agendada** |
| `npm run rnf005` | copia, restaura num banco descartável, confere e mede o RTO | periódica, manual |

Agende o **primeiro**. O segundo é a prova de que as cópias prestam, e
rodá-lo todo dia significaria restaurar o banco todas as madrugadas — gasto
sem retorno. Backup sem restauração testada é esperança; restauração testada
todo dia é desperdício. Daí as duas cadências.

## Criar a tarefa

PowerShell **como administrador**. O caminho do projeto tem espaços e
acentos, então use os cmdlets em vez do `schtasks` direto — eles lidam melhor
com isso:

```powershell
$pasta = "<PASTA-DO-PROJETO>"

$acao = New-ScheduledTaskAction -Execute "cmd.exe" `
  -Argument "/c cd /d `"$pasta`" && npm run backup >> `"$pasta\backups\backup.log`" 2>&1"

$gatilho = New-ScheduledTaskTrigger -Daily -At 2am

$config = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries

Register-ScheduledTask -TaskName "JabCar-Backup" -Action $acao -Trigger $gatilho `
  -Settings $config -Description "Copia diaria do banco do JabCar (RNF005)"
```

`-StartWhenAvailable` importa num computador pessoal: se a máquina estiver
desligada às 2h, a tarefa roda assim que ela ligar, em vez de simplesmente
pular o dia. Sem isso, o RPO de 24 horas seria verdade só nos dias em que o
computador passasse a madrugada ligado.

A saída vai para `backups\backup.log`. Uma tarefa agendada que falha em
silêncio é pior do que não ter tarefa, porque dá a impressão de proteção.

## Conferir

Rode a cópia uma vez à mão, para ver que funciona antes de confiar nela:

```
npm run backup
```

Depois confirme que a tarefa está registrada e aparece na verificação:

```
schtasks /query /tn "JabCar-Backup" /fo LIST
npm run rnf005
```

A linha "rotina diária agendada" deve passar a aprovar. O script confere que
a tarefa existe **e** que ela chama `npm run backup` — uma tarefa apontando
para o comando errado contaria como proteção sem proteger.

## Onde guardar as cópias

Por padrão vão para a pasta `backups` do projeto, no mesmo disco da
aplicação — e o critério pede local "segregado do ambiente primário". Um
disco que falha leva junto o sistema e as cópias.

Para apontar outro destino, defina a variável antes:

```powershell
$env:JABCAR_BACKUP_DIR = "E:\backups-jabcar"
```

Para que a tarefa agendada também use esse destino, a variável precisa ser
de sistema, não de sessão:

```powershell
[Environment]::SetEnvironmentVariable("JABCAR_BACKUP_DIR", "E:\backups-jabcar", "User")
```

Se não houver segundo disco disponível, a limitação fica registrada na
monografia: o ciclo de backup e restauração está comprovado, e a segregação
física depende do ambiente de publicação. É uma ressalva honesta — bem
melhor do que declarar conformidade que o ambiente não sustenta.

## Quantas cópias ficam

Catorze, por padrão. Cobre duas semanas, que é o intervalo em que um
problema de dados costuma ser notado — um registro apagado por engano
raramente aparece no mesmo dia. Guardar indefinidamente encheria o disco, e
no dia em que ele enchesse a cópia daquele dia falharia: o excesso de zelo
viraria ausência de backup.

Para mudar: `$env:JABCAR_BACKUP_MANTER = "30"`.
