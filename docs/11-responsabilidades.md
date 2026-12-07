# 11 — Responsabilidades

Este documento liga cada integrante a componentes, arquivos e tarefas concretas do repositório. As áreas de cada um foram **declaradas pela equipe**. Os arquivos indicam onde essas funcionalidades estão no código desta versão. A seção 4 mostra o que o histórico do git confirma e o que ainda depende de confirmação.

## 1. Equipe

| Integrante | Matrícula | Áreas principais |
|---|---|---|
| Josué Guedes Ferreira | 20230012313 | Gossip entre servidores, banco de dados, ADRs |
| Luis Gustavo Lacerda Reis | 20230089650 | Watermark forense, integração da simulação, frontend, infraestrutura |
| Lael Gustavo Batista Ribeiro de Lima | 20230021715 | Gamificação (ações de melhoria da CDN), qualidade e testes, diagramas |

A especificação do projeto prevê equipes de 5 pessoas. Esta equipe tem 3 integrantes, como registrado no PDF da Entrega II.

## 2. Mapa componente → responsável

| Componente | Arquivos principais | Responsável | Apoio |
|---|---|---|---|
| Gossip da blacklist e da quarentena entre nós | `node_app.py` (`accept_blacklist`, `propagate`, `_retry_pending`, `/internal/blacklist`, `/internal/quarantine`), `services/blacklist_service.py`, `services/cdn_http_client.py` | Josué | Luis |
| Assinatura dos pares e protocolo interno | `utils/node_identity.py` (Ed25519), `utils/protocol.py` (HMAC, nonce, janela de 30 s), `utils/crypto.py` (envelope AES-GCM) | Josué | Luis |
| Persistência e banco de dados | `services/supabase_store.py`, `services/watermark_registry.py` (ledger e cadeia de eventos), `supabase/migrations/20261114000000_cdn_sentinel.sql`, `repositories/in_memory.py` | Josué | Luis |
| Metadados de vídeo do dataset | Branch `video-database`: `services/huggingface_video.py`, `data/media/video_metadata.json`, `tests/test_huggingface_video.py` (ainda não integrada à `main`) | Josué | — |
| ADRs | [06-decisoes-arquiteturais.md](06-decisoes-arquiteturais.md); versões iniciais em [desatualizado/entrega-2/](desatualizado/entrega-2/) | Josué | Lael |
| Watermark forense (claim, marca, detecção) | `watermark/claims.py` (`CDNWM4`), `watermark/ecc.py`, `watermark/content_match.py`, `utils/qim_watermark.py`, `utils/video_watermark.py`, `services/watermark_service.py`, `services/forensic_investigation_service.py` | Luis | — |
| Entrega, vazamento e monitoramento | `services/stream_service.py`, `services/leak_service.py`, `services/monitor_service.py`, `utils/geo.py` (ranking de nós) | Luis | — |
| Orquestração da simulação | `controllers/simulation_controller.py`, `config.py`, `client_app.py`, `services/topology_service.py`, `services/capacity_service.py` | Luis | Josué |
| Console (frontend) | `frontend/src/` (Dashboard, Laboratório de watermark, Investigação forense, Histórico) | Luis | Lael (página de gestão) |
| Infraestrutura | `Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `.github/workflows/ci.yml`, `Makefile` | Luis | — |
| Autenticação de operadores e sessões | `services/operator_auth_service.py`, `services/viewer_session_service.py`, `app.py` | Luis | — |
| Gamificação | `management/actions.py`, `management/engine.py`, `management/scenarios.py`, `management/domain.py`, `frontend/src/pages/ManagementPage.tsx`, `frontend/src/components/EconomyCharts.tsx` | Lael | Luis (integração com os nós reais) |
| Qualidade e testes | `tests/test_management.py`, `tests/test_report_regressions.py`, relatório de testes da interface ([desatualizado/relatorio-testes-frontend-2026-12-06/](desatualizado/relatorio-testes-frontend-2026-12-06/)) | Lael | Luis (testes de watermark e E2E) |
| Diagramas e documentação | C4 e fluxos em [02-arquitetura.md](02-arquitetura.md) e [04-watermark-forense.md](04-watermark-forense.md) | Lael | Todos |

## 3. Tarefas por integrante

### Josué Guedes Ferreira

- **Gossip:** propagação de `BLACKLIST_ALERT` e `TEMPORARY_BLACKLIST_ALERT` com `message_id`, limite de 8 saltos, repasse paralelo (até 4 threads) e fila de nova tentativa revisitada a cada 1 s. Ver [05 § 3](05-sistemas-distribuidos.md).
- **Identidade dos nós:** assinatura Ed25519 do envelope de gossip e verificação no receptor (`verify_peer_signature`).
- **Banco de dados:** esquema do Supabase com RLS, tabelas `forensic_claims` e `forensic_events`, checkpoints do estado do controller e SQLite como contingência. Ver [07](07-orquestracao-e-operacao.md).
- **Metadados de vídeo:** integração dos metadados do dataset do Hugging Face (commit `cc63b3d`, branch `video-database`).
- **ADRs:** registro das decisões, das alternativas e dos custos.
- **Apresentação:** arquitetura, ferramentas, segurança aplicada, sistemas distribuídos, decisões e orquestração (slides 6 a 11).

### Luis Gustavo Lacerda Reis

- **Watermark:** claim `CDNWM4` cifrado e autenticado, marcador de 48 bits, codificação Hamming SECDED, QIM3 em blocos DCT, detecção cega com decodificação suave e benchmarks de robustez. Ver [04](04-watermark-forense.md).
- **Simulação:** entrega por nó real, captura de vazamentos, monitores forenses por nó, quarentena com lease e investigação de uploads.
- **Orquestração:** ciclo de vida dos processos de nó, distribuição de chaves e pares, reconciliação e injeção de falhas.
- **Frontend:** Central de operações, Laboratório de watermark, Investigação forense e Histórico.
- **Infraestrutura:** Dockerfiles, Compose, Nginx, CI no GitHub Actions e testes no contêiner.
- **Apresentação:** pipelines I e II e demonstração ao vivo (slides 12, 13, 16 e 17).

### Lael Gustavo Batista Ribeiro de Lima

- **Gamificação:** sete ações com investimento, custo recorrente, prazo e cooldown; cinco cenários com metas; métrica de satisfação ponderada; condição de vitória e derrota. Ver [08](08-gamificacao.md).
- **Qualidade:** testes do modo de gestão e testes exploratórios da interface, cujos defeitos viraram testes de regressão.
- **Diagramas:** C4 e fluxos dos pipelines.
- **Decisões de arquitetura:** participação nas decisões registradas nos ADRs.
- **Apresentação:** problema, motivação, solução, gamificação, resultados e conclusão (slides 1 a 5, 14, 15 e 18).

## 4. Evidência no histórico do git

Contagem na branch `main` em 06/12/2026 (entre parênteses, incluindo as outras branches do remoto):

| Autor no git | Commits | O que mostram |
|---|---|---|
| `LuisReis09` / `Luis Reis` | 50 (53) | Watermark, simulação, frontend, infraestrutura, persistência no Supabase (`47ff2be`), quarentena distribuída (`9fc451f`) e o simulador de gestão (`fd857c1`). |
| `Josué Guedes` | 1 (2) | Integração de banco de metadados de vídeo (`cc63b3d`, só na branch `video-database`) e o PDF da Entrega II (`1085ebc`). |
| `sunny-fellow` | 1 | Consolidação da documentação em 06/12/2026 (`0141022`). |

**Pendências de confirmação:**

- O histórico concentra quase todos os commits em uma conta. Parte do trabalho dos outros integrantes (gossip, banco, gamificação, testes) não aparece com autoria própria no git, provavelmente por ter sido integrada a partir da máquina de outro integrante. A especificação avalia cada integrante também pelos commits, então a equipe deve confirmar essa divisão e, se for o caso, explicar a origem de cada parte.
- Confirmar a quem pertence a conta `sunny-fellow`.
- Decidir se a branch `video-database` será integrada à `main` antes da entrega.
