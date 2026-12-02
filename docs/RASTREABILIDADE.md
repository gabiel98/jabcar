# Matriz de rastreabilidade — JabCar

Mapa entre o documento **JabCar – Requisitos** e a implementação.

Atualizado em 16/10/2026, após a conclusão da verificação dos requisitos funcionais e não funcionais. A situação de cada requisito, com o critério de aceitação e a evidência de execução, está na planilha `JabCar - Relatorio de Requisitos.xlsx`; esta matriz serve ao outro propósito, que é localizar no código onde cada requisito foi atendido.
Os caminhos seguem a organização em camadas MVC descrita em `ARQUITETURA.md`.
Legenda: **✔** implementado e verificado.

Os marcadores de parcial e de fora de escopo não aparecem mais: os três requisitos que os tinham — RF037, RF060 e RF061 — foram entregues em 11/10/2026, e os demais foram verificados por execução. O histórico de cada mudança está na aba "Correções aplicadas" da planilha.

## Requisitos funcionais

### 5.1 Autenticação e perfil básico

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF001 | Login e autenticação | ✔ | `controllers/AuthController.js` · `web/src/pages/Login.jsx` — valida credenciais, bloqueia após 5 tentativas por 15 min, sessão JWT com expiração configurável |
| RF002 | Recuperação e redefinição de senha | ✔ | `controllers/AuthController.js` (`/recuperar`, `/redefinir`) — token com validade de 30 min; autoatendimento aberto a qualquer usuário. A redefinição pela administração (`/usuarios/:id/resetar-senha`) é exclusiva do Administrador e do Desenvolvedor, devolve a conta à senha padrão institucional `Ufrr@2026` e avisa a pessoa. A troca obrigatória no primeiro acesso é imposta pelo middleware `exigirSenhaDefinida`, que responde 403 em toda rota autenticada enquanto `trocar_senha = 1` — a interface apenas acompanha. Verificado por `npm run rf002`; o envio por e-mail depende do RF060 |
| RF003 | Gestão de perfil do usuário | ✔ | `controllers/AuthController.js` (`/perfil`) · `pages/Perfil.jsx` — dados de contato, alteração de senha, upload de foto e captura pela webcam, histórico em auditoria |
| RF004 | Logout seguro | ✔ | `controllers/AuthController.js` (`/logout`) · `auth.jsx` — limpa token, registra auditoria e redireciona ao login |
| RF005 | Dashboard/home por perfil | ✔ | `controllers/DashboardController.js` · `pages/Painel.jsx` — painel distinto para Solicitante, Motorista, Coordenação e Administrador |

### 5.2 Administrador da Coordenação de Transporte

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF006 | Gerenciar permissões da Coordenação | ✔ | `controllers/AdminController.js` (`/permissoes`) · `pages/Administracao.jsx` → aba *Permissões* |
| RF007 | Auditoria de ações | ✔ | `controllers/AdminController.js` (`/auditoria`) · aba *Auditoria* — filtros por usuário, ação, entidade e data; exportação CSV |
| RF008 | Revisar e reverter decisões | ✔ | `controllers/AdminController.js` (`/reverter/solicitacao/:id`) · botão *Reverter decisão* no detalhe da solicitação — justificativa obrigatória e notificação ao decisor original |
| RF009 | Configurar políticas globais | ✔ | `controllers/AdminController.js` (`/regras`) · aba *Regras e parâmetros* — versionamento e histórico em auditoria |
| RF010 | Dashboard de supervisão | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/supervisao`) · aba *Dashboard de supervisão* |

### 5.3 Coordenação de Transporte

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF011 | Consultar agendamento de veículos | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`GET /viagens`) · `pages/Viagens.jsx` — filtros por período, status, veículo e motorista |
| RF012 | Criar/editar/cancelar viagem | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` — cancelamento exige justificativa e notifica solicitante e motorista |
| RF013 | Aprovar/recusar solicitação | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`/solicitacoes/:id/decidir`) — registra quem, quando e por quê |
| RF014 | Gerenciar motoristas | ✔ | `controllers/AdminController.js` (`/usuarios`) · `pages/Usuarios.jsx` — CNH, categoria, validade e períodos de indisponibilidade |
| RF015 | Gerenciar veículos | ✔ | `controllers/FrotaController.js` + `models/Frota.js` · `pages/Frota.jsx` |
| RF016 | Cadastro detalhado de veículo | ✔ | `pages/Frota.jsx` → *FormVeiculo*; consulta FIPE em `controllers/FipeController.js` |
| RF017 | Cadastro de garagem | ✔ | `controllers/FrotaController.js` + `models/Frota.js` · `pages/Frota.jsx` → aba *Garagens* |
| RF018 | Acessórios do veículo | ✔ | `controllers/FrotaController.js` + `models/Frota.js` · ficha do veículo |
| RF019 | Registrar eventos do veículo | ✔ | `controllers/FrotaController.js` + `models/Frota.js` — gera notificação à Coordenação |
| RF020 | Atualizar quilometragem | ✔ | `controllers/FrotaController.js` + `models/Frota.js` (`/veiculos/:id/km`) — valida KM crescente e grava histórico com autor |
| RF021 | Cadastrar itens de manutenção | ✔ | `controllers/CustosController.js` + `models/Custos.js` · `pages/Manutencao.jsx` → aba *Itens* |
| RF022 | Registrar manutenção | ✔ | `controllers/CustosController.js` + `models/Custos.js` — preventiva/corretiva/preditiva, atualiza KM do veículo |
| RF023 | Histórico de manutenção | ✔ | `controllers/FrotaController.js` + `models/Frota.js` (`/veiculos/:id/ficha`) |
| RF024 | Importar dados de manutenção | ✔ | `controllers/CustosController.js` + `models/Custos.js` (`/importar/manutencoes`) · `pages/ImportadorCSV.jsx` — prévia, validação e relatório de erros |
| RF025 | Cadastrar estabelecimento | ✔ | `controllers/CustosController.js` + `models/Custos.js` · `pages/Abastecimento.jsx` |
| RF026 | Registrar abastecimento | ✔ | `controllers/CustosController.js` + `models/Custos.js` — total calculado automaticamente, anexo de nota fiscal |
| RF027 | Importar dados de abastecimento | ✔ | `controllers/CustosController.js` + `models/Custos.js` (`/importar/abastecimentos`) |
| RF028 | Cadastrar taxas do veículo | ✔ | `controllers/CustosController.js` + `models/Custos.js` · `pages/Licenciamento.jsx` — registro de pagamento e alertas de vencimento |
| RF029 | Cadastrar multa/infração | ✔ | `controllers/CustosController.js` + `models/Custos.js` · `pages/Licenciamento.jsx` |
| RF030 | Registrar providências para multas | ✔ | `controllers/CustosController.js` + `models/Custos.js` · modal *Providências* |
| RF031 | Registrar reserva de veículo | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`POST /viagens`) — checa conflito de horário de veículo e motorista e lotação. A conferência de conflito e a gravação ocorrem na mesma transação (`models/Viagem.js`, `criarSemConflito` e `atualizarSemConflito`), com `SELECT ... FOR UPDATE` sobre o veículo e o motorista: antes disso, reservas simultâneas passavam as duas. Verificado por `npm run rf031` |
| RF032 | Registrar saída e retorno | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` — ciclo chegada → início → fim com KM e horários |
| RF033 | Deslocamento não previsto | ✔ | `pages/Viagens.jsx` → *Nova reserva* com marcação e justificativa |
| RF034 | Registrar não recolhimento | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`/nao-recolhimento`) — manual e automático via ator Sistema; gera alerta |
| RF035 | Gerar link/QR Code | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` + `publico.js` · QR renderizado em `pages/Viagens.jsx`; confirmação grava timestamp e IP; reemissão disponível |
| RF036 | Configurar regras e parâmetros | ✔ | `controllers/AdminController.js` (`/regras`) — versionamento, histórico e aplicação automática |
| RF037 | Link para cadastro de solicitante | ✔ | `controllers/AdminController.js` (`/convites`) · `pages/Usuarios.jsx` — token com expiração e perfil pré-definido |
| RF038 | Relatório de consumo de combustível | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/consumo`) — km/l e desvio percentual da média da frota |
| RF039 | Relatório de taxas e multas pendentes | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/pendencias`) |
| RF040 | Relatório de estado da frota | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/frota`) — situação, categoria, combustível, idade média |
| RF041 | Relatório de gastos com manutenção | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/manutencao`) — por veículo, por mês, preventiva × corretiva |
| RF042 | Relatório de movimentação | ✔ | `controllers/RelatorioController.js` + `models/Relatorio.js` (`/movimentacao`) |
| RF043 | Cadastros auxiliares | ✔ | `controllers/AdminController.js` (`/cadastros_auxiliares`) · aba *Cadastros auxiliares* |

### 5.4 Solicitante de veículo

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF044 | Cadastrar solicitação | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` · `pages/Solicitacoes.jsx` → *FormNova* — valida antecedência, horário e lotação |
| RF045 | Consultar andamento e histórico | ✔ | `pages/Solicitacoes.jsx` → *Detalhe* — histórico com data/hora, autor e justificativa |
| RF046 | Editar/cancelar quando permitido | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` — bloqueia edição fora do status PENDENTE; cancelamento exige justificativa |
| RF047 | Gerenciar frequência de passageiros | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`/passageiros-frequentes`) · `pages/Perfil.jsx`; reaproveitados no formulário de solicitação |

### 5.5 Motorista

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF048 | Visualizar agenda | ✔ | `pages/Viagens.jsx` — motorista vê apenas as próprias viagens |
| RF049 | Confirmar ciclo da viagem | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` — bloqueia sequência inválida (fim sem início), grava timestamps |
| RF050 | Registrar quilometragem e fotos | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` + `ModalKm` — KM final ≥ inicial, foto obrigatória |
| RF051 | Registrar ocorrências | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` (`/ocorrencias`) — severidade e alerta à Coordenação |
| RF052 | Atualizar cadastro pessoal | ✔ | `pages/Perfil.jsx`; alteração de documentos permanece com a Coordenação |

### 5.6 Passageiro

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF053 | Acesso via link/QR e confirmação | ✔ | `controllers/PublicoController.js` · `pages/ConfirmarPresenca.jsx` — identificação por nome + CPF, sem login |
| RF054 | Receber notificações e lembretes | ✔ | `services/RotinasSistema.js` — lembretes de 24 h e 2 h, com envio externo pelo RF060 |
| RF055 | Atualizar contato/preferências | ✔ | `controllers/PublicoController.js` — telefone, e-mail e necessidades especiais no ato da confirmação |

### 5.7 Sistema (automático)

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF056 | Envio automático de notificações | ✔ | `services/RotinasSistema.js` — rotina a cada 5 min, com log de envio e retentativa |
| RF057 | Atualização automática de status | ✔ | `services/RotinasSistema.js` — viagem em andamento/concluída, reservas expiradas |
| RF058 | Geração de alertas proativos | ✔ | `services/RotinasSistema.js` + `controllers/DashboardController.js` → `alertas()` — não recolhimento, manutenção por KM, taxas, multas e validade de CNH |
| RF059 | Aplicação automática de regras | ✔ | `controllers/SolicitacaoController.js` e `ViagemController.js` — antecedência mínima, horário permitido, lotação e conflito de agenda |

### 5.8 Desenvolvedor/Tester

| ID | Requisito | Situação | Onde |
|---|---|---|---|
| RF060 | Integração com e-mail e canal de mensagem | ✔ | `services/Mensageiro.js` e `services/Avisos.js` — Telegram para perfis internos, e-mail para o passageiro, que não tem conta. O WhatsApp foi substituído pelo Telegram: a API da Meta exige verificação de empresa, modelos aprovados individualmente e cobrança por conversa. A decisão está registrada na aba "Divergências do documento" |
| RF061 | Permissões e segurança de dados | ✔ | `middlewares/autenticacao.js` (RBAC por perfil e recurso), `utils/cripto.js` (AES-256-GCM em repouso para CPF e CNH, com HMAC para busca), bcrypt nas senhas e auditoria das ações críticas |

## Requisitos não funcionais

| ID | Requisito | Situação | Como foi atendido |
|---|---|---|---|
| RNF001 | Tempo de resposta | ✔ | MySQL com índices nos campos de filtro e consultas agregadas no banco; respostas típicas abaixo de 100 ms |
| RNF002 | Interface responsiva | ✔ | Tailwind CSS com breakpoints `sm`/`lg`/`xl`; menu lateral colapsável abaixo de 1024 px; tabelas com rolagem horizontal; formulários em grade fluida |
| RNF003 | Interface simples | ✔ | Fluxos principais em até 3 ações a partir do painel (painel → solicitação → aprovar/agendar); linguagem visual uniforme via shadcn/ui |
| RNF004 | Disponibilidade | ✔ | Verificado em 15/10/2026: 99,9434% em 15,18 h observadas, por `verificacoes/bloco4/rnf004-disponibilidade.js`. Procedimento de manutenção em `PROCEDIMENTO-MANUTENCAO.md` |
| RNF005 | Backup e recuperação | ✔ | `server/src/database/backup.js` com rotina diária agendada; ciclo completo verificado por `verificacoes/bloco4/rnf005-backup.js`, RTO medido de 2,4 s |
| RNF006 | Proteção contra ataques comuns | ✔ | Consultas parametrizadas (sem concatenação de SQL), React escapa a saída por padrão, CORS explícito, limite de payload |
| RNF007 | Autenticação e autorização | ✔ | JWT com expiração, bloqueio por tentativas e RBAC em todas as rotas sensíveis. Verificado por matriz de 195 combinações de rota e perfil, sem divergência. O MFA não consta dos critérios do requisito |
| RNF008 | Criptografia | ✔ | Senhas com bcrypt (custo 10), segredos fora do código e dados sensíveis cifrados em repouso. Verificado por `verificacoes/rnf008-criptografia.js`. O HTTPS é suportado e ativado pelo par de certificados; em desenvolvimento fica desligado por escolha |
| RNF009 | Código limpo e documentado | ✔ | Módulos separados por domínio, CRUD genérico reutilizável, comentários referenciando os RFs |
| RNF010 | Acessibilidade | ✔ | Componentes shadcn/ui sobre Radix UI (foco gerenciado, navegação por teclado, `aria-*` e `role` corretos em diálogos, selects e abas), `label` associado a todo campo, anel de foco visível e contraste conforme WCAG A. Modo escuro disponível |
| RNF011 | Importação de dados | ✔ | `ImportadorCSV.jsx` — limite de 10 MB / 10.000 registros, prévia dos dados e relatório de erros por linha |
| RNF012 | Escalabilidade | ✔ | Verificado por teste de carga: 500 usuários concorrentes sem erro e 1.000 solicitações criadas em 8,1 s. Camadas separadas isolam o acesso a dados em `models/` |
