# 02 — Arquitetura

## Visão em uma frase

Um **control plane** central em Flask cria e coordena processos HTTP independentes que fazem o papel de nós da CDN; os nós entregam vídeo marcado e conversam entre si por mensagens assinadas; serviços de segurança no control plane simulam vazamentos, investigam as cópias e propagam bloqueios; um console React observa e comanda tudo.

## C4 — nível 1: contexto

```mermaid
flowchart LR
  operator(["Operador / investigador<br/>(navegador)"])
  viewer(["Espectador<br/>(modo com sessão de visualização)"])
  sentinel["CDN-Sentinel<br/>control plane + nós CDN + console"]
  supabase[("Supabase<br/>PostgreSQL + Data API")]
  tiles["OpenStreetMap / MapTiler<br/>(tiles do mapa)"]
  pirate["Plataforma pirata<br/>(FakeFlix — fictícia)"]
  operator -->|HTTP local| sentinel
  viewer -->|mídia MP4/HLS| sentinel
  sentinel -->|PostgREST, chave de servidor| supabase
  operator -. tiles .-> tiles
  pirate -. cópia vazada enviada para análise .-> sentinel
```

## C4 — nível 2: contêineres

```mermaid
flowchart TB
  subgraph browser["Navegador"]
    spa["Console React + TypeScript<br/>Vite, Leaflet, Recharts"]
  end
  subgraph compose["Docker Compose (ou execução local)"]
    nginx["frontend<br/>Nginx: arquivos estáticos<br/>proxy /api e SSE"]
    subgraph backend["backend (python:3.12-slim + FFmpeg)"]
      api["Control plane Flask/RESTX<br/>app.py, routes/, controllers/"]
      workers["Workers em threads<br/>atividade de clientes, vazamentos, monitores"]
      nodes["Processos node_app.py<br/>1 processo HTTP por nó (até 64)"]
      clients["Processos client_app.py<br/>(marcadores de processo, até 32)"]
      sqlite[("SQLite<br/>ledger de contingência")]
      disk[("data/runtime<br/>cache de mídia marcada e vazamentos")]
    end
  end
  supabase[("Supabase")]
  spa --> nginx
  nginx -->|/api, /api/observability/realtime/stream| api
  api --- workers
  api -->|HTTP assinado HMAC + AES-GCM| nodes
  nodes <-->|gossip assinado Ed25519 + HMAC| nodes
  api --> clients
  api -->|checkpoints, histórico, ledger| supabase
  nodes -->|claims| supabase
  api -. sem Supabase .-> sqlite
  nodes --> disk
  workers --> disk
```

Observações:

- Em desenvolvimento, o Vite (`npm run dev`) substitui o Nginx e faz o mesmo proxy de `/api`.
- Os nós gravam claims diretamente no ledger compartilhado (Supabase ou o mesmo arquivo SQLite); somente o processo do control plane anexa eventos à cadeia forense.
- `client_app.py` não gera tráfego: é um processo-marcador que mantém um PID por cliente real para a visualização. As requisições de clientes são emitidas pelo `ClientActivityService` e pela API.

## C4 — nível 3: componentes do control plane

```mermaid
flowchart LR
  routes["routes/api.py<br/>contratos REST (Flask-RESTX)"] --> apic["ApiController"]
  apic --> simc["SimulationController<br/>ciclo de vida, processos, topologia, falhas"]
  apic --> stream["StreamService<br/>roteamento, failover, captura forense"]
  apic --> monitor["MonitorService<br/>1 monitor por nó, investigação"]
  apic --> mgmt["ManagementEngine<br/>gamificação"]
  simc --> topo["TopologyService"]
  simc --> http["CdnHttpClient<br/>protocolo interno assinado"]
  stream --> http
  activity["ClientActivityService<br/>ticks de demanda"] --> stream
  leak["LeakService<br/>sorteio e captura de vazamentos"] --> stream
  leak --> bl["BlacklistService<br/>quarentena, blacklist, gossip"]
  monitor --> wm["WatermarkService<br/>claims CDNWM4"]
  monitor --> inv["ForensicInvestigationService<br/>detecção QIM3, vínculos, revisão"]
  monitor --> bl
  inv --> reg["WatermarkRegistry<br/>ledger SQLite/Supabase"]
  bl --> http
  repo["SimulationRepository<br/>estado em memória + checkpoint"]
  simc --> repo
  stream --> repo
  monitor --> repo
  bl --> repo
  repo --> store["SupabaseStore"]
```

## Componentes e responsabilidades

| Camada | Arquivos | Responsabilidade |
|---|---|---|
| Composição | `app.py` | Cria o app Flask, aplica o modo de autenticação, instancia serviços e controladores, registra rotas e encerra processos na saída. |
| API | `routes/api.py` | Contratos REST em sete namespaces: `control`, `topology`, `clients`, `security`, `monitor`, `observability`, `management`. Swagger em `/docs`. |
| Controle | `controllers/simulation_controller.py`, `controllers/api_controller.py` | Ciclo de vida da simulação, criação de processos, grafo de pares, injeção de falhas, métricas agregadas, arquivamento. |
| Nó CDN | `node_app.py` | Processo HTTP independente: entrega de mídia marcada, blacklist local, quarentena local, gossip, telemetria, reconciliação. |
| Roteamento | `services/stream_service.py`, `utils/geo.py`, `services/capacity_service.py` | Ranking de nós por distância (Haversine), saúde e pressão; failover; separação de tráfego forense. |
| Protocolo interno | `services/cdn_http_client.py`, `utils/protocol.py`, `utils/crypto.py`, `utils/node_identity.py` | Assinatura HMAC, envelope AES-GCM, assinatura Ed25519 entre pares, anti-replay. |
| Segurança forense | `services/leak_service.py`, `services/monitor_service.py`, `services/forensic_investigation_service.py`, `services/blacklist_service.py` | Vazamentos simulados, quarentena, investigação, vínculos, blacklist e propagação. |
| Watermark | `services/watermark_service.py`, `watermark/claims.py`, `utils/qim_watermark.py`, `watermark/ecc.py`, `watermark/content_match.py`, `utils/video.py` | Claims CDNWM4, marcador visual QIM3, ECC, correspondência de conteúdo, codificação de vídeo. |
| Ledger | `services/watermark_registry.py` | Marcadores, claims, cadeia de eventos HMAC e sessões A/B, em SQLite ou Supabase. |
| Persistência | `repositories/in_memory.py`, `services/supabase_store.py` | Estado vivo com cópia defensiva, checkpoints periódicos e histórico. |
| Autenticação | `services/operator_auth_service.py`, `services/viewer_session_service.py` | Contas de operador (modo seguro) e sessões de espectador. |
| Gestão | `management/` | Ações, cenários e motor econômico da gamificação. |
| Console | `frontend/src` | Páginas: Central de operações (orquestração ou gestão), Histórico e Laboratório de watermark. A investigação de cópias externas é feita pela API (`POST /api/monitor/investigations`). |

## Topologia simulada

`TopologyService.build()` sorteia cidades reais (com semente) e atribui papéis:

- `cdn-01` é a **origem**;
- os próximos `min(8, max(1, N // 12))` nós são **regionais**;
- os demais são **edge**.

`SimulationController._build_peer_graph()` cria um grafo hierárquico limitado, e não uma malha completa: a origem conecta-se a cada regional, e cada edge conecta-se às duas regionais mais próximas (ou à origem, se não houver regional). Exemplo observado com 4 nós: `cdn-01 ↔ cdn-02` e `cdn-02 ↔ cdn-03, cdn-04`.

```mermaid
flowchart TB
  o((cdn-01<br/>origem)) --- r1((regional A))
  o --- r2((regional B))
  r1 --- e1((edge))
  r2 --- e1
  r1 --- e2((edge))
  r2 --- e2
  r2 --- e3((edge))
  r1 --- e3
```

O rótulo "origem" descreve a posição na topologia; a entrega usa o mesmo mecanismo em todos os nós.

## Comunicação

| Origem → destino | Transporte | Proteção | Exemplos |
|---|---|---|---|
| Navegador → control plane | HTTP/JSON, SSE | Modo local: bind em 127.0.0.1 e token opcional. Modo seguro: cookie de sessão, CSRF, papéis. | `/api/control/*`, `/api/observability/realtime/stream` |
| Control plane → nó | HTTP/JSON | Cabeçalhos HMAC-SHA256 + nonce + timestamp; corpo POST em envelope AES-256-GCM. | `/internal/configure`, `/internal/blacklist`, `/internal/stream` |
| Nó → nó (gossip) | HTTP/JSON | Mesmo envelope + assinatura Ed25519 do remetente. | `TEMPORARY_BLACKLIST_ALERT`, `BLACKLIST_ALERT`, `CONTENT_PLAYBACK_TELEMETRY` |
| Nó → ledger | PostgREST ou SQLite | Chave de servidor; RLS restrita a `service_role`. | Registro de claims |
| Control plane → Supabase | PostgREST | Chave de servidor; RLS. | Checkpoints, histórico, eventos forenses |

Os detalhes criptográficos estão em [03-seguranca.md](03-seguranca.md).

## API pública (resumo)

A especificação completa e interativa fica em `http://127.0.0.1:5000/docs` (Swagger).

| Namespace | Endpoints principais | Uso |
|---|---|---|
| `/api/control` | `POST /simulation/init`, `PATCH /simulation/config`, `POST /simulation/pause`, `/resume`, `/end`, `GET /simulation/status`, `POST /fault/{server_id}`, `POST /metrics/reset` | Ciclo de vida e injeção de falhas. |
| `/api/topology` | `GET /servers` | Nós, papéis, pares, saúde e tamanho/digest da blacklist local. |
| `/api/clients` | `GET ""`, `GET /{id}`, `GET /{id}/stream`, `GET /{id}/media`, `POST /{id}/viewer-sessions`, `POST /{id}/feedback`, HLS A/B | Plano de dados do cliente. `/media` devolve o MP4 marcado. |
| `/api/security` | `GET /blacklist`, `POST /watermark/verify`, `POST /watermark/detect`, `/watermark/demo*`, `GET /watermark/catalog` | Governança e laboratório de watermark. |
| `/api/monitor` | `POST /scan`, `POST /investigations`, `POST /investigations/{id}/review`, `GET /status`, `GET /leaks` | Investigação forense e revisão. |
| `/api/observability` | `GET /events`, `/traffic`, `/overview`, `/history`, `GET /realtime/stream` (SSE) | Telemetria e histórico. |
| `/api/management` | `GET /state`, `POST /actions`, `POST /actions/preview`, `GET /scenarios`, `POST /scenarios/start`, `GET /history`, `POST /reset` | Gamificação. |
| `/api/auth` | `POST /login`, `GET /session`, `POST /logout` | Somente no modo `secure`. |
| `/health` | `GET` | Verificação de saúde (usada pelo Compose). |

## Modelo de dados

```mermaid
classDiagram
  class SimulationState {
    simulation_id
    config
    servers: CDNServer*
    clients: Client*
    blacklist: BlacklistEntry*
    leaks
    events (buffer de 500)
  }
  class CDNServer {
    server_id, role, region
    latitude, longitude
    process_mode: http | virtual
    port, pid, status
    peer_ids, public_key
    capacity, pressão, cache
  }
  class Client {
    client_id, latitude, longitude
    malicious, active
    paying, histórico
  }
  class BlacklistEntry {
    client_id, server_id
    watermark_server_id
    token de prova, reason
    propagated_to
  }
  class WatermarkClaim_CDNWM4 {
    watermark_id, session_id
    client_id, server_id, content_id
    issued_at, valid_from, valid_until
    algorithm_id, key_id
    fingerprint_scheme, segment_range
  }
  class LedgerRow {
    marker (48 bits)
    token, claim, claim_hash
    forensic_events: payload_hash, previous_hash
  }
  SimulationState "1" o-- "*" CDNServer
  SimulationState "1" o-- "*" Client
  SimulationState "1" o-- "*" BlacklistEntry
  Client "1" ..> "*" WatermarkClaim_CDNWM4 : cada entrega
  WatermarkClaim_CDNWM4 "1" --> "1" LedgerRow : registrado por marcador
```

No Supabase, a migração `supabase/migrations/20261114000000_cdn_sentinel.sql` cria seis tabelas: `cdn_simulation_state`, `cdn_simulation_history`, `cdn_watermark_registry`, `cdn_forensic_claims`, `cdn_forensic_events` e `cdn_ab_sessions`.

## Tecnologias e justificativas

| Tecnologia | Uso | Por que foi escolhida | Alternativa considerada |
|---|---|---|---|
| Python 3.12 | Backend, nós, algoritmos | Ecossistema científico (NumPy, SciPy) e de criptografia no mesmo processo; produtividade da equipe. | Go/Node: melhor concorrência, porém sem o mesmo suporte numérico para DCT/QIM. |
| Flask + Flask-RESTX | API e nós | Leve, fácil de rodar como vários processos; RESTX gera Swagger. | FastAPI: assíncrono e tipado, mas a base já usava Flask e não havia necessidade de async. |
| `subprocess` (um processo por nó) | Nós CDN | Processos com memória e porta próprias tornam falhas e mensagens reais, sem infraestrutura externa. | Kubernetes/contêiner por nó: mais realista, mas pesado demais para rodar dezenas de nós em um notebook. |
| `cryptography` | AES-GCM, HKDF, Ed25519 | Biblioteca mantida, com primitivas AEAD e de curva elíptica auditadas. | Implementação própria: descartada por risco. |
| NumPy, SciPy, Pillow | DCT 8×8, QIM, máscara perceptual | Operações vetorizadas sobre blocos de imagem. | OpenCV: mais rápido, porém dependência binária maior. |
| FFmpeg / FFprobe | Decodificação, codificação H.264, ataques de teste | Padrão de fato para manipulação de vídeo; usado também para simular reencodificação pirata. | — |
| SQLite | Ledger local | Sem servidor; arquivo único compartilhado entre processos locais. | — |
| Supabase (PostgreSQL + PostgREST) | Persistência durável | Banco gerenciado com RLS e API HTTP, sem driver de banco nos nós. | PostgreSQL próprio: exigiria operar o banco. |
| React 18 + TypeScript + Vite | Console | Componentes tipados; build rápido. | — |
| Leaflet, Recharts, Lucide | Mapa, gráficos, ícones | Bibliotecas leves e sem chave obrigatória (tiles OSM). | — |
| Docker Compose + Nginx | Empacotamento e execução | Sobe backend e frontend com um comando; Nginx faz proxy de API e SSE. | — |
| GitHub Actions | CI | Testes backend, build frontend e validação Docker a cada push. | — |
