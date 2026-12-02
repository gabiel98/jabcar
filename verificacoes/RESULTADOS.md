# JabCar — resultados consolidados da verificação

Gerado em 27/10/2026, 16:29:59 por `npm run consolidar`.

Este arquivo é escrito a partir das evidências, e reescrito a cada execução. Para corrigir um número, corrija a evidência e gere de novo — editar aqui à mão cria uma segunda versão da verdade que diverge na próxima execução.

## Quadro geral

| Req. | Atributo | Resultado |
|---|---|---|
| RNF001 | Tempo de resposta | p95 de 10.45 ms nas críticas e 10.19 ms nas gerais |
| RNF002 | Responsividade | 0 px de transbordo em 52 medições |
| RNF003 | Eficiência de fluxos | 0 fluxo(s) acima do limite de 3 ações |
| RNF004 | Disponibilidade | 100% em 22.23 h observadas |
| RNF005 | Backup e recuperação | RTO de 1.7 s; 11 de 11 etapas |
| RNF006 | Segurança | 33 de 33 verificações aprovadas |
| RNF007 | Autorização | ver nota: imprime no terminal |
| RNF008 | Criptografia | ver nota: imprime no terminal |
| RNF009 | Qualidade do código | ver nota: imprime no terminal |
| RNF010 | Acessibilidade | 0 violações de nível A em 13 telas |
| RNF011 | Importação | ver nota: imprime no terminal |
| RNF012 | Escalabilidade | 500 usuários, p95 de 659 ms, erro de 0.00% |

## RNF001 — Tempo de resposta

Medido em 27/10/2026, 12:15:08.

- p95 das rotas críticas: **10.45 ms** (limite 3.000 ms)
- p95 das consultas gerais: **10.19 ms** (limite 5.000 ms)
- Requisições: 17414, com taxa de falha de 0.00%
- Duração da execução: 171 s

Série das execuções preservadas:

- `rnf001-2026-10-14-reexecucao-base-engrossada.json` — p95 de 6.75 ms
- `rnf001-2026-10-16-12-22.json` — p95 de 4.95 ms
- `rnf001-2026-10-27-16-15.json` — p95 de 10.45 ms

Cache: redução mediana de **42.8%**, com 5 de 5 rotas servidas do cache em 7 repetições. Invalidação após escrita: confirmada.

- consumo por veículo: 4.61 ms → 4.02 ms (−13%)
- situação da frota: 4.9 ms → 3.28 ms (−33%)
- manutenções por período: 6.38 ms → 3.06 ms (−52.1%)
- pendências abertas: 4.48 ms → 2.56 ms (−42.8%)
- movimentação de viagens: 8.49 ms → 3.31 ms (−61.1%)

## RNF002 — Interface responsiva

Medido em 26/10/2026, 13:44:39.

- **52 medições**: 13 telas × 4 resoluções
- Transbordo máximo: **0 px** (tolerância de 2 px)
- Acima da tolerância: 0
- Inclui a tela pública de confirmação: sim

Resoluções: 320x568 (piso do requisito), 768x1024 (tablet), 1366x768 (notebook), 1920x1080 (teto do requisito)

## RNF003 — Eficiência dos fluxos

Medido em 26/10/2026, 13:44:53. Limite: 3 ações.

- **3 ações**, 0.9 s — Criar solicitação (Solicitante, pelo atalho do painel)
- **4 ações**, 1 s — Criar solicitação (caminho longo, pelo menu)  *(comparação, sem limite)*
- **3 ações**, 1 s — Aprovar solicitação (Coordenação)
- **0 ações**, 0 s — Consultar agenda do dia (Motorista)
- **1 ações**, 0.3 s — Abrir calendário de viagens (Coordenação)
- **1 ações**, 0.2 s — Abrir situação da frota (Coordenação)

Fluxos acima do limite: **0**.

## RNF004 — Disponibilidade

Observação de 26/10/2026, 13:46:21 a 27/10/2026, 12:00:25.

- Disponibilidade: **100%** (alvo 99.9%)
- Sondas: 15967, a cada 5 s
- Tempo observado: **22.23 h** de uma janela de 22.23 h (cobertura de 100%)
- Indisponível: 0 s em 0 interrupção(ões)
- Lacunas de observação: 0

Calibração prévia: 25 s, 20 s e 40 s, detectadas e medidas. Detalhe em `bloco4/evidencias/rnf004-calibracao-LEIA.md`.

## RNF005 — Backup e recuperação

Medido em 26/10/2026, 13:46:21.

- RTO: **1.7 s** (limite 4 h)
- RPO: 24 h, decorrente da cópia diária agendada
- Etapas: **11 de 11**

- ok — geração da cópia: 3.45 MB em <PASTA-DE-BACKUP>\jabcar-2026-10-26-17-46-19.sql
- ok — restauração: banco jabcar_restauracao_teste reconstruído
- ok — tabela usuarios: 9 antes, 9 depois
- ok — tabela veiculos: 8 antes, 8 depois
- ok — tabela solicitacoes: 8 antes, 8 depois
- ok — tabela viagens: 6 antes, 6 depois
- ok — tabela passageiros: 29 antes, 29 depois
- ok — tabela auditoria: 10243 antes, 10243 depois
- ok — dados cifrados preservados: 3 CNH no formato enc:v1:
- ok — rotina diária agendada: tarefa "JabCar-Backup" ativa, chamando npm run backup
- ok — cópia fora do alcance de uma falha do equipamento: <PASTA-DE-BACKUP> é pasta sincronizada: a cópia existe também fora da máquina. Observação: a sincronização propaga exclusões, portanto protege contra perda do equipamento, não contra apagar por engano

## RNF006 — Segurança

Medido em 26/10/2026, 13:46:18.

- Verificações: **33 de 33**

- dependências: 4 de 4
- cabeçalhos: 5 de 5
- injeção: 4 de 4
- autenticação: 7 de 7
- exposição: 9 de 9
- autorização: 4 de 4

Dependências:

- **raiz** — produção: 0 críticas, 0 altas, 0 moderadas. Apenas em desenvolvimento: critical concurrently, critical shell-quote
- **server** — produção: 0 críticas, 0 altas, 0 moderadas
- **web** — produção: 0 críticas, 0 altas, 0 moderadas

## RNF010 — Acessibilidade

Medido em 26/10/2026, 13:46:01.

- Telas auditadas: **13**
- Violações de nível A: **0** (é o nível exigido)
- Apontamentos de nível AA: 12, somando 128 ocorrências

O nível AA está acima do exigido pelo requisito, que estabelece o nível A. Os apontamentos são de uma única regra, contraste de cor, presente nas telas internas.

| Tela | Nível A | Nível AA |
|---|---|---|
| Login | 0 | 1 |
| Painel | 0 | 1 |
| Solicitações | 0 | 1 |
| Viagens | 0 | 1 |
| Frota | 0 | 1 |
| Manutenção | 0 | 1 |
| Abastecimento | 0 | 1 |
| Licenciamento | 0 | 1 |
| Usuários | 0 | 1 |
| Relatórios | 0 | 1 |
| Administração | 0 | 1 |
| Perfil | 0 | 1 |
| Confirmação de presença | 0 | 0 |

## RNF012 — Escalabilidade

Medido em 27/10/2026, 12:22:29.

- Usuários concorrentes: **500**
- p95 em leitura: **659 ms**; p99: 718 ms
- Requisições: 93162, com taxa de erro de 0.00%
- Solicitações criadas: 1000, com p95 de 104 ms por criação

Série das execuções preservadas:

- `rnf012-2026-10-14-terceira-execucao.json` — p95 de 1160 ms, erro de 0.00%
- `rnf012-2026-10-16-12-27.json` — p95 de 952 ms, erro de 0.00%
- `rnf012-2026-10-16-12-33.json` — p95 de 922 ms, erro de 0.00%
- `rnf012-2026-10-27-16-22.json` — p95 de 659 ms, erro de 0.00%

## RNF007, RNF008, RNF009 e RNF011

Estes quatro imprimem no terminal e não gravam arquivo de evidência próprio. A saída completa da última execução fica em `verificacoes/execucoes/`, na pasta mais recente.

### RNF007 — Autenticação e autorização

- Critério: 100% das rotas sensíveis protegidas; política de senha forte; expiração de sessão
- Como: Matriz exaustiva de rotas sensíveis por perfil, conferindo acessos permitidos e negados, mais sete senhas fracas e uma forte submetidas à rota real de troca de senha.
- Comando: `npm run rnf007`

### RNF008 — Criptografia e armazenamento seguro

- Critério: nenhuma senha em texto claro; nenhum segredo no repositório; HTTPS documentado
- Como: Consulta ao banco identificando algoritmo e fator de custo pelo formato do hash, mais varredura do repositório por atribuição literal de segredo.
- Comando: `npm run rnf008`

### RNF009 — Código limpo e documentado

- Critério: análise estática sem erros; ≥ 80% dos módulos documentados; nenhuma consulta fora da camada de modelo
- Como: ESLint sobre todo o JavaScript, mais verificação própria que procura SQL fora dos models e manipulação de HTTP dentro deles.
- Comando: `npm run lint e npm run rnf009`

### RNF011 — Capacidade de importação

- Critério: até 10 MB ou 10.000 registros, com prévia, validação e relatório de erros
- Como: Geração de CSV e XLSX no limite declarado, submetidos à rota real, com conferência no banco do que entrou e exercício do tratamento de erro.
- Comando: `npm run rnf011`

## Suíte de interface

38 de 38 casos aprovados em 175 s, medido em 26/10/2026, 13:46:02.
