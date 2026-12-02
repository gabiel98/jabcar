# Verificação dos requisitos não funcionais — 26/10/2026, 13:38:02

Modo: completo (sem RNF004). Duração total: 0 min.

## Blocos executados

- **OK** — Análise estática (RNF009) (16s)
  - mede: erros e avisos em todo o JavaScript do servidor e da interface
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\lint.txt`
- **FALHOU** — Bloco 1 — autorização, criptografia, camadas e importação (0s)
  - mede: matriz de 195 combinações, política de senha, hash das senhas, separação em camadas e importação de 10.000 registros
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf.txt`
- **FALHOU** — Bloco 3 — responsividade, fluxos e acessibilidade (2s)
  - mede: 52 medições de transbordo, seis fluxos, 13 telas auditadas e quatro percursos de teclado
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\bloco3.txt`
- **FALHOU** — RNF001 — tempo de resposta sob carga (0s)
  - mede: p95 das rotas críticas e gerais, com 40 usuários virtuais
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf001.txt`
- **FALHOU** — RNF001 — efeito do cache (0s)
  - mede: origem da resposta, redução do tempo e invalidação após escrita
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf001-cache.txt`
- **FALHOU** — RNF012 — escalabilidade (0s)
  - mede: 500 usuários concorrentes e 1.000 criações de solicitação
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf012.txt`
- **FALHOU** — Limpeza dos registros criados pela carga (1s)
  - mede: nada — devolve a base ao estado da carga de demonstração
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\limpar.txt`
- **FALHOU** — RNF006 — segurança (0s)
  - mede: vulnerabilidades nas três pastas e 33 verificações contra a aplicação no ar
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf006.txt`
- **FALHOU** — RNF005 — backup e recuperação (0s)
  - mede: ciclo completo de cópia e restauração, com RTO
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf005.txt`
- **FALHOU** — RNF004 — disponibilidade, janela de 24 h (0s)
  - mede: percentual de tempo em que a aplicação respondeu, com sondagem a cada 5 segundos
  - saída: `verificacoes\execucoes\2026-10-26-17-38-02\rnf004.txt`

## RNF004 — disponibilidade

Executado nesta passada, como último bloco, com janela declarada de 24 h.

- Disponibilidade: **99.9434%** (alvo 99.9%)
- Tempo efetivamente observado: 15.18 h
- Interrupções: 4, somando 31 s
- Cobertura da janela: 63%

> A cobertura ficou abaixo de 95%: houve 8.82 h em que o monitor não estava sondando. Esse tempo fica fora do denominador e precisa ser declarado junto do percentual — o resultado vale para o tempo efetivamente observado, e não para a janela inteira.

## Arquivos de evidência atualizados

- `verificacoes\bloco4\evidencias\rnf001-ultimo.json`
- `verificacoes\bloco4\evidencias\rnf001-cache.json`
- `verificacoes\bloco4\evidencias\rnf012-ultimo.json`
- `verificacoes\bloco4\evidencias\rnf005-resultado.json`
- `verificacoes\bloco4\evidencias\rnf006-resultado.json`
- `verificacoes\bloco3\evidencias\rnf002-medicoes.csv`
- `verificacoes\bloco3\evidencias\rnf003-fluxos.csv`
- `verificacoes\bloco3\evidencias\rnf010-acessibilidade.json`
- `verificacoes\bloco3\evidencias\resultado.json`

## Blocos que falharam

- Bloco 1 — autorização, criptografia, camadas e importação — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf.txt`
- Bloco 3 — responsividade, fluxos e acessibilidade — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\bloco3.txt`
- RNF001 — tempo de resposta sob carga — código 4294967295, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf001.txt`
- RNF001 — efeito do cache — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf001-cache.txt`
- RNF012 — escalabilidade — código 4294967295, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf012.txt`
- Limpeza dos registros criados pela carga — código 4294963238, saída em `verificacoes\execucoes\2026-10-26-17-38-02\limpar.txt`
- RNF006 — segurança — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf006.txt`
- RNF005 — backup e recuperação — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf005.txt`
- RNF004 — disponibilidade, janela de 24 h — código 1, saída em `verificacoes\execucoes\2026-10-26-17-38-02\rnf004.txt`
