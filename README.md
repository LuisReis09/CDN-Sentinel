# CDN-Sentinel

**Rastreamento forense de vazamentos de vídeo em uma CDN distribuída simulada.**

Universidade Federal da Paraíba · Projeto final das disciplinas de Segurança Computacional e Engenharia de Sistemas Distribuídos · Período 2026.2

> Controles de acesso decidem quem pode assistir. Quando um assinante grava o vídeo e o publica em um site pirata (no exemplo do projeto, o fictício FakeFlix.com), a pergunta passa a ser outra: **de qual entrega essa cópia saiu?** O CDN-Sentinel responde a essa pergunta. Ele não impede a cópia; ele rastreia a origem.

O sistema sobe uma CDN simulada com nós HTTP reais, entrega a cada sessão um vídeo com uma marca invisível vinculada a uma prova criptográfica, recupera essa marca de cópias vazadas e reencodadas, identifica a sessão de origem e bloqueia o cliente em todos os nós.

![Central de operações](docs/imagens/orquestracao-mapa.png)

## Sumário

1. [Integrantes](#1-integrantes)
2. [Problema e solução](#2-problema-e-solução)
3. [Arquitetura](#3-arquitetura)
4. [Como o rastreamento funciona](#4-como-o-rastreamento-funciona)
5. [Conceitos aplicados](#5-conceitos-aplicados)
6. [Tecnologias](#6-tecnologias)
7. [Como executar](#7-como-executar)
8. [Testes e resultados](#8-testes-e-resultados)
9. [Limitações e lições aprendidas](#9-limitações-e-lições-aprendidas)
10. [Estrutura do repositório](#10-estrutura-do-repositório)
11. [Documentação](#11-documentação)
12. [Ferramentas de IA utilizadas](#12-ferramentas-de-ia-utilizadas)

## 1. Integrantes

| Nome | Matrícula | Componentes sob responsabilidade | Tarefas concretas |
|---|---|---|---|
| Josué Guedes Ferreira | 20230012313 | Gossip entre nós (`node_app.py`, `services/blacklist_service.py`), identidade dos nós (`utils/node_identity.py`), banco (`services/supabase_store.py`, `services/watermark_registry.py`, `supabase/migrations/`) | Propagação da blacklist com deduplicação, limite de saltos e fila de nova tentativa; assinatura Ed25519; esquema do Supabase com RLS; integração dos metadados de vídeo (branch `video-database`); ADRs |
| Luis Gustavo Lacerda Reis | 20230089650 | Watermark (`watermark/`, `utils/qim_watermark.py`, `services/watermark_service.py`), simulação (`controllers/simulation_controller.py`, `services/stream_service.py`, `leak_service.py`, `monitor_service.py`), console (`frontend/`), infraestrutura (Docker, CI) | Claim `CDNWM4`, QIM3 com ECC e detecção cega; quarentena com lease e investigação; orquestração dos processos de nó; páginas do console; Compose e CI |
| Lael Gustavo Batista Ribeiro de Lima | 20230021715 | Gamificação (`management/`, `ManagementPage.tsx`, `EconomyCharts.tsx`), testes de gestão e regressão (`tests/test_management.py`, `tests/test_report_regressions.py`), diagramas | Ações com custo, prazo e cooldown; cinco cenários e métrica de satisfação; testes exploratórios da interface; diagramas C4 e dos pipelines |

Detalhes, apoio entre integrantes e evidência no histórico do git: [docs/11-responsabilidades.md](docs/11-responsabilidades.md).

## 2. Problema e solução

| | Prevenção de pirataria | Rastreamento de origem (este projeto) |
|---|---|---|
| Pergunta | Como impedir a cópia? | De qual entrega veio a cópia? |
| Momento | Antes do vazamento | Depois do vazamento |
| Exemplo | DRM, bloqueio de captura | Watermark forense por sessão |
| Quando a cópia já aconteceu | Não ajuda | Continua útil, se a marca sobreviver |

A solução combina:

1. **Uma CDN simulada**: control plane em Flask, nós HTTP em processos independentes (origem, regionais, edges), roteamento por distância e carga, failover e gossip entre nós.
2. **Prova de origem por entrega**: claim `CDNWM4` cifrado (AES-256-GCM) e autenticado (HMAC-SHA256), guardado em um ledger; no vídeo vai apenas um marcador de 48 bits.
3. **Marca invisível nos quadros**: QIM em coeficientes DCT, com correção de erros (Hamming SECDED), detectável sem o vídeo original.
4. **Resposta coordenada**: quarentena temporária distribuída durante a análise, blacklist permanente propagada quando há prova válida, liberação quando não há, e trilha de custódia encadeada.
5. **Gamificação**: modo de gestão sobre a mesma simulação, com decisões de capacidade, cache, balanceamento e preço.

## 3. Arquitetura

```mermaid
flowchart LR
  ui["Console React<br/>(Vite / Nginx)"] -->|/api, SSE| cp["Control plane Flask<br/>roteamento · monitores · decisões"]
  cp -->|HMAC + AES-GCM| n1((cdn-01<br/>origem))
  cp --> n2((regional))
  cp --> n3((edge))
  n1 <-->|gossip Ed25519| n2
  n2 <-->|gossip| n3
  cp --> db[("Supabase<br/>ou SQLite local")]
  n3 -->|MP4 marcado| viewer(["Cliente"])
  viewer -. grava e publica .-> pirate["FakeFlix<br/>(fictício)"]
  pirate -. cópia analisada .-> cp
```

Detalhes (C4, componentes, API, modelo de dados): [docs/02-arquitetura.md](docs/02-arquitetura.md).

## 4. Como o rastreamento funciona

**Pipeline I — emissão:** pedido do cliente → nó escolhido → claim `CDNWM4` (cliente, sessão, nó, conteúdo, validade) → AES-256-GCM + HMAC → registro no ledger → marcador = 48 bits de SHA-256(token) → ECC → QIM nos blocos DCT → MP4 entregue sem o token.

**Pipeline II — investigação:** cópia vazada → quarentena do suspeito em todos os nós → detecção cega do marcador → busca no ledger → verificação do claim → conferência de vínculos → blacklist permanente propagada (ou liberação, se não houver prova).

```mermaid
flowchart LR
  a[Cópia vazada] --> b[Quarentena<br/>lease 120 s]
  b --> c[Detecção QIM3<br/>sem original]
  c -->|marcador| d[Ledger]
  d --> e[Claim verificado<br/>HMAC → AES-GCM]
  e -->|válido| f[Blacklist em todos os nós]
  c -->|fraco ou ausente| g[Nova tentativa até 4×<br/>depois libera]
```

Especificação completa, estados de decisão e cenários de falha: [docs/04-watermark-forense.md](docs/04-watermark-forense.md).

## 5. Conceitos aplicados

| Segurança Computacional | Sistemas Distribuídos |
|---|---|
| Cifragem autenticada (AES-256-GCM) | Processos independentes comunicando por mensagens |
| Autenticação de mensagens (HMAC-SHA256) e comparação em tempo constante | Topologia hierárquica origem/regional/edge |
| Assinatura digital (Ed25519) entre pares | Gossip com deduplicação e limite de saltos |
| Anti-replay (nonce + janela de 30 s) | Idempotência |
| Hash criptográfico (SHA-256) como identificador | Failover determinístico |
| Derivação e rotação de chaves (HKDF, `kid`) | Consistência eventual e reconciliação |
| Autenticação vs. autorização (PBKDF2, papéis, CSRF) | Leases para coordenação temporária |
| Watermark forense (rastreabilidade) | Concorrência e serialização de escrita |
| Cadeia de custódia com encadeamento HMAC | Escalabilidade por virtualização |
| Contenção e resposta a incidentes | Observabilidade distribuída |
| Menor privilégio e RLS | Persistência e recuperação |

**Padrões arquiteturais** (Seção 5 da especificação): Load Balancing, Load Shedding, Rate Limit, Caching, Retry, Orchestration, Choreography, consistência eventual e containers, com escopo e evidência em [docs/13-padroes-e-conformidade.md](docs/13-padroes-e-conformidade.md). O mesmo documento confere cada item da entrega final.

Cada conceito é explicado (o que é, problema, onde, como, por quê, benefícios, limitações) em [docs/03-seguranca.md](docs/03-seguranca.md) e [docs/05-sistemas-distribuidos.md](docs/05-sistemas-distribuidos.md). As decisões e alternativas estão em [docs/06-decisoes-arquiteturais.md](docs/06-decisoes-arquiteturais.md).

## 6. Tecnologias

- **Backend:** Python 3.12, Flask, Flask-RESTX, Requests, `cryptography`.
- **Mídia e watermark:** FFmpeg/FFprobe, NumPy, SciPy, Pillow.
- **Persistência:** Supabase (PostgreSQL + Data API) com RLS; SQLite como ledger de contingência.
- **Frontend:** React 18, TypeScript, Vite, Leaflet, Recharts, Lucide.
- **Infraestrutura:** Docker Compose, Nginx, GitHub Actions, Make.

Justificativas e alternativas: [docs/02-arquitetura.md](docs/02-arquitetura.md#tecnologias-e-justificativas).

## 7. Como executar

Requisitos: Python 3.12, Node.js 20, FFmpeg/FFprobe no `PATH`; para containers, Docker com Compose v2.

### Docker Compose

```bash
cp .env.example .env
docker compose up --build
```

- Console: `http://127.0.0.1:8080`
- API e Swagger: `http://127.0.0.1:5000` e `http://127.0.0.1:5000/docs`

### Local

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
cp .env.example .env
python app.py                        # API em http://127.0.0.1:5000
```

Em outro terminal:

```bash
cd frontend
npm ci
npm run dev                          # console em http://127.0.0.1:5173
```

Em WSL/Linux: `make install` e `make dev`.

### Primeiros passos no console

1. Em **Central de operações**, defina servidores, clientes e probabilidade de malícia e inicialize.
2. Observe o mapa: clientes normais ficam azuis, maliciosos identificados sem punição ficam amarelos, em quarentena temporária ficam laranjas e em blacklist definitiva ficam vermelhos.
3. Use **Desligar** em um nó para ver o failover.
4. Em **Laboratório de watermark**, acompanhe as etapas do claim à extração.
5. Troque para **Gamificação** para jogar um cenário. Ao atingir todas as metas, o console avisa o sucesso, encerra e arquiva a partida e abre o **Histórico de simulações**.

Para investigar uma cópia externa, envie o arquivo à API: `curl -F "file=@copia.mp4" http://127.0.0.1:5000/api/monitor/investigations`. A resposta traz a decisão, o estado da marca e, se houver prova, o cliente e o nó emissor.

Configuração, variáveis de ambiente, modos de autenticação e Supabase: [docs/07-orquestracao-e-operacao.md](docs/07-orquestracao-e-operacao.md).

## 8. Testes e resultados

```bash
python -m unittest discover -s tests -v    # 127 testes
python tools/load_test.py                  # teste de carga (~4 min)
cd frontend && npm run build
make docker-test                           # suíte dentro da imagem backend
```

Resultados registrados (06/12/2026 e 10/12/2026):

- Suíte Python: 127 testes aprovados no host (10/12); a versão de 06/12, com 122 testes, também passou dentro do contêiner backend.
- Interface: roteiro Playwright no Chrome exercitou orquestração, histórico, gamificação (incluindo a vitória com redirecionamento ao histórico) e o laboratório de watermark, sem erros de JavaScript.
- Gamificação: cada cenário foi jogado de ponta a ponta; o pico regional concentra os clientes em São Paulo e só é vencido reforçando o nó que atende a região.
- Fluxo local com 4 nós e 24 clientes: 6 clientes maliciosos, 6 bloqueados, nenhum honesto bloqueado; blacklist propagada cerca de 2,2–3,3 s após a quarentena; os 4 nós com o mesmo digest; failover em 2,03 s.
- Robustez do watermark (4 clipes de 2 s): QIM3 recuperou 4/4 clipes limpos e 21/36 ataques; recorte 0/4.
- Falsos positivos: 0/128 em dois conjuntos de vídeos sem marca.
- Escala maior (12 nós, 80 clientes): 13/13 maliciosos bloqueados, os 12 nós com o mesmo digest; um timeout de propagação foi absorvido pela fila de nova tentativa.

- Carga (`python tools/load_test.py`, 4 nós, concorrência 1 a 64): vazão de 0,74 req/s (p50 1,3 s) com 1 conexão até estabilizar em ~3,7 req/s a partir de 8; acima disso só cresce a latência (p95 de 23 s com 64). O gargalo é marcar o vídeo de cada sessão, com todos os nós na mesma máquina. Com 2 nós e 64–128 conexões, nós saturados recusaram com `429`, o roteador fez failover e o excesso recebeu `503` rápido, sem queda da vazão.

Cobertura por tipo: integração e ponta a ponta (nós HTTP reais, ledger, upload, interface no navegador); resiliência (failover, queda de nó, retry do gossip); carga (vazão, latência e saturação, em um único host).

Detalhes, metodologia e validações não realizadas: [docs/09-testes-e-resultados.md](docs/09-testes-e-resultados.md).

## 9. Limitações e lições aprendidas

- O control plane é ponto único de falha; os nós rodam na mesma máquina; a geografia é modelada.
- A marca não sobrevive a recorte e tolera mal desfoque e redução forte.
- A atribuição identifica a sessão, não a pessoa, e não tem valor jurídico.
- A cadeia de custódia é verificável, mas não imutável para quem detém a chave e o banco.
- Custos, demanda e preços da gamificação são didáticos.

Lições principais:

- Separar a prova (claim no ledger) do identificador no vídeo (48 bits) é o que torna a marca recuperável após reencodificação.
- A escolha do algoritmo veio de benchmark (QIM3 superou QIM2 e espalhamento adaptativo), não de intuição.
- Defeitos de concorrência e de ambiente só apareceram com investigações simultâneas e com a suíte rodando no contêiner.

Lista completa, lições e trabalhos futuros: [docs/10-limitacoes-e-trabalhos-futuros.md](docs/10-limitacoes-e-trabalhos-futuros.md).

## 10. Estrutura do repositório

```text
CDN-Sentinel/
├── app.py                  # composição Flask, modos de autenticação, ciclo de vida
├── node_app.py             # processo de nó CDN
├── client_app.py           # processo-marcador de cliente
├── config.py               # SimulationConfig e limites
├── controllers/            # SimulationController e ApiController
├── services/               # roteamento, monitor, blacklist, watermark, ledger, Supabase
├── watermark/              # claims CDNWM4, ECC, correspondência de conteúdo
├── utils/                  # QIM3, criptografia, protocolo interno, geografia, vídeo
├── management/             # gamificação
├── models/, repositories/  # entidades e estado
├── routes/                 # API REST (Flask-RESTX)
├── frontend/               # console React
├── supabase/migrations/    # esquema do banco
├── tests/                  # testes unitários, de integração e E2E
├── tools/                  # download do dataset e benchmarks
├── docs/                   # documentação técnica
└── Dockerfile, docker-compose.yml, Makefile
```

## 11. Documentação

| Documento | Assunto |
|---|---|
| [docs/README.md](docs/README.md) | Índice |
| [Entrega III (PDF)](docs/CDN-Sentinel_Entrega-III.pdf) | Documento consolidado da entrega final |
| [01 — Visão geral e requisitos](docs/01-visao-geral.md) | Contexto, objetivos, escopo, requisitos |
| [02 — Arquitetura](docs/02-arquitetura.md) | C4, componentes, API, dados, tecnologias |
| [03 — Segurança](docs/03-seguranca.md) | Primitivas, conceitos, autenticação, ameaças |
| [04 — Watermark forense](docs/04-watermark-forense.md) | Pipelines I e II, estados, cenários |
| [05 — Sistemas distribuídos](docs/05-sistemas-distribuidos.md) | Conceitos, garantias e limites |
| [06 — Decisões arquiteturais](docs/06-decisoes-arquiteturais.md) | ADRs |
| [07 — Orquestração e operação](docs/07-orquestracao-e-operacao.md) | Compose, controller, configuração, execução |
| [08 — Gamificação](docs/08-gamificacao.md) | Modo de gestão |
| [09 — Testes e resultados](docs/09-testes-e-resultados.md) | Estratégia e resultados observados |
| [10 — Limitações, lições e trabalhos futuros](docs/10-limitacoes-e-trabalhos-futuros.md) | O que não está garantido e o que aprendemos |
| [11 — Responsabilidades](docs/11-responsabilidades.md) | Integrantes, componentes e tarefas |
| [12 — Uso de IA](docs/12-uso-de-ia.md) | Ferramentas de IA em detalhe |
| [13 — Padrões e conformidade](docs/13-padroes-e-conformidade.md) | Padrões aplicados e checklist da especificação |
| [docs/desatualizado/](docs/desatualizado/) | ⚠️ Documentos de etapas anteriores, já superados |
| [apresentacao/](apresentacao/) | Slides, roteiro da apresentação, roteiro da demonstração e perguntas |

## 12. Ferramentas de IA utilizadas

| Ferramenta | Partes do trabalho | Como foi orientada | Avaliação: funcionou / corrigido / descartado |
|---|---|---|---|
| ChatGPT (OpenAI) | Análise dos requisitos, pesquisa de estratégias de segurança e de orquestração, redação de prompts | Perguntas sobre o problema, com a especificação como contexto | Acelerou a conceituação; a estrutura final foi selecionada e refinada pela equipe |
| Codex (OpenAI) | Código do watermark e da simulação, testes, CI, benchmarks e documentação da Entrega II | PDF da especificação, código existente e instruções por tarefa, exigindo resultados de execução local | Módulos com testes e benchmarks reproduzíveis; correções posteriores registradas no git; descartados o watermark HMAC simples, QIM2 e espalhamento adaptativo, e o token de controle no Vite |
| Claude Code (Anthropic) | Auditoria final, correções pontuais, reestruturação de `docs/`, slides e roteiros | Prompt único com etapas e restrições: não inventar métricas, priorizar o código, validar empiricamente, sem push | Encontrou defeitos de concorrência e de ambiente; afirmações erradas da documentação foram corrigidas ao conferir o código; sem render do PPTX pelo PowerPoint e sem commits pela ferramenta |

Todo número citado vem de teste, execução registrada ou benchmark versionado. Detalhes de cada ferramenta: [docs/12-uso-de-ia.md](docs/12-uso-de-ia.md).
