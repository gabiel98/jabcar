# Configurar as notificações por e-mail

O e-mail é o canal do **passageiro** — o único ator do sistema sem conta.
Ele entra pelo cadastro da solicitação e alcança a viagem por um link com
token, o que o deixa fora do Telegram (o bot só conversa com quem falou com
ele primeiro) e fora do sininho (que depende de sessão).

## Estado atual

O envio está implementado e ligado aos três eventos que afetam quem vai
embarcar. O que falta é **configuração**: enquanto `SMTP_HOST` e `SMTP_USER`
estiverem vazios no `server/.env`, o sistema considera o canal desligado.

Os avisos continuam sendo registrados na fila — nada se perde — mas nada é
despachado, e **não aparece erro na tela**. Se os passageiros não estão
recebendo, é aqui que se olha primeiro.

## O que o passageiro recebe

| evento | quando | o que a mensagem traz |
|---|---|---|
| Viagem agendada | a Coordenação agenda a viagem da solicitação | destino, saída, ponto de embarque, placa e o link de confirmação |
| Viagem alterada | mudam horário, destino ou ponto de embarque | os dados novos e o link |
| Viagem cancelada | a viagem é cancelada | o motivo e a orientação de procurar quem abriu a solicitação |

Os textos são próprios, separados dos do motorista. O do motorista diz "você
foi escalado" e manda confirmar a chegada pelo sistema — instruções sobre
algo que não cabe ao passageiro e sobre uma tela a que ele não tem acesso.

A troca de motorista **não** é comunicada ao passageiro: do ponto de vista de
quem embarca, o que muda é horário, destino e ponto de encontro. Avisar "a
viagem passou para outro motorista" só geraria dúvida sobre algo que não o
afeta.

Quem não informou e-mail no cadastro não é avisado. O campo é opcional de
propósito, porque nem sempre se tem o contato de todos na hora de abrir a
solicitação.

## Como configurar, com Gmail

> **Use a conta do sistema, não a pessoal.** O endereço do remetente aparece
> para quem recebe, e responder a um e-mail automático é a primeira reação de
> muita gente. Com conta pessoal, essas respostas chegam a você em vez de a um
> endereço do projeto — e o endereço fica no corpo de toda mensagem enviada
> pelo sistema, inclusive as que a banca vir na apresentação.

### 1. Gere uma senha de aplicativo

A senha comum da conta é recusada. O Google exige senha de aplicativo para
acesso por programa:

1. Ative a verificação em duas etapas na conta Google.
2. Vá em `myaccount.google.com/apppasswords`.
3. Crie uma senha para "Outro", com o nome JabCar.
4. Guarde os 16 caracteres — eles aparecem uma única vez.

### 2. Preencha o `server/.env`

Acrescente ao final do arquivo:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=conta-do-sistema@gmail.com
SMTP_PASS=os16caracteres
SMTP_FROM=JabCar <conta-do-sistema@gmail.com>

APP_URL=http://localhost:5173
```

O `SMTP_FROM` precisa ser o **mesmo endereço** do `SMTP_USER`. O Gmail
recusa remetente de terceiro: um endereço diferente faz a mensagem ser
rejeitada ou cair direto em spam.

### 3. Reinicie a API

As variáveis são lidas na inicialização.

### 4. Teste pela tela de Administração

Em *Supervisão e regras*, o painel de canais mostra se o e-mail está
configurado e permite disparar uma mensagem de teste. Use isso antes de
confiar no fluxo real — o erro aparece com a causa traduzida ("autenticação
recusada", "não foi possível conectar"), em vez de falhar em silêncio.

### 5. Teste o fluxo completo

1. Crie uma solicitação com um passageiro, informando um e-mail seu.
2. Aprove e agende a viagem como Coordenação.
3. O e-mail chega em até um minuto — o despacho é feito por rotina, não no
   instante do agendamento.
4. Abra o link e confirme a presença. Deve funcionar sem login.

## Por que o despacho é por rotina, e não imediato

Duas razões, e as duas importam.

A primeira é que a entrega depende de rede: uma viagem não pode deixar de ser
agendada porque o servidor de e-mail está fora do ar. O agendamento grava o
aviso na fila e termina; a entrega é problema de outro processo.

A segunda é a retentativa. Uma falha momentânea desaparece sozinha no ciclo
seguinte, sem ninguém refazer a operação. Depois do limite de tentativas, a
falha definitiva vira alerta para a Coordenação — pelo canal interno, de
propósito: anunciar que o e-mail falhou mandando um e-mail não resolveria.

## Em publicação

O `APP_URL` precisa apontar para o endereço que o usuário alcança **de fora
da máquina**. Um link para localhost é entregue normalmente, parece correto,
e não abre no celular de quem recebeu — a falha é silenciosa e quem recebe
não tem como saber por quê.

Para uso institucional, o servidor de e-mail da própria UFRR é preferível ao
Gmail: evita limite diário de envio, não depende de conta pessoal e o
remetente fica num domínio que o destinatário reconhece.

---

## Onde cada endereço entra

O sistema trabalha com dois endereços por usuário, e a distinção evita um
problema concreto: trocar o endereço onde o aviso chega não pode derrubar o
acesso de quem usa o sistema.

| campo | para que serve | onde se edita |
|---|---|---|
| **E-mail de acesso** | credencial de entrada no sistema | Perfil, ou tela de Usuários |
| **E-mail para avisos** | onde as notificações são entregues | Usuários, pela Coordenação ou Administração |

Em branco, o segundo significa "entregar no primeiro" — que é o caso da
maioria.

A alteração cabe à **Coordenação de Transporte** e à **Administração**.
Motoristas e solicitantes veem em Meu perfil para onde seus avisos vão, e não
mudam o endereço: aviso de viagem é comunicação institucional, e deixar cada
pessoa redirecioná-lo tiraria da gestão a garantia de que a mensagem chegou a
um endereço conhecido.

Dois casos justificam a existência do campo: o motorista que não entra no
sistema para configurar nada, e a pessoa cujo endereço institucional mudou
sem que ela percebesse que parou de receber aviso de viagem.

A ordem de entrega continua a mesma: **Telegram quando houver vínculo,
e-mail quando não houver.** Quem vinculou o Telegram escolheu o canal mais
rápido, e enviar pelos dois seria avisar duas vezes do mesmo fato.

## Demonstrar a entrega ao vivo

Os usuários da carga de demonstração têm endereços em `jabcar.ufrr.br`, que é
um domínio fictício: o servidor aceita a mensagem e o Gmail a devolve, porque
o domínio não existe.

Para apontar os avisos para uma caixa real sem mexer em login nenhum:

```
npm run email-demo -- sua.caixa@gmail.com
```

Isso preenche o **e-mail para avisos** de cada usuário de demonstração com
o endereço informado. A coluna não exige valor único, então todos apontam
para a mesma caixa.

Para saber a quem cada mensagem se destinava, basta a primeira linha: o
texto começa com o nome da pessoa, e o assunto descreve o evento. Dá para
ver, numa caixa só, que o solicitante e o motorista recebem textos
diferentes do mesmo agendamento.

Para desfazer, `npm run email-demo -- --restaurar` esvazia a coluna, e todos
voltam a receber no próprio endereço de acesso.
