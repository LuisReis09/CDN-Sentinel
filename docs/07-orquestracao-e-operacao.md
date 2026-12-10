# 07 — Orquestração e operação

O projeto tem **duas camadas de orquestração** com responsabilidades diferentes:

| Camada | Quem orquestra | O que é orquestrado | Quando acontece |
|---|---|---|---|
| Infraestrutura | Docker Compose (ou o desenvolvedor, fora do Docker) | Serviços `backend` e `frontend`, rede, portas, health check, ordem de inicialização, usuário sem privilégio | Na implantação (`docker compose up`) |
| Aplicação | `SimulationController` dentro do backend | Processos de nó, papéis, grafo de pares, chaves Ed25519, configuração, falhas, workers, reconciliação, arquivamento | A cada simulação (`POST /api/control/simulation/init` até `/end`) |

```mermaid
flowchart TB
  subgraph infra["Orquestração de infraestrutura — docker-compose.yml"]
    fe["frontend (Nginx :80 → 127.0.0.1:8080)"] -->|depends_on: service_healthy| be["backend (Flask :5000 → 127.0.0.1:5000)<br/>init: true · uid 10001 · healthcheck /health"]
  end
  subgraph app["Orquestração de aplicação — SimulationController"]
    init["init: validar config"] --> topo["TopologyService: papéis e cidades"]
    topo --> keys["gerar par Ed25519 por nó"]
    keys --> spawn["Popen node_app.py (até 64)<br/>aguardar /health"]
    spawn --> peers["grafo de pares + /internal/peers"]
    peers --> rec["reconciliar blacklist e quarentenas"]
    rec --> workers["iniciar workers:<br/>atividade, vazamentos, monitores, gestão"]
    workers --> run["tick periódico (1,25 s)"]
    run --> fault["falhas injetadas / ações de gestão"]
    run --> end["end: parar workers e processos,<br/>arquivar histórico"]
  end
  be --> app
```

## Ciclo de vida de uma simulação

1. `POST /api/control/simulation/init` valida `SimulationConfig` (limites: 1–500 servidores, 1–5.000 clientes, probabilidade de malícia entre 0 e 1).
2. `TopologyService` sorteia cidades e papéis com a semente.
3. Para cada nó real, o controller gera um par Ed25519, inicia `node_app.py` com as variáveis do processo (porta, segredo, chave privada, `CDN_SIMULATION_CLIP_SECONDS=2`) e espera o `/health`.
4. Monta o grafo de pares e envia a cada nó seu diretório de pares com as chaves públicas.
5. Reconcilia blacklist e quarentenas (relevante quando há estado anterior).
6. Inicia os workers: `ClientActivityService` (demanda e telemetria), `LeakService` (vazamentos simulados), `MonitorService` (um monitor por nó) e, no modo de gestão, o tick econômico.
7. Durante a execução: `PATCH /simulation/config`, `POST /simulation/pause` e `/resume`, `POST /fault/{server_id}` (offline, latência extra, taxa de perda), ações de gestão.
8. `POST /api/control/simulation/end` para workers e processos e arquiva a execução (topologia, séries temporais, eventos, vazamentos e, na gestão, o resultado econômico), consultável em "Histórico de simulações".

### Parâmetros principais de `init`

| Parâmetro | Padrão | Significado |
|---|---|---|
| `num_servers` / `num_clients` | 3 / 10 | Tamanho da simulação (máx. 500 / 5.000). |
| `malicious_probability` | 0,25 | Sorteio da população inicial na criação; não participa da decisão forense de quarentena ou blacklist. |
| `seed` | 2026 | Semente de topologia, maliciosos e cenários. |
| `tick_interval_seconds` | 1,25 | Intervalo dos workers. |
| `base_node_port` | 5101 | Primeira porta dos nós. |
| `simulation_mode` | `orchestration` | `orchestration` ou `gamification`. |
| `forensic_capture_workers` | 2 | Capturas forenses simultâneas. |
| `forensic_max_attempts` / `forensic_retry_base_seconds` | 4 / 1,5 | Novas tentativas da análise. |
| `slo_p95_ms` / `slo_success_rate_pct` | 250 / 99 | Metas de SLO. |
| `economic_day_seconds` | 2,5 | Duração de um dia simulado na gestão. |

## Execução

### Requisitos

- Python 3.12, Node.js 20, FFmpeg e FFprobe no `PATH`.
- Para Docker: Docker Engine ou Desktop com Compose v2.
- Opcional: projeto Supabase com a migração aplicada.

### Local (sem Docker)

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
cd frontend && npm ci && cd ..
cp .env.example .env               # ajuste se necessário
python app.py                      # API em http://127.0.0.1:5000, Swagger em /docs
```

Em outro terminal:

```bash
cd frontend
npm run dev                        # console em http://127.0.0.1:5173
```

Em WSL/Linux, `make install` e `make dev` fazem o mesmo.

### Docker Compose

```bash
docker compose up --build          # console em http://127.0.0.1:8080, API em http://127.0.0.1:5000
docker compose down
```

As portas podem ser trocadas com `BACKEND_PORT` e `FRONTEND_PORT`. O Compose monta o dataset opcional (`CDN_DATASET_DIR`) somente leitura e repassa as variáveis do Supabase apenas ao backend.

### Dataset de vídeos (opcional)

`tools/download_youtube_clipped_videos.py` baixa o dataset público `kishan51/youtube_clipped_videos` (Hugging Face) para `data/datasets/youtube_clipped_videos` (fora do Git). Sem ele, a aplicação usa `data/media/bigbuckbunny.mp4`.

## Configuração (variáveis de ambiente)

| Variável | Padrão | Uso |
|---|---|---|
| `CDN_AUTH_MODE` | `local` | `local` ou `secure` (ver [03](03-seguranca.md#27-autenticação-e-autorização-do-operador)). |
| `CDN_SECRET_KEY` | `local-development-secret` | Segredo mestre do protocolo interno e do watermark. Obrigatório com ≥ 32 caracteres no modo `secure`. |
| `CDN_CONTROL_TOKEN` | vazio | Modo `local`: se definido, exige `X-CDN-Control-Token` em rotas de controle e mutações. |
| `CDN_OPERATOR_ACCOUNTS` | vazio | Modo `secure`: contas com hash PBKDF2 e papel. |
| `CDN_REQUIRE_VIEWER_AUTH` / `CDN_VIEWER_SESSION_SECRET` | `0` / vazio | Exige sessão de espectador para mídia. |
| `CDN_BIND_HOST` | `127.0.0.1` (local) | Endereço de escuta. No modo `local`, escutar em todas as interfaces (`0.0.0.0`) exige `CDN_LOCAL_BIND_ACK=I_UNDERSTAND_LOCAL_MODE_HAS_NO_AUTH` (o Compose define, pois a porta é publicada só em `127.0.0.1`). |
| `CDN_CORS_ORIGINS` | portas do Vite | Origens permitidas. |
| `CDN_REAL_NODE_LIMIT` / `CDN_REAL_CLIENT_LIMIT` | 64 / 32 | Máximo de processos reais. |
| `CDN_STREAM_TIMEOUT` | 30 | Timeout (s) de uma entrega por nó. |
| `CDN_WATERMARK_REGISTRY_PATH` | — | Força o ledger SQLite neste caminho (usado nos testes). |
| `CDN_WATERMARK_CACHE_ROOT` / `CDN_LEAK_MEDIA_ROOT` | `data/runtime/watermarked` / `data/runtime/leaks` | Cache de mídia marcada e cópias vazadas. |
| `CDN_DATASET_ROOT` | `data/datasets/youtube_clipped_videos` | Pasta do dataset. |
| `SUPABASE_URL` / `SUPABASE_SECRET_KEY` | vazio | Persistência durável. Use a chave de servidor; nunca em variáveis `VITE_*`. |

## Supabase

1. Aplicar a migração:

   ```bash
   supabase link --project-ref <project-ref>
   supabase db push --include-all
   ```

2. Definir `SUPABASE_URL` e `SUPABASE_SECRET_KEY` no `.env` do backend.
3. Conferir em `GET /api/control/simulation/status` → `storage`: `{"backend": "supabase", "durable": true}`. O cabeçalho do console mostra `SUPABASE DURÁVEL` ou `FALLBACK LOCAL`.

A migração cria seis tabelas com RLS e permissões apenas para `service_role`. Se a credencial falhar, a simulação continua com o fallback e informa o motivo em `storage.reason`.

## Console

| Página | Rota | Função |
|---|---|---|
| Central de operações — Orquestração | `/` (modo Orquestração) | Mapa, nós, clientes, injeção de falhas, métricas, custos e eventos. |
| Central de operações — Gamificação | `/` (modo Gamificação) | Cenários, ações, indicadores econômicos e alertas. |
| Histórico de simulações | `/dashboard` | Execuções arquivadas e séries temporais. |
| Laboratório de watermark | `/watermark` | Ensaio passo a passo: claim, envelope, inserção, entrega, ataques, extração e claim recuperado. |

A investigação de cópias externas não tem página no console: o arquivo é enviado a `POST /api/monitor/investigations` e a revisão humana a `POST /api/monitor/investigations/{id}/review`.

Cores do mapa: nós saudáveis em verde; clientes em quarentena em cinza; blacklist permanente em vermelho.

![Central de operações](imagens/orquestracao-mapa.png)
![Processos observados](imagens/orquestracao-processos.png)

## Integração contínua

`.github/workflows/ci.yml` executa, a cada push em `main` e em pull requests:

- **backend:** instala FFmpeg, compila as fontes e roda `python -m unittest discover -s tests -v`;
- **frontend:** `npm ci` e `npm run build`;
- **docker-validation:** `docker compose config`, build das imagens, testes dentro da imagem backend e smoke test do stack (health, API, proxy Nginx).

## Solução de problemas

| Sintoma | Causa provável | Ação |
|---|---|---|
| `FALLBACK LOCAL` no cabeçalho | Supabase não configurado ou credencial rejeitada | Ver `storage.reason` no status. |
| `review` retorna "integridade da trilha forense inválida" | Cadeia de eventos no banco bifurcada por escritas concorrentes antigas | Usar outro `CDN_SECRET_KEY` (nova cadeia) ou limpar `cdn_forensic_events` da chave afetada. |
| Porta em uso ao iniciar a simulação | Outra simulação ou teste usando a mesma faixa | Trocar `base_node_port`. |
| Console mostra comportamento antigo depois de atualizar o código | Um `python app.py` anterior continua aberto; no Windows dois processos podem escutar a porta 5000 e o antigo responde | Encerrar o backend antigo (e seus processos `node_app.py`) antes de iniciar outro; conferir com `netstat -ano \| findstr :5000`. |
| Entregas lentas no Docker Desktop com o dataset montado | Varredura do dataset em bind mount | Corrigido nesta versão (varredura sem `stat` por arquivo); manter o dataset sem arquivos extras. |
