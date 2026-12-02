# Como reproduzir a verificação dos requisitos não funcionais

Os doze requisitos não funcionais foram verificados em cinco blocos,
agrupados pelo tipo de evidência que cada um exige. Este documento permite
repetir qualquer um deles.

Substitui os guias `PASSO-A-PASSO-BLOCOS-3-E-4.md` e
`PASSO-A-PASSO-RNF001-005-012.md`, escritos antes da execução e que ficaram
com instruções desatualizadas pelas correções feitas durante o trabalho.

---

## Pré-requisitos

| ferramenta | para que | como obter |
|---|---|---|
| Node 20+ | tudo | já exigido pelo projeto |
| MariaDB ou MySQL | tudo | XAMPP (distribui MariaDB 10.4) |
| `mysqldump` e `mysql` no PATH | RNF005 | vêm com a instalação do banco; no XAMPP, `C:\xampp\mysql\bin` |
| Playwright + Chromium | bloco 3 | `npm install` e `npx playwright install chromium` |
| k6 | RNF001 e RNF012 | `winget install -e --id GrafanaLabs.k6` |

O ambiente usado na verificação foi **MariaDB 10.4.32** via XAMPP, Node
22.20.0 e k6 2.2.0, em Windows 11.

> **Atenção ao PATH.** Tanto o k6 quanto o `mysqldump` são instalados sem
> acrescentar a pasta ao PATH. Se `k6 version` ou `mysqldump --version` não
> reconhecerem o comando depois da instalação, localize o executável e
> acrescente a pasta:
>
> ```powershell
> [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path","User") + ";C:\Program Files\k6", "User")
> ```
>
> Reabra o terminal depois: o PATH só é relido em processo novo.

---

## Bloco 1 — verificações diretas (RNF007, RNF008, RNF009, RNF011)

Com a API no ar:

```
npm run rnf
```

Menos de dois minutos. Executa as quatro verificações: matriz de 39 rotas por
5 perfis, armazenamento de senhas e segredos, separação em camadas, e
importação de 10.000 registros.

Rode isto depois de qualquer mudança no banco ou nas rotas — é o teste de
regressão mais barato do projeto.

---

## Bloco 2 — análise estática (fecha o RNF009)

```
npm run lint
```

Deve terminar sem saída. Qualquer apontamento é defeito a tratar, não ruído
a ignorar: as regras de formatação ficaram deliberadamente de fora, e as duas
exceções registradas estão comentadas no `eslint.config.js`.

---

## Bloco 3 — navegador e acessibilidade (RNF002, RNF003, RNF010)

Com o sistema rodando e o banco carregado:

```
npm run bloco3
```

Cerca de 2 minutos, 26 testes. Para rodar um requisito por vez:
`npm run bloco3:rnf002`, `:rnf003` ou `:rnf010`.

Saídas:

| onde | o que é |
|---|---|
| `bloco3/evidencias/rnf002-medicoes.csv` | largura por tela e resolução, 36 medições |
| `bloco3/evidencias/rnf003-fluxos.csv` | ações e tempo por fluxo |
| `bloco3/evidencias/rnf010-acessibilidade.json` | violações por tela, nível A e contraste |
| `bloco3/relatorio/` | relatório navegável; abre com `npm run bloco3:relatorio` |

O teste do RNF003 **cria uma solicitação de verdade** (o limite de três ações
só se confirma se o envio completar). Ela fica marcada e sai com
`npm run limpar-testes`.

---

## Bloco 4 — carga, segurança, backup e disponibilidade

### RNF006 — segurança (segundos)

```
npm run rnf006
```

Varredura de dependências nas três pastas, cabeçalhos de proteção, três
tentativas de injeção de SQL, acesso sem token e procura por dado sensível
nas respostas. Reprova por vulnerabilidade crítica **em produção**: o
`npm audit` roda duas vezes, com e sem `--omit=dev`, porque o critério fala
em ambiente de produção e falha em ferramenta de desenvolvimento não chega lá.

### RNF001 — tempo de resposta (3 minutos)

```
npm run rnf001
```

40 usuários simultâneos, alvos de 3 s (rotas críticas) e 5 s (gerais). O k6
sai com erro se qualquer alvo for estourado.

### RNF012 — escalabilidade (10 a 20 minutos)

```
npm run rnf012:rapido    # ensaio, cria 100 solicitações
npm run rnf012           # completo, cria 1.000
```

Dois cenários em sequência: 500 usuários simultâneos lendo, depois a vazão de
escrita. Ao terminar, limpe: `npm run limpar-testes`.

O pool de conexões está em **10** (`server/src/config/banco.js`). Sob 500
usuários a fila do pool domina o tempo de resposta, e medir com 10 e com 50 é
o que sustenta o plano de escalabilidade — o gargalo é de configuração, não
de arquitetura.

### RNF005 — backup e recuperação

```
$env:JABCAR_BACKUP_DIR = "C:\Users\<usuario>\OneDrive\Backups\JabCar"
npm run rnf005
```

Gera a cópia, restaura num banco descartável, confere contagem e dados
cifrados, mede o RTO e descarta o banco de teste. **O banco real não é
tocado.**

O destino deve ficar fora do alcance de uma falha do equipamento: outro disco,
ou pasta sincronizada com a nuvem. Pasta local no mesmo volume reprova.

**A rotina diária é um script separado** — `npm run backup`, que só copia e
mantém as 14 cópias mais recentes. É este que vai no agendador:

```powershell
$pasta = "C:\Users\<usuario>\...\JabCar"
$cmd = "/c cd /d `"$pasta`" && npm run backup >> `"$pasta\backups\backup.log`" 2>&1"
$acao = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $cmd
$gatilho = New-ScheduledTaskTrigger -Daily -At 2am
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName "JabCar-Backup" -Action $acao -Trigger $gatilho -Settings $config
```

Não agende `npm run rnf005`: ele restaura o banco para conferir, e fazer isso
toda madrugada é desperdício. Backup sem restauração testada é esperança;
restauração testada todo dia é desperdício. Daí os dois scripts.

`-StartWhenAvailable` importa em computador pessoal: sem ele, uma máquina
desligada às 2h simplesmente pula o dia, e o RPO de 24 h passa a valer só nos
dias em que ela ficou ligada.

### RNF004 — disponibilidade

Primeiro valide o instrumento:

```
npm run rnf004:ensaio
```

4 minutos. Ele pede que você derrube a API no meio e confirma que detectou e
mediu a queda. Grava em arquivos próprios, separados da observação.

Depois a medição:

```
npm run rnf004
```

24 horas por padrão; `$env:JABCAR_HORAS` muda. Ctrl+C encerra e calcula o
parcial — nada se perde, cada sonda vai para o disco na hora.

**Desligue a suspensão automática do Windows antes.** Se a máquina dormir, o
período vira lacuna de observação: não conta contra a disponibilidade, mas
encurta a amostra. Na execução registrada, 8,8 das 24 horas foram perdidas
assim.

Antes de reiniciar a API durante a observação:

```
npm run rnf004:manutencao -- 5 "motivo da parada"
```

O requisito permite janelas "previstas e comunicadas", mas só anunciadas
**antes**: o script recusa data retroativa, porque sem essa regra o arquivo de
janelas viraria uma borracha.

Procedimento de manutenção documentado, exigido pelo critério:
`docs/PROCEDIMENTO-MANUTENCAO.md`.

---

## Bloco 5 — validação de formatos

Não nasceu do plano: veio de uma observação durante o uso. CPF, CNPJ e CNH
conferidos pelos dígitos verificadores, placa nos dois padrões, telefone com
DDD. Implementado em `server/src/utils/documentos.js` e `web/src/mascaras.js`,
verificado pelos testes funcionais dos requisitos de cadastro.

---

## Onde ficam as evidências

```
verificacoes/
├── bloco3/evidencias/     medições de layout, fluxos e acessibilidade
├── bloco3/relatorio/      relatório navegável do Playwright
└── bloco4/evidencias/     resultados de carga, segurança, backup e disponibilidade
```

Os dois scripts de carga gravam com marca de tempo (`rnf001-2026-10-14-...json`)
mais um `-ultimo.json` de referência estável. A primeira versão gravava sempre
no mesmo nome, e uma execução apagou a anterior — o que produziu divergência
entre o número registrado e o arquivo guardado. Arquivo que contradiz o texto
é pior que arquivo nenhum.

---

## Reexecução completa, na ordem

```
npm run banco          # recarrega o banco de demonstração
npm run lint           # bloco 2
npm run rnf            # bloco 1
npm run rf002          # senha: quem redefine e a troca obrigatória
npm run rf031          # conflito de agenda sob reservas concorrentes
npm run rnf006         # segurança
npm run bloco3         # interface e acessibilidade
npm run rnf001         # tempo de resposta
npm run rnf012         # escalabilidade
npm run limpar-testes  # remove o que os testes gravaram
npm run rnf005         # backup e restauração
npm run rnf004:ensaio  # valida o monitor
npm run rnf004         # disponibilidade (24 h)
```
