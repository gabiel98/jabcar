# Evidências do bloco 4

Pasta de saída dos testes de carga, segurança e backup. Ela precisa existir
antes da execução: o k6 não cria a pasta de destino do `handleSummary`, e
falha no fim do teste se ela não estiver lá — depois de já ter rodado os
vinte minutos, que é o pior momento possível para descobrir.

Arquivos gerados:

| arquivo | de onde vem |
|---|---|
| `rnf001-resultado.json` | `npm run rnf001` — percentis por rota sob carga nominal |
| `rnf012-resultado.json` | `npm run rnf012` — pico de 500 usuários e vazão de escrita |
| `rnf006-resultado.json` | `npm run rnf006` — varredura de segurança e dependências |
| `rnf005-resultado.json` | `npm run rnf005` — ciclo de backup, com o RTO medido |
