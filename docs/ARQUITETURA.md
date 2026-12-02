# Arquitetura do sistema JabCar

Documento de apoio à monografia. Descreve como o padrão Model-View-Controller foi
efetivamente aplicado no código, com os caminhos dos arquivos correspondentes.

---

## 1. Visão geral

O JabCar é uma aplicação web cliente-servidor. A interface é uma *Single Page Application*
executada no navegador, e o servidor expõe uma API REST que concentra as regras de negócio e
o acesso aos dados. A organização interna segue o padrão arquitetural **Model-View-Controller
(MVC)**, adotado por promover a separação de responsabilidades e facilitar a manutenção e a
evolução do sistema (PRESSMAN; MAXIM, 2016; SOMMERVILLE, 2011).

| Camada MVC | Tecnologia | Localização no projeto |
|---|---|---|
| View | React.js (SPA) | `web/src/` |
| Controller | Node.js + Express.js | `server/src/controllers/`, `server/src/routes/`, `server/src/middlewares/` |
| Model | MariaDB 10.4 / MySQL 8 + mysql2 | `server/src/models/`, `server/src/database/` |

O diagrama `arquitetura-mvc.svg` (nesta mesma pasta) representa graficamente essa organização.

---

## 2. Camada Model

Responsável pela representação e manipulação dos dados. Nenhuma regra de negócio reside aqui:
os modelos apenas leem e gravam informações.

**Estrutura de persistência.** O esquema está declarado em `server/src/database/schema.sql`,
com 26 tabelas em InnoDB, chaves estrangeiras explícitas e índices nos campos usados como
filtro. O script `server/src/database/migrar.js` cria o banco e aplica o esquema;
`server/src/database/seed.js` carrega os dados de demonstração.

**Acesso aos dados.** O módulo `server/src/config/banco.js` mantém um *pool* de conexões
`mysql2/promise` e expõe as funções `consultar`, `consultarUm`, `executar` e `transacao`.
Todas as consultas são parametrizadas — o SQL nunca é montado por concatenação de valores,
o que previne injeção de SQL (RNF006).

**Modelos.** Cada entidade do domínio tem um modelo em `server/src/models/`:

| Arquivo | Entidades |
|---|---|
| `Usuario.js` | usuários, perfis de acesso e dados de motorista |
| `Frota.js` | veículos, garagens, acessórios, eventos e histórico de quilometragem |
| `Custos.js` | manutenções, abastecimentos, estabelecimentos, taxas, multas e providências |
| `Solicitacao.js` | solicitações de veículo, passageiros e histórico de alterações |
| `Viagem.js` | viagens, reservas e ocorrências |
| `Sistema.js` | auditoria, notificações, regras, permissões, cadastros auxiliares e convites |
| `Relatorio.js` | consultas analíticas dos relatórios gerenciais |

A classe `ModeloBase` concentra as operações comuns de persistência (listar, buscar, criar,
atualizar, remover e contar). Cada modelo específico a estende e acrescenta apenas as consultas
próprias do seu domínio, o que elimina repetição de SQL e mantém um ponto único de manutenção.

---

## 3. Camada Controller

Intermedia View e Model: recebe a requisição, valida a entrada, aplica as regras de negócio,
solicita a persistência ao Model e devolve a resposta.

**Controllers.** Em `server/src/controllers/`:

| Arquivo | Responsabilidade | Requisitos atendidos |
|---|---|---|
| `AuthController.js` | autenticação, sessão e perfil | RF001–RF004 |
| `DashboardController.js` | painel por perfil e alertas proativos | RF005, RF058 |
| `FrotaController.js` | veículos, garagens, acessórios e eventos | RF015–RF020 |
| `CustosController.js` | manutenção, abastecimento, taxas, multas e importação CSV | RF021–RF030 |
| `SolicitacaoController.js` | solicitações, decisões e reversão | RF008, RF013, RF044–RF047 |
| `ViagemController.js` | reservas, ciclo da viagem e ocorrências | RF031–RF035, RF049–RF051 |
| `AdminController.js` | usuários, permissões, auditoria, regras e convites | RF006, RF007, RF009, RF014, RF036, RF037, RF043 |
| `RelatorioController.js` | relatórios gerenciais | RF010, RF038–RF042 |
| `PublicoController.js` | acesso do passageiro por link/QR Code | RF053–RF055 |

A classe `ControllerBase` implementa as ações CRUD padrão e o registro automático na trilha de
auditoria. Os controllers específicos a estendem e sobrescrevem apenas o que exige tratamento
próprio, por meio dos ganchos `antesDeCriar` e `depoisDeGravar`.

**Rotas.** Os arquivos em `server/src/routes/` fazem exclusivamente o mapeamento entre URL e
método do controller — não contêm regra de negócio. Exemplo de `operacional.routes.js`:

```js
rotas.post('/solicitacoes', rota(SolicitacaoController.criar));
rotas.post('/solicitacoes/:id/decidir', permitir(...PERFIS_GESTAO), rota(SolicitacaoController.decidir));
```

**Middlewares.** Em `server/src/middlewares/`, executam antes dos controllers:

- `autenticacao.js` — valida o token JWT, injeta o usuário na requisição e aplica o controle de
  acesso baseado em papéis (RBAC). Também verifica as permissões que o Administrador concedeu
  a cada perfil (RF006);
- `tratarErros.js` — converte exceções em respostas JSON padronizadas, traduzindo inclusive os
  códigos de erro do MySQL para mensagens compreensíveis ao usuário.

**Serviços.** `server/src/services/RotinasSistema.js` implementa o ator **Sistema**: rotinas
executadas periodicamente pelo servidor, sem interação humana, que atualizam status por regra
temporal, disparam lembretes de viagem e geram alertas proativos (RF056–RF059).

---

## 4. Camada View

Construída em React.js como *Single Page Application*, em `web/src/`. É responsável pela
apresentação das informações, pela interação com o usuário e pelo consumo das APIs
disponibilizadas pelo back-end. Não contém regra de negócio: toda validação relevante é
refeita no servidor.

| Diretório | Conteúdo |
|---|---|
| `pages/` | uma tela por área funcional, com o conteúdo variando conforme o ator autenticado |
| `components/ui/` | componentes de interface reutilizáveis (shadcn/ui sobre Radix UI) |
| `componentes.jsx` | composições próprias do JabCar sobre esses componentes |
| `auth.jsx` | contexto de sessão e restrição de rotas por perfil |
| `api.js` | cliente HTTP que anexa o token JWT e trata respostas de erro |

O roteamento é feito pelo React Router. Rotas protegidas verificam o perfil do usuário antes de
renderizar a tela; a rota pública `/confirmar/:token` atende o ator Passageiro, que acessa o
sistema por link ou QR Code sem realizar login.

---

## 5. Fluxo de uma requisição

Exemplo: a Coordenação aprova uma solicitação de veículo.

1. **View** — o usuário aciona *Aprovar* em `pages/Solicitacoes.jsx`. O módulo `api.js`
   envia `POST /api/solicitacoes/12/decidir` com o token JWT no cabeçalho.
2. **Controller (rota)** — `routes/operacional.routes.js` reconhece a URL e aciona os
   middlewares `autenticar` e `permitir('ADMIN','COORDENACAO')`.
3. **Controller (regra)** — `SolicitacaoController.decidir` valida a decisão, exige
   justificativa em caso de recusa e verifica se a solicitação ainda está pendente.
4. **Model** — `Solicitacao.registrarDecisao` grava a mudança no MySQL;
   `Solicitacao.registrarHistorico`, `Auditoria.registrar` e `Notificacao.enviar`
   persistem o rastro da operação.
5. **Resposta** — o controller devolve JSON; a View recarrega os dados e atualiza a tela.

---

## 6. Observação sobre a aplicação do padrão

Vale registrar, para a defesa, uma ressalva conceitual. O MVC clássico pressupõe as três
camadas em um mesmo processo, com a View observando diretamente o Model. Em arquiteturas
cliente-servidor com SPA e API REST — como esta — o padrão é aplicado **dentro do servidor**
(rotas e controllers sobre modelos de dados), enquanto a comunicação com o cliente segue o
estilo arquitetural REST. O React, por sua vez, adota internamente um fluxo de dados
unidirecional baseado em componentes e estado, e não o MVC em sentido estrito.

Dizer que "o React cumpre o papel da View" é uma leitura corrente e aceita na literatura
aplicada, desde que fique claro que se trata de uma correspondência funcional entre as
responsabilidades das camadas, e não de uma implementação canônica do padrão. Explicitar isso
demonstra domínio do conceito e antecipa uma pergunta provável da banca.

---

## Referências citadas

PRESSMAN, R. S.; MAXIM, B. R. **Engenharia de software: uma abordagem profissional**.
8. ed. Porto Alegre: AMGH, 2016.

SOMMERVILLE, I. **Engenharia de software**. 9. ed. São Paulo: Pearson Prentice Hall, 2011.
