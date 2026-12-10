# 09 — Testes e resultados

Todos os números deste documento vêm de execuções registradas (testes automatizados, execuções locais de 06/12/2026 e 10/12/2026 ou arquivos JSON versionados em [benchmarks/](benchmarks/)). Nenhum valor foi estimado.

## 1. Estratégia de testes

| Nível | O que cobre | Arquivos |
|---|---|---|
| Unidade | Capacidade, roteamento geográfico, criptografia, ECC SECDED, claims, catálogo, gestão, métricas | `test_core.py`, `test_qim3_ecc.py`, `test_forensic_claims.py`, `test_management.py`, `test_content_provider.py`, `test_content_match.py`, `test_anticollusion.py` |
| Segurança | Forjamento, adulteração e replay de mensagens internas; token fora da API pública; papéis, CSRF e sessões | `test_delivery2_security.py`, `test_watermark_security.py`, `test_operator_auth.py`, `test_viewer_sessions.py` |
| Integração | Nós HTTP reais, protocolo interno, blacklist e gossip, quarentena, ledger, HLS A/B, estados forenses | `test_http_node_power.py`, `test_forensic_states.py`, `test_forensic_stream.py`, `test_hls_ab.py`, `test_simulation_realism.py`, `test_video_contract.py` |
| Ponta a ponta | Nó real entrega MP4 marcado → reencodificação → monitor identifica a sessão → blacklist → upload e revisão; vazamento simulado banido em menos de 20 s; laboratório de watermark | `test_watermark_e2e_forensics.py`, `test_http_simulation_forensics.py`, `test_forensic_studio_e2e.py` |
| Regressão | Defeitos do relatório de testes da interface (reconciliação, retomada, cópias de estado, limite de escala, mensagens de upload, metas da gestão, arquivamento econômico) e concorrência na cadeia forense | `test_report_regressions.py`, `test_core.py` |
| Frontend | Verificação de tipos (`tsc -b`) e build de produção (Vite) | `npm run build` |
| Interface (E2E) | Chrome real dirigido por Playwright sobre o console e a API locais: orquestração, histórico, gamificação, vitória e laboratório de watermark (§ 2.1) | roteiro externo ao repositório |
| Contêiner | Suíte Python dentro da imagem backend; stack composto | `docker compose run backend …`, smoke |
| Carga | Vazão e latência da entrega sob concorrência crescente; saturação, `429` dos nós e failover | `tools/load_test.py` (§ 3.7) |

Os testes que tocam o ledger usam caminho SQLite temporário e desativam o Supabase, para não ler nem gravar no projeto de um desenvolvedor.

## 2. Resultados da suíte automatizada

| Execução | Resultado | Tempo |
|---|---|---|
| Host (Windows, Python 3.12) — suíte completa, 10/12/2026 | 127 testes, todos aprovados | 292,5 s |
| Host (Windows, Python 3.12) — suíte completa, 06/12/2026 | 122 testes, todos aprovados | 104,0 s |
| Contêiner backend (`python:3.12-slim`), 06/12/2026 | 122 testes, todos aprovados | 93,9 s |
| Frontend `npm run build`, 10/12/2026 | Aprovado (aviso do Vite: bundle de ~885 kB acima de 500 kB) | — |
| `docker compose config`, 10/12/2026 | Aprovado (o `docker compose build`/`up` desta rodada não foi executado: daemon do Docker parado) | — |

Os tempos variam entre execuções e são dominados pelos testes de vídeo; a rodada de 10/12 dividiu a máquina com outras simulações abertas. No contêiner, antes da correção da varredura do dataset, a suíte levava 385 s e tinha 1 falha.

### 2.1 Testes de interface ponta a ponta (10/12/2026)

Um roteiro Playwright (`playwright-core` com o Chrome instalado) dirigiu o console real (Vite) contra o backend local, com Supabase desativado. Resultado da rodada final: 33/33 verificações aprovadas em uma única execução (cerca de 10 min), mais a verificação do histórico da partida vencida em execução separada (4/4).

| Área | Verificações |
|---|---|
| Orquestração | Página carrega; validação de servidores fora do intervalo; inicialização com 4 nós HTTP reais saudáveis; mapa com marcadores; desligar e religar `cdn-02`; pincel adiciona usuário e servidor; "Aplicar alterações" redimensiona clientes; pausar e retomar; pirata identificado e em blacklist; nenhum honesto bloqueado; mesmo digest da blacklist em todos os nós; painel de eventos; "Encerrar" leva ao histórico |
| Histórico | Seletor com todas as execuções arquivadas; estado final dos processos; partida vencida exibe "Objetivo alcançado" |
| Gamificação | Descrição do pico regional; ≥ 50% dos clientes em São Paulo após iniciar o cenário; ação de cache submetida pelo diálogo e aplicada pelo backend; encerramento manual leva ao histórico |
| Vitória | Partida `node-outage` termina com `won`; aviso "Objetivo alcançado!"; simulação encerrada e arquivada; redirecionamento a `/dashboard?simulation_id=…` |
| Laboratório de watermark | Demonstração completa até o claim recuperado; navegação entre etapas |
| Geral | Nenhum erro de JavaScript no console do navegador |

### Defeitos encontrados e corrigidos durante a validação

| Defeito | Sintoma | Correção | Teste |
|---|---|---|---|
| Bifurcação da cadeia forense remota | Duas investigações simultâneas liam o mesmo "último hash" e inseriam eventos com o mesmo `previous_hash`; a revisão falhava com "integridade da trilha forense inválida". | Escrita de eventos serializada no processo (`_EVENT_APPEND_LOCK`). | `test_concurrent_remote_appends_do_not_fork_the_forensic_chain` (8 threads; sem a trava, reproduz a bifurcação). |
| Teste E2E acessando o Supabase do desenvolvedor | O E2E lia o `.env` e anexava eventos ao banco real. | Supabase desativado e ledger temporário no teste. | `test_watermark_e2e_forensics.py`. |
| Varredura lenta do dataset no Docker Desktop | No contêiner com o dataset montado (8.063 arquivos), cada nó levava ~34 s para entregar (acima do timeout de 30 s); 1 teste falhava só no contêiner. | Varredura com `os.walk` sem `stat` por arquivo e ignorando pastas ocultas; catálogo idêntico (4.027 vídeos). | Suíte no contêiner: de 1 falha em 385 s para 0 falhas em 94 s. |
| Buffer de eventos tomado por varreduras vazias | 407 de 500 eventos eram "monitor encontrou 0 vazamentos", expulsando eventos forenses. | Varreduras automáticas sem candidatos não são publicadas como evento. | Execução observada: eventos forenses retidos. |
| Rejeições cumulativas lidas como diárias na gestão (10/12) | O motor de gestão somava o contador cumulativo `queue_rejected` dos nós a cada dia; uma rejeição isolada derrubava a disponibilidade e o SLA até o fim da partida. | Só o incremento desde o dia anterior conta (`_last_queue_rejected`). | `test_cumulative_node_rejections_count_only_once`. |
| Pico regional sem região (10/12) | O cenário só multiplicava a demanda; os clientes continuavam espalhados pelo mundo. | Hotspot em São Paulo: concentração inicial e chegadas na região. | `test_regional_peak_concentrates_population_at_the_hotspot`, `test_hotspot_clients_are_placed_around_the_scenario_city`; E2E. |
| Explosão de catálogo sem efeito (10/12) | A latência do catálogo (~0,25 ms) não afetava nenhuma métrica do jogo. | Contenção da busca linear soma ao P95 até a camada de metadados ser otimizada. | `test_catalog_spike_adds_p95_latency_until_metadata_is_indexed`. |
| Vitória sem desfecho no console (10/12) | Ao vencer, a página só trocava o título do painel. | Aviso de sucesso, encerramento, arquivamento e ida ao histórico. | `test_match_finishes_with_won_result_when_all_goals_are_met`; E2E. |
| Nó criado pela gestão com cidade "gestão" (10/12) | O nome fixo substituía a busca da cidade real. | A cidade vem da coordenada. | Execução observada. |
| Contexto Docker com caches e dados de execução | Build falhava ao ler `.pytest_cache`; `data/runtime` (~900 MB, inclusive ledgers locais) entraria na imagem. | `.dockerignore` atualizados. | Build aprovado. |

## 3. Execuções observadas

### 3.1 Fluxo principal (local, 4 nós, 24 clientes, semente 2026, malícia 0,25)

| Etapa | Resultado |
|---|---|
| Inicialização | 3,55 s; 6 clientes maliciosos sorteados. Topologia: `cdn-01` origem (Caracas), `cdn-02` regional (Bangkok), `cdn-03` e `cdn-04` edge (Jeddah, Hamburg). Pares: `cdn-01↔cdn-02`, `cdn-02↔cdn-03/cdn-04`. |
| Entrega a cliente honesto | 2,83 s; algoritmo `dct-qim-v3`; política `hybrid-latency-capacity`; `watermark_token` ausente da resposta pública. |
| Mídia | `/media` devolveu MP4 válido (`ftyp`), 45.927 bytes, cabeçalho `X-Watermark-Visual: embedded-in-video-frames`. |
| Failover | Nó escolhido (`cdn-01`) marcado offline → entrega por `cdn-04` em 2,03 s; `cdn-01` excluído como não saudável. |
| Pipeline de pirataria | Os 6 maliciosos passaram por quarentena → captura (1,9–3,0 s) → análise (0,34–0,48 s) → blacklist propagada ~2,2–3,3 s após a quarentena; estado `VALID` na 1ª tentativa. |
| Precisão | Conjunto bloqueado = conjunto malicioso (nenhum honesto bloqueado). |
| Convergência | Os 4 nós com 6 entradas e o mesmo digest (`350f5ec81ec5`). |
| Mensagens | `TEMPORARY_BLACKLIST_ALERT` entregue 28 vezes, `BLACKLIST_ALERT` 18, `CONTENT_PLAYBACK_TELEMETRY` 3, `METADATA_UPDATE` 3, `NEW_CONTENT_DELIVERY` 1. |

### 3.2 Escala maior (local, 12 nós, 80 clientes, malícia 0,2)

- 13 maliciosos sorteados, 13 bloqueados, conjunto idêntico ao malicioso; todos `VALID` na 1ª tentativa.
- Os 12 nós convergiram para 13 entradas com o mesmo digest.
- Um evento `blacklist_propagation_failed` (timeout de leitura de 2 s para `cdn-10`) foi absorvido pela fila de nova tentativa do gossip.

### 3.3 Mesmo fluxo no Docker Compose (via Nginx)

Inicialização em 1,73 s; entrega `dct-qim-v3` em 1,75 s, sem token exposto; MP4 válido; failover em 1,13 s; 6/6 maliciosos bloqueados (`VALID`); os 4 nós com o mesmo digest `350f5ec8`; `storage.durable = false` (Supabase desativado de propósito).

### 3.4 Investigação de upload

Cópia capturada, reencodada (H.264 CRF 24, sem áudio e metadados) e enviada a `POST /api/monitor/investigations`: `PENDING_REVIEW`, `VALID`, `AUTHENTICATED_SESSION`, conteúdo `MATCH`, claim de `client-0027` emitido por `cdn-04`, em ~3,7 s. Revisão `ACCEPT` registrada sem alterar a blacklist.

### 3.5 Laboratório de watermark (vídeo Big Buck Bunny)

Ensaio completo pela interface em ~57 s: verificação visual `VALID`, ledger `VALID`, conteúdo `MATCH`, decisão `PENDING_REVIEW`, 3 quadros analisados, ECC sem correção (`CLEAN`), marcador `2dc36f24ad91`; robustez 5/5 cenários do laboratório recuperados; controle sem marca sem atribuição.

### 3.6 Gamificação

Cenário `node-outage`, semente 2026: "Objetivo alcançado" no dia 15 (detalhes em [08](08-gamificacao.md#exemplo-observado)). Em 10/12/2026 cada cenário foi jogado de ponta a ponta pela API, sem ações e com uma ação adequada; os resultados (por exemplo, pico regional: derrota com SLA 12,5% sem ações e vitória com SLA 100% após reforçar o nó que atende São Paulo) estão em [08](08-gamificacao.md#exemplo-observado).

### 3.7 Teste de carga do caminho de entrega

**Objetivo:** medir vazão e latência da entrega sob requisições concorrentes crescentes e verificar o comportamento na saturação (fila do nó, load shedding com `429` e failover).

**Como reproduzir:** `python tools/load_test.py` (parâmetros com `--help`). O script sobe o control plane em processo próprio, com Supabase desativado e ledger e cache em diretório temporário, inicializa nós HTTP reais sem clientes maliciosos e sem demanda sintética de fundo (`demand_rps_per_client = 0`) e, para cada nível de concorrência, mantém N workers chamando `GET /api/clients/<id>/stream?chunk=0` durante 30 s, com clientes sorteados. Cada requisição percorre o caminho real: roteamento, chamada HTTP autenticada ao nó, claim `CDNWM4`, marca QIM3 no MP4 e registro no ledger. Latências contam só respostas `200`.

**Ambiente:** 06/12/2026, Windows 11, 12 CPUs lógicas, control plane, nós e gerador de carga **na mesma máquina**; nós no perfil `basic` (16 requisições simultâneas e fila de 32 por nó).

**Execução A — 4 nós, 40 clientes** ([benchmarks/load_test_20261206.json](benchmarks/load_test_20261206.json)):

| Concorrência | Requisições | Sucesso | Vazão (req/s) | p50 (ms) | p95 (ms) | p99 (ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 23 | 100% | 0,74 | 1.281 | 1.875 | 1.891 |
| 2 | 42 | 100% | 1,38 | 1.390 | 1.937 | 2.015 |
| 4 | 76 | 100% | 2,45 | 1.593 | 1.875 | 1.907 |
| 8 | 116 | 100% | 3,65 | 2.125 | 2.609 | 3.000 |
| 16 | 122 | 100% | 3,78 | 3.922 | 5.563 | 5.875 |
| 32 | 130 | 100% | 3,76 | 7.594 | 13.579 | 16.578 |
| 64 | 151 | 100% | 3,64 | 15.906 | 23.250 | 27.671 |

As entregas se distribuíram entre os 4 nós em todos os níveis (em 64: 39, 43, 28 e 41). Nenhum nó recusou requisição: a capacidade de fila somada (4 × 48) não foi atingida.

**Execução B — 2 nós, 40 clientes, saturação** ([benchmarks/load_test_20261206_saturacao.json](benchmarks/load_test_20261206_saturacao.json)):

| Concorrência | Requisições | Respostas | Vazão (req/s) | p50 (ms) | p95 (ms) | Entregas após recusa `429` de um nó |
|---:|---:|---|---:|---:|---:|---:|
| 64 | 139 | 139 × `200` | 3,52 | 16.203 | 26.437 | 16 |
| 128 | 983 | 167 × `200`, 816 × `503` | 3,48 | 22.578 | 28.422 | 34 |

**Interpretação:**

- **Gargalo:** a vazão sobe até cerca de 8 requisições simultâneas e estabiliza em ~3,5–3,8 req/s. A partir daí, mais concorrência só aumenta a latência (fila). O custo dominante é marcar o vídeo para cada sessão (claim novo, QIM3 e codificação FFmpeg, ~1,3 s por entrega com carga baixa), e todos os nós disputam as mesmas CPUs da máquina. Por isso, adicionar nós na mesma máquina não aumentou a vazão (A e B saturam no mesmo patamar).
- **Load shedding e failover:** com 2 nós e 64 workers, 16 entregas só foram concluídas porque o primeiro nó escolhido recusou com `429` (fila cheia) e o `StreamService` passou ao próximo candidato. Com 128 workers, as duas filas lotaram: 816 requisições foram recusadas rapidamente com `503` ("todos os nós candidatos falharam") em vez de esperar indefinidamente, e a vazão útil se manteve (3,48 req/s), sem queda do sistema.
- **SLO:** com o p95 didático padrão de 250 ms, o sistema não atende o SLO em nenhum nível, porque cada entrega gera uma mídia marcada nova. Uma CDN real faria a marcação fora do caminho síncrono (variantes A/B pré-marcadas, como no HLS do projeto) ou em hardware dedicado.
- **Limites da medição:** gerador de carga na mesma máquina (compete por CPU), um único conteúdo e chunk, rede em loopback, 30 s por nível. Os números valem como comparação entre níveis, não como capacidade de produção.

## 4. Watermark: robustez, qualidade e falsos positivos

Fonte: [benchmarks/refinement-2s-4clips.json](benchmarks/refinement-2s-4clips.json). Conjunto de desenvolvimento: 4 clipes de 2 s, 9 ataques por clipe.

| Algoritmo | Clipes limpos recuperados | Ataques recuperados | PSNR médio | SSIM (janelas) |
|---|---|---|---|---|
| **QIM3 (adotado)** | **4/4** | **21/36** | 38,29 dB | 0,9825 |
| QIM2 | 3/4 | 12/36 | 38,35 dB | 0,9769 |
| Espalhamento adaptativo | 2/4 | 13/36 | 30,52 dB | 0,9365 |

QIM3 por ataque (clipes recuperados de 4):

| Ataque | Recuperados |
|---|---|
| H.264 CRF 23 | 4 |
| Ruído leve | 4 |
| Tons de cinza | 4 |
| Redução para 75% | 3 |
| H.264 CRF 28 | 3 |
| Desfoque leve | 1 |
| Redução para 50% | 1 |
| Redimensionar + desfocar + reencodar | 1 |
| Recorte moderado | 0 (também 0 nos outros dois algoritmos) |

Falsos positivos (QIM3, vídeos sem a marca):

| Conjunto | Candidatos | Maior pontuação |
|---|---|---|
| [qim3-calibration-128.json](benchmarks/qim3-calibration-128.json) | 0/128 | 0,1683 |
| [qim3-independent-negatives-128.json](benchmarks/qim3-independent-negatives-128.json) | 0/128 | 0,171 |

Com 0 ocorrências em 128 amostras, o limite superior aproximado de 95% para a taxa de falso positivo por análise é de cerca de 2,3% (regra dos três: 3/128). Uma taxa menor exigiria conjuntos maiores.

**Interpretação:** o conjunto de robustez é pequeno (4 clipes) e de desenvolvimento; os números indicam tendência, não desempenho geral.

## 5. Validações não realizadas

| Validação | Motivo |
|---|---|
| Execução da CI no GitHub para esta versão | Nenhum push foi feito; as mesmas etapas (testes no host, testes no contêiner, build, stack composto) foram executadas localmente. |
| Smoke test com as portas padrão (5000/8080) | Porta 5000 ocupada por outro processo; o stack foi validado nas portas 5055/8085 (06/12). |
| Docker Compose em 10/12/2026 | Daemon do Docker parado na máquina de validação; só `docker compose config` foi executado. A suíte no contêiner é a de 06/12 (122 testes). |
| Persistência no Supabase nesta rodada | Desativada de propósito nas validações para não alterar o projeto real; a cadeia de eventos remota existente para a chave padrão está bifurcada (ver [10](10-limitacoes-e-trabalhos-futuros.md)). |
| Modo `secure` pela interface completa | Coberto por testes de API (`test_operator_auth.py`); a tela de login (`AuthGate`) não foi exercitada manualmente nesta rodada. |
| Robustez em conjunto grande e cego | Fora do escopo desta entrega. |
| Desempenho com 500 nós / 5.000 clientes | Não medido; acima de 64 nós e 32 clientes o comportamento é modelado. |
| Carga distribuída em várias máquinas | Não realizada; o teste de carga (§ 3.7) roda com tudo no mesmo host. |
