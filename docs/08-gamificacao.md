# 08 — Gamificação (modo de gestão)

## Objetivo

O modo de gestão transforma a simulação em um exercício de decisão: o jogador opera a CDN como um negócio e precisa equilibrar **caixa, qualidade de serviço e satisfação** ao longo de um número de dias. A função didática é mostrar que decisões de infraestrutura (escalar, cachear, balancear) e de negócio (preço, publicidade) têm efeitos técnicos mensuráveis, com custo, atraso e efeitos colaterais.

O modo **não é decorativo**: ele roda sobre a mesma simulação do modo de orquestração (processos de nó reais, roteamento, latência observada e pipeline de pirataria), e as ações alteram a infraestrutura de fato.

## Como funciona

- Um **dia simulado** dura `economic_day_seconds` (2,5 s por padrão). A cada dia, o `ManagementEngine` aplica as ações cujo prazo venceu, recalcula métricas e avalia o objetivo.
- Ações têm **investimento inicial**, **custo mensal recorrente**, **prazo de implantação** (dias até fazer efeito) e **cooldown** (dias até poder repetir). Uma ação pendente do mesmo tipo bloqueia nova submissão.
- A **pré-visualização** (`POST /api/management/actions/preview`) calcula no backend o custo real antes da confirmação.
- `malicious_probability` define a parcela da população marcada como maliciosa ao criar uma simulação. Essa marca orienta apenas a geração dos incidentes simulados; quarentena e blacklist dependem exclusivamente da validação forense do algoritmo.

## Ações

| Ação | Grupo | Investimento (US$) | Mensal (US$) | Prazo / cooldown (dias) | Efeito | Custo / efeito colateral |
|---|---|---|---|---|---|---|
| Escalonamento horizontal | Infraestrutura | 650 | 100 | 2 / 1 | Adiciona (ou remove) um nó real na coordenada escolhida: mais capacidade e cobertura. | Implantação e mensalidade; mais opex. |
| Escalonamento vertical | Infraestrutura | 280 (standard), 560 (pro), 1.120 (enterprise) | diferença de mensalidade entre os tiers | 1 / 1 | Muda o tier de um nó (CPU, concorrência, banda). | Custo e manutenção temporária. |
| Ajustar preço | Comercial | 25 | 0 | 1 / 5 | Muda a receita por pagante. | Elasticidade: churn e demanda reagem com atraso. |
| Campanha publicitária | Comercial | 400 | 0 | 1 / 5 | Onda de novos clientes proporcional à saúde da CDN e ao porte da rede. | Rede pressionada converte menos. |
| Cache e prefetch | Otimização | 180 | 45 | 1 / 2 | Aumenta hit rate em um nó. | RAM, armazenamento e banda de prefetch. |
| Balanceamento de carga | Otimização | 80 | 18 | 1 / 3 | Troca a política: `nearest-healthy`, `least-utilized` ou `hybrid-latency-capacity`. | Política que ignora distância pode elevar latência. |
| Camada de metadados | Otimização | 140 | 30 | 1 / 2 | Busca linear → índice em memória → réplica de leitura. | Memória, custo de escrita, dados desatualizados. |

Valores de `management/actions.py`.

## Cenários

| Cenário | Situação inicial | Evento | Objetivo |
|---|---|---|---|
| Modo livre (`free`) | US$ 10.000, 72 clientes, US$ 25 | — | 30 dias, SLA ≥ 99%, margem ≥ 15%, satisfação ≥ 75 |
| Crescimento rápido (`rapid-growth`) | US$ 12.500, 100 clientes | Demanda cresce 5% ao dia | 30 dias, SLA ≥ 99%, margem ≥ 15%, satisfação ≥ 75 |
| Pico regional (`regional-peak`) | US$ 8.500, 88 clientes | 60% dos clientes iniciais e **todos os que chegam** durante a partida ficam ao redor de São Paulo; demanda 2× | 15 dias, SLA ≥ 98%, margem ≥ 5%, satisfação ≥ 70 |
| Explosão de catálogo (`catalog-spike`) | US$ 10.500, 80 clientes | 50 consultas/s ao catálogo; com busca linear somam ~78 ms ao P95 | 20 dias, SLA ≥ 97%, margem ≥ 5%, satisfação ≥ 70 |
| Queda de nó (`node-outage`) | US$ 9.000, 72 clientes | Nó real derrubado no dia 3 e recuperado no dia 5 | 15 dias, SLA ≥ 97%, margem ≥ 0%, satisfação ≥ 65 |

### Como cada cenário aparece na partida

- **Pico regional:** a concentração é geográfica e real. `SimulationController.concentrate_clients` move 60% da população inicial para um raio de ~1,5° em torno de São Paulo, e `add_campaign_clients(..., hotspot=...)` cria ali cada cliente que chega (crescimento natural ou campanha). O mapa mostra a aglomeração e o roteamento por proximidade leva o pico ao nó mais próximo, que satura (fila e P95 sobem) enquanto os demais ficam ociosos. Reforçar esse nó (escala vertical, cache) resolve; um nó novo na região também ajuda, mas precisa de capacidade, pois atrai todo o pico.
- **Explosão de catálogo:** as consultas de metadados precedem a reprodução. A contenção da busca linear cresce com o quadrado da taxa (`CATALOG_CONTENTION_MS` em `management/engine.py`): +78 ms no P95 com busca linear, ~12 ms com índice e ~8 ms com réplica. Um alerta explica o gargalo até a camada de metadados ser otimizada.
- **Crescimento rápido:** a população-alvo cresce 5% ao dia e vira clientes reais no mapa.
- **Queda de nó:** o processo de um nó real recebe `offline` no dia 3 e volta no dia 5; o failover é observável no mapa.

### Fim da partida e vitória

`ManagementEngine._evaluate_objective` roda a cada dia simulado. A partida termina quando o caixa fica negativo (derrota) ou quando o dia atinge a meta de dias; nesse momento vence se o caixa for não negativo **e** todas as metas (dias, SLA, margem, satisfação) forem atingidas (`result = "won"`), senão perde (`"lost"`). A simulação é pausada e o evento `management_finished` é registrado.

No console, ao detectar `result = "won"`, a página de gestão mostra o aviso "Objetivo alcançado!" com os indicadores finais, encerra e arquiva a simulação (`POST /api/control/simulation/end`) e leva o jogador a `/dashboard?simulation_id=…` (Histórico de simulações), automaticamente após alguns segundos ou pelo botão "Ver no histórico". Em caso de derrota, o painel informa "Partida encerrada: metas não atingidas" e o jogador encerra a simulação quando quiser.

## Métricas

- **Demanda e capacidade:** demanda (req/s) dos clientes ativos; capacidade agregada dos nós, com bônus de cache e redução de 35% durante a queda de nó.
- **Latência p95 e disponibilidade:** p95 observado nas entregas reais quando disponível, somado à latência do catálogo; erros pelas rejeições do dia (o contador cumulativo dos nós é convertido em incremento diário).
- **SLA:** percentual dos últimos até 30 dias em que p95 ≤ `slo_p95_ms` e disponibilidade ≥ `slo_success_rate_pct`.
- **Satisfação (0–100):** média móvel de uma nota de qualidade composta por latência (25%), confiabilidade (25%), preço (20%), capacidade (15%) e feedback dos clientes (15%).
- **Reputação:** média móvel lenta da satisfação.
- **Financeiro:** receita diária (pagantes × preço / 30), custos de nós, fixos e recorrentes, lucro diário e margem.

## Relação com os conceitos das disciplinas

| Decisão no jogo | Conceito exercitado |
|---|---|
| Escalar horizontalmente vs. verticalmente | Escalabilidade horizontal e vertical, custo de coordenação vs. limite de um nó. |
| Trocar a política de balanceamento | Trade-off latência × utilização; roteamento por proximidade e capacidade. |
| Cache e prefetch | Localidade e redução de carga na origem. |
| Queda de nó | Failover e degradação de capacidade observados no próprio serviço. |
| Clientes maliciosos fora da receita | Ligação entre segurança (pirataria) e o modelo de negócio. |

## Exemplo observado

Execução local de 06/12/2026, cenário `node-outage`, semente 2026. No dia 7 o painel mostrava caixa de US$ 9.599,10, 140 pagantes, utilização de 97,9% e alerta de pressão. Ao fim dos 15 dias: "Objetivo alcançado", margem de 89,8%, SLA 100%, satisfação 88,5%, caixa de US$ 10.612,80, 170 pagantes e p95 de 96,6 ms. Os valores são do modelo didático e servem para mostrar o funcionamento, não para estimar custos reais.

Execuções de 10/12/2026 (semente 2026, API local), comparando jogo passivo com uma decisão adequada:

| Cenário | Sem ações | Com ação | Ação |
|---|---|---|---|
| Pico regional | Derrota: SLA 12,5%; `cdn-01` (Caracas, nó mais próximo de São Paulo) com fila 20 e pressão 1,83; 97 de 127 clientes ativos em São Paulo | Vitória: SLA 100%, satisfação 90,8%, margem 93,8% | `cdn-01` para tier `pro` + cache nível 2 no dia 0 |
| Explosão de catálogo | Derrota: SLA 90,5% (+78,1 ms de catálogo no P95) | Vitória: SLA 100%, satisfação 83,0% | Camada de metadados `indexed` no dia 0 |
| Queda de nó | Vitória: SLA 100%, satisfação 89,4% (failover segura a queda) | — | — |
| Modo livre | Vitória: SLA 100%, satisfação 85,5%, margem 90,3% | — | — |
| Crescimento rápido | Derrota: SLA 10%, P95 388 ms, pressão de capacidade de 802% com 459 pagantes | — | Exige escalar ao longo da partida |

Na mesma rodada, adicionar só um nó `basic` em São Paulo no pico regional também levou à derrota: o nó novo atraiu todo o pico e saturou (pressão 1,5, fila 13). O cenário recompensa a decisão certa, não qualquer investimento.

![Painel de gestão](imagens/gamificacao-painel.png)
![Indicadores da partida](imagens/gamificacao-detalhes.png)
![Pico regional: clientes concentrados em São Paulo e o nó de Caracas pressionado (10/12/2026)](imagens/gamificacao-pico-regional.png)
![Aviso de vitória antes do redirecionamento ao histórico (10/12/2026)](imagens/gamificacao-vitoria.png)

## Limitações

- Preços, custos, elasticidade e aquisição são modelos simplificados.
- Um dia de 2,5 s privilegia a demonstração, não o realismo temporal.
