<div align="center">

# JabCar

### Sistema web de gerenciamento de frota

Desenvolvido para a Coordenação de Transporte da Universidade Federal de Roraima
como Trabalho de Conclusão de Curso em Ciência da Computação.

</div>

---

## Sumário

1. [Sobre o projeto](#1-sobre-o-projeto)
2. [Antes de começar](#2-antes-de-começar)
3. [Instalação passo a passo](#3-instalação-passo-a-passo)
4. [Contas de demonstração](#4-contas-de-demonstração)
5. [Roteiro de demonstração](#5-roteiro-de-demonstração)
6. [Arquitetura](#6-arquitetura)
7. [Estrutura de pastas](#7-estrutura-de-pastas)
8. [Comandos disponíveis](#8-comandos-disponíveis)
9. [Verificação dos requisitos](#9-verificação-dos-requisitos)
10. [Configuração](#10-configuração)
11. [Solução de problemas](#11-solução-de-problemas)
12. [Limitações conhecidas](#12-limitações-conhecidas)
13. [Licença](#13-licença)

---

## 1. Sobre o projeto

O JabCar cobre o ciclo completo de uso de um veículo institucional: da solicitação feita pelo
servidor até a prestação de contas da viagem.

**O que o sistema faz**

- Solicitação de veículos com validação de antecedência, horário e lotação
- Aprovação, recusa e agendamento pela Coordenação, com justificativa registrada
- Confirmação de presença dos passageiros por link ou QR Code, sem necessidade de conta
- Ciclo do motorista: chegada, início e fim da viagem, com quilometragem e foto do odômetro
- Cadastro de veículos, garagens, acessórios e eventos
- Controle de manutenção, abastecimento, taxas, licenciamento e multas
- Relatórios de consumo, custos, situação da frota e movimentação
- Trilha de auditoria e painel de supervisão
- Rotinas automáticas de lembrete e alerta
- Avisos por e-mail e por Telegram para quem não está com o sistema aberto

**Sete atores** — Usuário Autenticado (genérico), Administrador da Coordenação, Coordenação de
Transporte, Solicitante de Veículo, Motorista, Passageiro e o ator Sistema, que executa as
rotinas automáticas.

O mapa de cada requisito e de onde ele foi implementado está em
[`docs/RASTREABILIDADE.md`](docs/RASTREABILIDADE.md).

---

## 2. Antes de começar

Você precisa de dois programas, ambos gratuitos:

| Programa | Versão | Para que serve |
|---|---|---|
| [Node.js](https://nodejs.org) | 20 ou superior (LTS) | Executa o servidor, a interface e os scripts |
| [XAMPP](https://www.apachefriends.org) | qualquer versão recente | Traz o banco de dados MariaDB, compatível com MySQL |

> Em vez do XAMPP, serve qualquer MySQL 8 ou MariaDB 10.4+ já instalado. O projeto foi
> desenvolvido e medido sobre MariaDB 10.4.32.

**Conferindo a instalação.** Abra o terminal — no Windows, tecle `Win + R`, digite `cmd` e
Enter — e execute:

```bash
node -v
npm -v
```

Os dois precisam responder com um número de versão. Se disserem que o comando não foi
encontrado, reinstale o Node.js e **abra um terminal novo**: a variável de ambiente só vale
para janelas abertas depois da instalação.

---

## 3. Instalação passo a passo

### Passo 1 — Baixar o projeto

```bash
git clone https://github.com/<seu-usuario>/jabcar.git
cd jabcar
```

Sem o Git, use **Code → Download ZIP** no GitHub e extraia a pasta.

### Passo 2 — Ligar o banco de dados

Abra o **XAMPP Control Panel** e clique em **Start** na linha do **MySQL**. O indicador fica
verde. O Apache não é necessário: o JabCar traz o próprio servidor.

### Passo 3 — Instalar as bibliotecas

```bash
npm install
npm run install:all
```

A segunda linha instala as dependências do servidor e da interface. Demora alguns minutos na
primeira vez.

### Passo 4 — Criar o arquivo de configuração

```bash
# Windows
copy server\.env.example server\.env

# Linux e macOS
cp server/.env.example server/.env
```

Abra `server/.env` e confira `DB_USER` e `DB_PASSWORD`. No XAMPP o padrão é usuário `root` sem
senha, que já vem preenchido. **Não há segredo obrigatório para rodar em desenvolvimento** —
os campos de e-mail e Telegram podem ficar vazios, e o sistema sobe assim mesmo.

### Passo 5 — Criar o banco e carregar os dados de exemplo

```bash
npm run banco
```

O comando cria a base `jabcar`, monta as tabelas e carrega uma frota de demonstração com
usuários, veículos, solicitações e viagens.

### Passo 6 — Iniciar

```bash
npm run dev
```

Abra **http://localhost:5173** no navegador. A API responde em `http://localhost:3333`.

Para encerrar, tecle `Ctrl + C` no terminal.

> **No Windows há um atalho.** Dê duplo clique em `INICIAR.bat`: ele confere o Node, cria o
> `.env`, instala o que faltar, prepara o banco e abre o navegador. Os passos 3 a 6 acontecem
> sozinhos.

### Modo produção, em um servidor só

```bash
npm run build     # compila a interface
npm start         # a API passa a servir a interface junto
```

Nesse modo tudo responde em `http://localhost:3333`, sem o Vite.

---

## 4. Contas de demonstração

Todas usam a senha **`jabcar123`**.

| Perfil | E-mail | O que enxerga |
|---|---|---|
| Administrador | `admin@jabcar.ufrr.br` | Tudo, mais auditoria, permissões e regras |
| Coordenação | `coordenacao@jabcar.ufrr.br` | Operação da frota e aprovação de solicitações |
| Solicitante | `ana.ribeiro@jabcar.ufrr.br` | As próprias solicitações |
| Motorista | `jose.motorista@jabcar.ufrr.br` | A própria agenda e o ciclo da viagem |
| Desenvolvimento | `dev@jabcar.ufrr.br` | Perfil técnico, para manutenção e testes |

> **São contas de demonstração, com senha publicada.** Antes de qualquer uso real, troque as
> senhas, gere um `JWT_SECRET` próprio e defina a `CRYPTO_KEY` — o `.env.example` explica cada
> um.

**Passageiro** não tem conta: ele recebe um link com QR Code e confirma a presença por ele.

**Primeiro acesso.** Toda conta criada pela Administração nasce com a senha padrão
institucional e o sistema exige a troca antes de liberar qualquer tela — inclusive na API, não
só na interface.

---

## 5. Roteiro de demonstração

Sequência que mostra o sistema inteiro em cerca de dez minutos.

**1. Solicitação com validação automática.** Entre como **Solicitante** → *Solicitações* →
**Nova solicitação**. Marque a saída para daqui a poucas horas: o sistema recusa por
antecedência mínima. Corrija a data e envie.

**2. Aprovação e agendamento.** Entre como **Coordenação**. A solicitação aparece no painel →
abra → **Aprovar** → **Agendar viagem**. Tente escolher um veículo já reservado no mesmo
horário para ver a recusa por conflito de agenda.

**3. Confirmação do passageiro.** Em *Agenda de viagens*, abra a viagem e mostre o QR Code.
Abra o link em outra aba e confirme a presença — sem login.

**4. Ciclo da viagem.** Entre como **Motorista** → *Agenda de viagens* → confirmar chegada →
iniciar viagem (pede quilometragem e foto do odômetro) → encerrar. Registre uma ocorrência.

**5. Relatórios.** De volta à Coordenação → *Relatórios*: consumo de combustível, situação da
frota, gastos com manutenção e movimentação, com opção de imprimir ou salvar em PDF.

**6. Supervisão.** Entre como **Administrador** → *Supervisão e regras*: trilha de auditoria
com filtros e exportação, permissões por perfil e parâmetros de negócio com histórico de
alteração.

---

## 6. Arquitetura

Cliente-servidor desacoplado, com princípios do padrão MVC na organização do servidor.

```
Navegador  ──HTTP──▶  API REST  ──SQL──▶  Banco de dados
 React 18              Node 22              MariaDB 10.4
                    Express 4.22
```

| Camada | Pasta | Responsabilidade |
|---|---|---|
| View | `web/src` | Telas, navegação e estado da interface |
| Controller | `server/src/controllers` | Regras de negócio e validações |
| Model | `server/src/models` | Acesso ao banco — **todo o SQL vive aqui** |
| Rotas | `server/src/routes` | Mapeamento de URL para método do controller |
| Middlewares | `server/src/middlewares` | Autenticação, controle de acesso, cache e erros |
| Serviços | `server/src/services` | Rotinas automáticas e envio de avisos |

A separação não é só convenção: uma verificação automatizada (`npm run rnf009`) procura SQL
fora da camada de modelo e reprova se encontrar.

Detalhes em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md), com os diagramas
[`arquitetura-mvc.svg`](docs/arquitetura-mvc.svg) e
[`modelo-banco-der.svg`](docs/modelo-banco-der.svg).

---

## 7. Estrutura de pastas

```
jabcar/
├── INICIAR.bat              atalho de instalação e execução (Windows)
├── package.json             scripts que orquestram servidor e interface
│
├── docs/                    documentação técnica
│   ├── ARQUITETURA.md       o padrão aplicado, arquivo por arquivo
│   ├── RASTREABILIDADE.md   matriz requisito → implementação
│   ├── CONFIGURAR-EMAIL.md  como ligar os avisos por e-mail e Telegram
│   └── PROCEDIMENTO-MANUTENCAO.md
│
├── server/                  CONTROLLER + MODEL
│   ├── .env.example         modelo de configuração (o .env real não é versionado)
│   └── src/
│       ├── index.js         inicialização do Express
│       ├── config/          variáveis de ambiente e pool de conexões
│       ├── database/        schema.sql, migrações e dados de demonstração
│       ├── models/          MODEL — todo o SQL, uma classe por entidade
│       ├── controllers/     CONTROLLER — regras de negócio
│       ├── routes/          mapeamento URL → controller
│       ├── middlewares/     autenticação, acesso, cache e tratamento de erros
│       ├── services/        rotinas do ator Sistema e envio de avisos
│       └── utils/           funções de apoio
│
├── web/                     VIEW — interface React
│   └── src/
│       ├── App.jsx          rotas e layout com menu por perfil
│       ├── api.js           cliente HTTP e formatadores
│       ├── auth.jsx         contexto de sessão
│       ├── componentes.jsx  composições sobre o shadcn/ui
│       └── pages/           uma tela por área funcional
│
└── verificacoes/            scripts que medem os requisitos não funcionais
    ├── COMO-REPRODUZIR.md   como repetir cada medição
    ├── bloco3/              interface, responsividade e acessibilidade
    └── bloco4/              carga, disponibilidade, segurança e backup
```

---

## 8. Comandos disponíveis

Todos a partir da pasta do projeto.

### Preparação

| Comando | O que faz |
|---|---|
| `npm run install:all` | Instala as bibliotecas do servidor e da interface |
| `npm run migrar` | Cria o banco e as tabelas; pode rodar quantas vezes quiser |
| `npm run seed` | Apaga tudo e recarrega os dados de demonstração |
| `npm run banco` | Migração e seed em sequência |

### Uso

| Comando | O que faz |
|---|---|
| `npm run dev` | Sobe a API e a interface juntas, com recarga automática |
| `npm run build` | Compila a interface para produção |
| `npm start` | Sobe a API servindo a interface já compilada |

### Operação e diagnóstico

| Comando | O que faz |
|---|---|
| `npm run backup` | Gera uma cópia do banco |
| `npm run diagnostico` | Investiga falhas de busca de endereço e de envio de avisos |
| `npm run testar-email` | Envia uma mensagem de teste e mostra a resposta do servidor |
| `npm run verificar-cripto` | Confere se os documentos sensíveis estão cifrados em repouso |
| `npm run limpar-testes` | Remove os registros criados pelos testes de carga |

> **Sobre anexos grandes.** Fotos e PDFs ficam gravados na própria linha da tabela, então o
> `INSERT` precisa caber no `max_allowed_packet` do MySQL — que vem com 1 MB na instalação
> padrão, pouco para uma foto com um documento. A migração eleva o valor para 32 MB
> automaticamente, mas o ajuste se perde quando o serviço reinicia. Para torná-lo permanente,
> acrescente ao `my.ini` (no XAMPP, `xampp/mysql/bin/my.ini`), na seção `[mysqld]`:
>
> ```ini
> [mysqld]
> max_allowed_packet=32M
> ```
>
> Sem isso o sistema continua funcionando: anexos grandes são recusados com uma mensagem
> clara, em vez de erro interno.

---

## 9. Verificação dos requisitos

O que distingue este projeto de um protótipo comum é que ele foi **medido**, não apenas
construído. Cada requisito não funcional tem um script que o verifica, grava a evidência em
arquivo e reprova sozinho quando o limite é violado.

```bash
npm run verificar-tudo    # executa a bateria inteira, na ordem
npm run consolidar        # reúne os resultados num arquivo só
```

| Comando | O que mede |
|---|---|
| `npm run rnf007` | Matriz de rotas × perfis: acesso permitido e acesso negado |
| `npm run rnf008` | Algoritmo de hash das senhas e ausência de segredo no repositório |
| `npm run rnf009` | Separação em camadas e documentação dos módulos |
| `npm run rnf011` | Importação de planilhas no limite declarado |
| `npm run rf002` | Quem pode redefinir senha e se a troca obrigatória vale na API |
| `npm run rf031` | Reservas concorrentes para o mesmo veículo, motorista ou escala |
| `npm run bloco3` | Responsividade, eficiência dos fluxos e acessibilidade (WCAG 2.1) |
| `npm run rnf001` | Tempo de resposta sob carga |
| `npm run rnf012` | Escalabilidade com 500 usuários simultâneos |
| `npm run rnf006` | Vulnerabilidades e resistência a ataques comuns |
| `npm run rnf005` | Ciclo de backup e restauração, com RTO medido |
| `npm run rnf004` | Disponibilidade, por sondagem contínua |

Os blocos de carga exigem o [Grafana k6](https://k6.io) instalado e no `PATH`. Os de interface
exigem o Playwright, instalado junto com as dependências.

O procedimento de cada medição está em
[`verificacoes/COMO-REPRODUZIR.md`](verificacoes/COMO-REPRODUZIR.md), e os resultados da última
execução em [`verificacoes/RESULTADOS.md`](verificacoes/RESULTADOS.md).

---

## 10. Configuração

Tudo fica em `server/.env`, criado a partir de `server/.env.example`. O arquivo real **não é
versionado**: ele guarda as chaves do sistema.

| Variável | Para que serve |
|---|---|
| `PORT` | Porta da API. Se alterar, ajuste o `target` do proxy em `web/vite.config.js` |
| `JWT_SECRET` | Assina os tokens de sessão. Troque antes de qualquer uso real |
| `TOKEN_EXPIRA` | Duração da sessão, como `8h` ou `30m` |
| `CRYPTO_KEY` | Cifra CNH e CPF em repouso. **Decida antes do primeiro uso** — trocá-la depois torna ilegível o que já foi gravado |
| `DB_USER` / `DB_PASSWORD` | Credenciais do banco. No XAMPP, `root` sem senha |
| `DB_NAME` | Nome da base. Criada pela migração |
| `SMTP_*` | Servidor de e-mail dos avisos. Vazio desliga o canal, sem erro |
| `TELEGRAM_BOT_TOKEN` | Bot criado no @BotFather. Vazio desliga o canal |
| `APP_URL` | Endereço que o passageiro alcança. Um link para `localhost` não abre no celular dele |

O `.env.example` comenta cada campo com o que acontece quando ele fica vazio. Para os canais de
aviso, veja [`docs/CONFIGURAR-EMAIL.md`](docs/CONFIGURAR-EMAIL.md).

---

## 11. Solução de problemas

| Sintoma | O que fazer |
|---|---|
| `'node' não é reconhecido` | Instale o Node.js e **abra um terminal novo** |
| `Não foi possível conectar ao banco de dados` | O MySQL não está rodando. No XAMPP, clique em *Start* |
| `ER_ACCESS_DENIED_ERROR` | Usuário ou senha errados em `server/.env` |
| `Banco de dados não encontrado` | Execute `npm run migrar` |
| Login recusa a senha certa | Os dados de demonstração não foram carregados: `npm run seed` |
| Tela em branco ou "Sessão expirada" | A API não está rodando. Confira o terminal e recarregue |
| `Porta 3333 já está em uso` | Feche a execução anterior, ou altere `PORT` no `.env` |
| `Porta 5173 já está em uso` | Feche o outro Vite, ou altere a porta em `web/vite.config.js` |
| Erro vindo de dentro de `node_modules` | Apague `server/node_modules` e `web/node_modules` e rode `npm run install:all` |

**Se a janela do `INICIAR.bat` fechar antes de você ler o erro:** abra a pasta do projeto,
clique na barra de endereço, digite `cmd` e Enter; na janela preta, digite `INICIAR.bat`. A
mensagem fica visível.

**Se o projeto estiver numa pasta sincronizada** (OneDrive, Google Drive, Dropbox), a
sincronização pode corromper os milhares de arquivos pequenos que o `npm install` cria. Pause
a sincronização durante a instalação, ou — melhor — mantenha o projeto numa pasta local, como
`C:\jabcar`.

---

## 12. Limitações conhecidas

Protótipo funcional, validado em ambiente de desenvolvimento. O que ainda não foi feito está
declarado aqui, e não escondido:

- **Sem implantação em servidor.** Todas as medições foram feitas em máquina única, com a
  aplicação, o banco e as ferramentas no mesmo equipamento e sem latência de rede. Os tempos
  medidos não se transferem diretamente para um ambiente institucional.
- **Sem avaliação com os usuários finais.** A verificação foi técnica e automatizada; não houve
  teste de usabilidade com os servidores que usariam o sistema.
- **Sem teste de penetração independente.** Foram executadas varredura de dependências e
  verificações automatizadas contra a aplicação no ar, o que não substitui um avaliador
  externo.
- **Backup em pasta sincronizada.** Protege contra perda do equipamento, mas a sincronização
  propaga exclusões — não substitui cópia em destino segregado.
- **Acessibilidade conferida sem leitor de tela.** A auditoria automatizada cobre estrutura,
  rótulos e navegação por teclado; a experiência com tecnologia assistiva real não foi avaliada.
- **Sem autenticação multifator e sem pipeline de integração contínua.**
- **WhatsApp substituído por Telegram.** A API do WhatsApp Business exige verificação
  empresarial, aprovação prévia de modelos e provedor pago. O aviso por e-mail foi mantido
  como previsto.

---

## 13. Licença

Distribuído sob a licença MIT. Veja [`LICENSE`](LICENSE).

---

<div align="center">

**JabCar** · Universidade Federal de Roraima · Ciência da Computação

</div>
