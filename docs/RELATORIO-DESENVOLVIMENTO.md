# Relatório de desenvolvimento — JabCar

Registro do trabalho de programação realizado sobre o sistema durante as sessões de verificação dos requisitos. Os números de linhas, arquivos e rotas foram conferidos diretamente no código-fonte no momento em que este relatório foi gerado.

---

## 1. Panorama do sistema

| Camada | Medida |
|---|---|
| Servidor (Node.js + Express) | 4.228 linhas de JavaScript |
| Interface (React + Vite) | 6.659 linhas de JSX e JS |
| Esquema do banco (MySQL) | 401 linhas de SQL |
| Rotas HTTP declaradas | 91 |
| Modelos | 8 |
| Controllers | 10 |
| Páginas da interface | 15 |

A organização segue o padrão MVC descrito na Seção 4.3 do TCC: todo o SQL vive em `server/src/models/`, as regras de negócio em `server/src/controllers/`, e os arquivos de rota apenas mapeiam URL para método. Durante o trabalho houve uma violação dessa separação, corrigida no item 5.3.

---

## 2. Acentuação do texto de interface

O sistema havia sido escrito sem acentos no texto visível ao usuário. A correção precisava alcançar apenas as cadeias de texto exibidas, preservando nomes de variáveis, colunas do banco, chaves de objeto e identificadores dentro de interpolações.

A primeira tentativa, baseada em expressões regulares, corrompeu identificadores dentro de `${}` e foi revertida. A solução final é um **analisador léxico** que percorre cada arquivo caractere a caractere, distinguindo código de literal de texto, e só reescreve o segundo. O script vive em `server/src/database/acentuar.js` e é executável por `npm run acentuar`.

Foi acrescentado ao script um verificador que compara toda palavra acentuada com os nomes de coluna declarados em `schema.sql`, para impedir que uma acentuação indevida chegue a uma consulta SQL. Esse verificador nasceu de três defeitos reais encontrados depois da primeira execução, descritos no item 5.1.

---

## 3. Requisitos funcionais implementados ou corrigidos

Doze requisitos mudaram de situação durante a verificação. A tabela abaixo resume o que foi programado em cada um.

| Requisito | O que foi implementado | Onde |
|---|---|---|
| RF002 | Tela de troca obrigatória de senha, que substitui toda a interface enquanto a senha institucional não for trocada | `pages/TrocarSenhaObrigatoria.jsx` (102 linhas) |
| RF003 | Componente de foto de perfil com recorte quadrado, redução para 320 px e captura por webcam (ver ressalva no item 5.4) | `components/FotoUsuario.jsx` |
| RF006 | Aplicação do middleware de permissão em dezesseis pontos, sendo dez em rotas individuais e seis montados sobre grupos de caminhos, mais o endpoint de consulta das permissões vigentes | `routes/*.js`, `middlewares/autenticacao.js` |
| RF007 | Sete filtros na trilha de auditoria, contagem de registros e exportação em CSV | `models/Sistema.js`, `controllers/AdminController.js` |
| RF009 | Restrição da alteração de regras globais ao perfil administrativo | `routes/admin.routes.js` |
| RF010 | Restrição do painel de supervisão ao perfil administrativo | `routes/relatorios.routes.js` |
| RF011 | Filtros por veículo, motorista e solicitante, busca livre em sete campos e paginação com `LIMIT`/`OFFSET` | `models/Viagem.js` (293 linhas) |
| RF012 | Tela de edição de viagem e reescrita da gravação parcial, que passou a alterar apenas os campos enviados | `pages/Viagens.jsx`, `models/Viagem.js` |
| RF014 | Verificação de impedimento do motorista por indisponibilidade, sobreposição de período e validade da habilitação | `models/Usuario.js` (173 linhas) |
| RF015 | Três colunas novas na tabela de veículos e verificação de impedimento na reserva | `models/Frota.js` (123 linhas), `database/migrar.js` |
| RF016 | Serviço de consulta à tabela FIPE e componente de foto do veículo | `services/Fipe.js` (90 linhas), `components/FotoVeiculo.jsx` (107 linhas) |
| RF019 | Componente de anexos e validador no servidor | `components/Anexos.jsx` (190 linhas), `utils/anexos.js` (77 linhas) |

### Detalhamento dos casos de maior extensão

**RF011 — filtros e paginação da agenda.** O método `Viagem.listarDetalhado` foi reescrito para aceitar motorista, solicitante, status, veículo, período e busca livre, devolvendo `{ registros, total, pagina, paginas, por_pagina }`. O número de itens por página é limitado entre 1 e 200 para impedir que uma requisição peça a tabela inteira. Foi criado o método `opcoesDeFiltro()`, que alimenta os seletores apenas com valores que existem na base.

**RF012 — edição de viagem.** O método `atualizarDados` passou a percorrer uma lista branca de campos permitidos e a escrever somente os que vieram na requisição. Antes, uma edição parcial apagava itinerário, ponto de embarque e data de retorno, porque os campos ausentes eram gravados como nulos. A edição também passou a exigir status agendado e a refazer a checagem de lotação, que só existia na criação.

**RF016 — integração com a FIPE.** O serviço encadeia quatro consultas à API pública que espelha a tabela da Fundação Instituto de Pesquisas Econômicas: marcas, modelos, anos e valor. Guarda o resultado em memória por seis horas e aborta cada requisição após oito segundos. Falhas da API externa são traduzidas para mensagem de tela, mantendo os campos preenchíveis à mão.

**RF019 — anexos.** O componente de interface aceita vários arquivos, reduz imagens para 1.280 px no navegador e lista cada arquivo com nome e tamanho. O validador do servidor confere tipo, tamanho por arquivo, tamanho somado e quantidade, porque a checagem do navegador é conveniência e a API pode ser chamada diretamente. Para que a validação também valesse na edição, o `ControllerBase` ganhou o gancho `antesDeAtualizar`, que antes só existia na criação. O mesmo componente atende o RF029 e o RF044 sem código adicional.

---

## 4. Componentes reaproveitáveis criados

| Componente | Função |
|---|---|
| `Paginacao` | Navegação de páginas, usada na agenda e disponível para as demais listagens |
| `Calendario` | Grade de seis semanas com navegação de mês e destaque do dia corrente |
| `TabelaSimples` (ordenação) | Ordenação por clique no título da coluna, com suporte a texto, número e data |
| `Anexos` | Campo de múltiplos arquivos com validação e pré-visualização |
| `FotoVeiculo` | Envio de imagem preservando a proporção, diferente do recorte quadrado do perfil |

A ordenação por clique no cabeçalho foi aplicada ao grupo Gestão da frota. O calendário foi inicialmente concebido para a agenda do motorista e, por decisão registrada em sessão, estendido a todos os perfis.

---

## 5. Defeitos encontrados e corrigidos

### 5.1 Decorrentes da acentuação

Três nomes de coluna foram acentuados indevidamente e quebraram consultas em produção: `situação` no `DashboardController`, `ação` e `descrição` em modelos. O painel passou a responder 500 e os filtros da auditoria pararam de funcionar. Além disso, um endereço de e-mail acentuado entrou no banco pela carga inicial, e acentuações de sentido errado foram corrigidas, entre elas "O sistema válida", com o verbo grafado como adjetivo.

Uma dessas ocorrências sobreviveu à primeira correção e só foi localizada nesta auditoria: o botão de confirmação da foto de perfil exibia "Usar está foto", com o verbo no lugar do pronome demonstrativo. Corrigido para "Usar esta foto" em `components/FotoUsuario.jsx`.

### 5.4 Captura por webcam (RF003)

A captura por webcam está implementada em `FotoUsuario.jsx`: o componente solicita o fluxo de vídeo, exibe a prévia, captura o quadro em um `canvas` e trata separadamente permissão negada, ausência de câmera e câmera ocupada.

O caminho de sucesso, porém, **nunca foi confirmado**. Na verificação do RF003, a câmera estava em uso por outro programa, e o que se observou foi o tratamento do erro, não a captura. A evidência registrada na planilha descrevia a funcionalidade como validada, o que era impreciso.

Ao reexaminar o código nesta auditoria, foi encontrado um defeito que explica a falha relatada em uso. O fluxo de vídeo era atribuído ao elemento `<video>` imediatamente após a permissão ser concedida, mas esse elemento só passa a existir quando o modal termina de montar seu conteúdo. Quando a permissão era concedida antes da montagem, a referência ainda era nula, o fluxo era obtido e descartado sem chegar à tela, e a janela ficava parada em "Iniciando a câmera..." com o botão de captura desabilitado, sem mensagem de erro.

A correção aguarda a montagem do elemento antes de atribuir o fluxo, com limite de dois segundos e mensagem explícita caso ele não apareça. O caminho de sucesso continua pendente de teste.

Vale registrar também a restrição de contexto seguro: `getUserMedia` só está disponível em `localhost` ou em HTTPS. Um acesso pelo endereço de rede da máquina, em HTTP comum, faz o navegador ocultar a API, e o componente exibe "Este navegador não permite acesso a câmera". Essa condição está documentada no README.

### 5.2 De lógica

| Defeito | Efeito | Correção |
|---|---|---|
| `LEFT JOIN viagens` na listagem de solicitações | Linhas duplicadas quando havia mais de uma viagem vinculada | Substituído por subconsultas que selecionam a última viagem não cancelada |
| `delete corpo.foto` antes de gravar o veículo | A foto nunca era enviada ao servidor | Remoção da linha |
| Ano 32000 na resposta da FIPE | O valor seria gravado como ano do veículo | Passou a devolver ano nulo com marcação de zero quilômetro |

### 5.3 Estruturais

Uma consulta SQL vivia no `DashboardController`, única violação da separação em camadas em todo o projeto. Foi movida para `Frota.contarPorSituacao()`.

O limite `max_allowed_packet` do MySQL, de 1 MB na instalação padrão, impedia gravar um registro com anexos. A migração passou a elevá-lo para 32 MB, o erro foi traduzido para resposta 413 com mensagem legível, e o README documenta o ajuste permanente no `my.ini`.

O middleware `tratarErros` ganhou tratamento para pacote grande demais, corpo acima do limite do `express.json` e JSON malformado, situações que antes caíam como erro interno sem indicar a causa.

---

## 6. Infraestrutura de banco

A migração (`database/migrar.js`, 104 linhas) tornou-se idempotente: como o MySQL não aceita `ADD COLUMN IF NOT EXISTS`, cada coluna é consultada em `information_schema.columns` antes da alteração, o que permite executar o script mais de uma vez sem erro.

Quatro colunas foram acrescentadas à tabela de veículos: `indisponivel_de`, `indisponivel_ate`, `motivo_indisponibilidade` e `codigo_fipe`.

---

## 7. Situação ao final do período

Dos 61 requisitos funcionais, 46 estão conformes, 13 a revisar, 1 a refazer e 1 não implementado. Na execução, 48 foram aprovados, 10 aprovados com ressalva, 1 reprovado e 2 não testados. Nenhum requisito de prioridade essencial está reprovado.

O RF060 constava da planilha como "fora do escopo". A classificação foi revista nesta auditoria: o Documento de Requisitos atribui a ele prioridade **Importante**, define três critérios de aceitação, e a seção de escopo negativo desse mesmo documento não o exclui — ela menciona apenas a aplicação móvel e funcionalidades não previstas nos requisitos. Como não existe declaração prévia que o retire do escopo, a situação correta é **não implementado**, e o requisito passa a ser declarado como limitação na seção de resultados do TCC. A planilha foi atualizada.

### Pendências de programação

| Item | Descrição | Esforço |
|---|---|---|
| RF037 | Falta a tela de cadastro por convite; o link é gerado e o token validado, mas o fluxo não se completa | Uma página nova e um método de controller |
| RF060 | Conexão com provedor externo de e-mail e mensagem; a camada de notificação já registra canal e conteúdo | Depende de credenciais institucionais |
| RF003 | Confirmar a captura por webcam com a câmera livre, após a correção do item 5.4 | Apenas teste |
| RF029 e RF044 | Acoplar o componente `Anexos` às telas de multas e de solicitações | Sem código novo |
| Suíte de testes automatizados | Não existe nenhuma no projeto: sem Playwright, ESLint, k6, Lighthouse ou axe-core | Necessária para a avaliação dos requisitos não funcionais |

A ausência da suíte de testes é a pendência de maior impacto para o TCC, porque a Seção 4.5.2 descreve a avaliação dos requisitos não funcionais como procedimento a ser realizado, e sem ela os RNF001 a RNF012 permanecem sem resultado na Seção 5.
