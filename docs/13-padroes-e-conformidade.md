# 13 — Padrões arquiteturais e conformidade com a especificação

Este documento mostra quais padrões da especificação do projeto final (Seção 5) foram aplicados e onde estão no código. Também confere, item a item, as entregas obrigatórias do Projeto 03.

## 1. Padrões aplicados

A especificação pede pelo menos 3 padrões. Situação de cada um: **aplicado** = implementado e exercitado por teste ou execução; **parcial** = presente com escopo reduzido.

| Área | Padrão | Onde | Situação |
|---|---|---|---|
| Escalabilidade | Load Balancing | `utils/geo.rank_delivery_servers` com as políticas `hybrid-latency-capacity` (padrão), `nearest-healthy` e `least-utilized` | Aplicado |
| Escalabilidade | Arquitetura com containers | `Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml` | Aplicado |
| Escalabilidade | Stateful | Cada nó (`node_app.py`) mantém blacklist, quarentena e cache próprios | Aplicado |
| Escalabilidade | Messaging fan-out | Gossip: cada nó repassa alertas aos vizinhos, até 4 em paralelo | Aplicado |
| Desempenho | Caching | Cache por nó com hits e misses (`node_app.py`); a ação "Cache e prefetch" da gamificação altera a política | Aplicado |
| Desempenho | Rate Limit / Throttling | Limite de taxa em operações caras de processamento (`app.py`, resposta `429`) | Aplicado |
| Desempenho | Load Shedding | Nó saturado recusa com `429`, e o `StreamService` tenta o próximo candidato | Aplicado (observado no teste de carga, [09 § 3.7](09-testes-e-resultados.md#37-teste-de-carga-do-caminho-de-entrega)) |
| Desempenho | SYNC vs ASYNC / eventos | Entrega síncrona por HTTP; investigação forense e gossip assíncronos; eventos ao console por SSE | Aplicado |
| Confiabilidade | Retry Pattern | Fila de nova tentativa do gossip (a cada 1 s); análise forense com até 4 tentativas e espera exponencial | Aplicado (sem DLQ: depois de 4 tentativas a quarentena é liberada) |
| Confiabilidade | Orchestration Pattern | `SimulationController` coordena o ciclo de vida dos nós, pares, chaves e workers | Aplicado |
| Confiabilidade | Choreography Pattern | Propagação da blacklist entre nós sem coordenação central | Aplicado |
| Confiabilidade | Strong vs Eventual Consistency | Blacklist eventualmente consistente, com digest por nó | Aplicado |
| Confiabilidade | Bulkhead / Isolation | Pools de threads separados para captura de vazamentos, workers forenses, gossip e inicialização de nós | Parcial (isola filas de trabalho, não recursos de processo) |
| Segurança | API Gateway | Nginx como proxy reverso único para `/api`; autenticação, autorização e limite de taxa no backend | Parcial (não é um gateway dedicado) |
| Segurança | Criptografia em trânsito | HMAC + envelope AES-256-GCM no protocolo interno e Ed25519 no gossip | Parcial (sem TLS/mTLS; tráfego em loopback) |
| Segurança | Observabilidade de segurança / audit logging | Cadeia `forensic_events` encadeada por HMAC; eventos de quarentena e blacklist | Aplicado (detectável, não imutável) |
| Deployment | Esteira de pipeline e build | `.github/workflows/ci.yml`: testes com FFmpeg, build do frontend, validação do Compose | Aplicado (não executado no GitHub para esta versão) |

Áreas técnicas cobertas (a especificação pede ao menos 2): **segurança, escalabilidade, desempenho, confiabilidade e deployment**. Os conceitos estão explicados em [03](03-seguranca.md) e [05](05-sistemas-distribuidos.md), e as decisões em [06](06-decisoes-arquiteturais.md).

## 2. Requisitos do tema

| Requisito | Situação |
|---|---|
| Sistema distribuído ou microsserviços | Atendido: nós CDN como processos HTTP independentes, comunicando por mensagens autenticadas, mais control plane e console ([02](02-arquitetura.md), [05](05-sistemas-distribuidos.md)). |
| Pelo menos 3 padrões da Seção 5 | Atendido (tabela acima). |
| Pelo menos 2 áreas técnicas | Atendido (5 áreas). |
| Plano de testes que valide as decisões | Atendido ([09](09-testes-e-resultados.md)). |

## 3. Checklist de entrega final (Projeto 03)

| Item da especificação | Situação | Onde |
|---|---|---|
| Repositório Git acessível | A confirmar pela equipe (visibilidade ou acesso do professor) | — |
| README com descrição e instruções de execução | Atendido | [README](../README.md#7-como-executar) |
| Diagrama de arquitetura no README | Atendido | [README § 3](../README.md#3-arquitetura) |
| C4 níveis 1 e 2 (no mínimo) | Atendido (níveis 1, 2 e 3) | [02](02-arquitetura.md) |
| ADRs completos | Atendido (12 ADRs com alternativas e consequências) | [06](06-decisoes-arquiteturais.md) |
| Trade-offs documentados com justificativas | Atendido | [06](06-decisoes-arquiteturais.md), [10](10-limitacoes-e-trabalhos-futuros.md) |
| Código funcional com testes | Atendido (127 testes aprovados no host em 10/12/2026; 122 no host e no contêiner em 06/12/2026; E2E da interface no navegador) | [09](09-testes-e-resultados.md) |
| Docker Compose para execução local | Atendido | `docker-compose.yml`, [07](07-orquestracao-e-operacao.md) |
| CI básico | Atendido no repositório; não executado no GitHub para esta versão | `.github/workflows/ci.yml` |
| Plano e resultados de testes: integração | Atendido | [09 § 1–3](09-testes-e-resultados.md) |
| Plano e resultados de testes: resiliência | Atendido: failover com nó desligado, cenário de queda de nó, retry do gossip absorvendo timeout | [09 § 3](09-testes-e-resultados.md) |
| Plano e resultados de testes: carga | Atendido: `tools/load_test.py`, concorrência de 1 a 128 sobre nós reais; vazão satura em ~3,7 req/s (marcação por sessão), load shedding com `429` e failover observados; tudo no mesmo host | [09 § 3.7](09-testes-e-resultados.md#37-teste-de-carga-do-caminho-de-entrega) |
| Divisão de responsabilidades | Atendido | [11](11-responsabilidades.md) |
| Seção "Ferramentas de IA utilizadas" no README | Atendido (resumo), com detalhe em [12](12-uso-de-ia.md) | [README § 12](../README.md#12-ferramentas-de-ia-utilizadas) |
| Apresentação de 12 a 15 min | Atendido: roteiro de 13:30, com demonstração ao vivo | [../apresentacao/](../apresentacao/) |
| Participação de todos na apresentação | Atendido para os 3 integrantes | [roteiro](../apresentacao/roteiro_apresentacao.md) |
| Lições aprendidas | Atendido | [10 § Lições aprendidas](10-limitacoes-e-trabalhos-futuros.md#lições-aprendidas) |
| Histórico de commits com contribuição de todos | **Pendente**: os commits estão concentrados em uma conta | [11 § 4](11-responsabilidades.md#4-evidência-no-histórico-do-git) |

## 4. Desvios em relação à especificação

- **Tamanho da equipe:** a especificação prevê 5 integrantes; a equipe tem 3.
- **Teste de carga:** realizado em uma única máquina; não há teste com carga distribuída em vários hosts.
- **Commits por integrante:** o histórico não reflete a divisão declarada de trabalho ([11](11-responsabilidades.md)).
- **Diferenciais não adotados:** ferramentas externas de observabilidade (Prometheus, Grafana, Jaeger); deployment Blue-Green ou Canary; temas expandidos de segurança como Zero Trust completo, SBOM ou assinatura de imagens. A observabilidade usa métricas e eventos próprios (SSE, digest por nó, cadeia forense).
