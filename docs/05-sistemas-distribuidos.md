# 05 — Sistemas distribuídos

Este documento descreve os conceitos de Sistemas Distribuídos aplicados no CDN-Sentinel e, para cada um, o que de fato é garantido. Todos os processos rodam na mesma máquina; a distribuição é de **processos com memória e estado próprios que se comunicam por rede (HTTP em loopback)**, e não de máquinas em locais diferentes.

## Visão geral

```mermaid
flowchart TB
  cp["Control plane (1 processo)<br/>coordenação, roteamento, monitores, decisões forenses"]
  subgraph dataplane["Plano de dados: N processos node_app.py"]
    o((origem)) --- r((regional))
    r --- e1((edge))
    r --- e2((edge))
  end
  cp -->|configuração, peers, reconciliação| dataplane
  cp -->|pedido de mídia + failover| dataplane
  dataplane -->|telemetria, claims| cp
  e1 -. gossip: alertas de quarentena e blacklist .- r
```

## Conceitos aplicados

### 1. Processos independentes que se comunicam por mensagens

- **O que é:** componentes sem memória compartilhada, que só cooperam trocando mensagens.
- **Problema:** demonstrar falhas parciais, latência e consistência de forma real, e não apenas simulada dentro de um único processo.
- **Onde:** cada nó é um processo `node_app.py` com porta, PID, repositório local (`NodeRepository`), blacklist local e quarentena local.
- **Como:** `SimulationController` inicia até `CDN_REAL_NODE_LIMIT` (64) processos com `subprocess.Popen`, cada um com uma porta a partir de `base_node_port`, e conversa com eles por HTTP/JSON.
- **Por quê:** é o modo mais simples de ter estado realmente separado sem depender de orquestrador externo.
- **Benefícios:** derrubar um nó é derrubar um processo; mensagens podem falhar, atrasar ou chegar duplicadas.
- **Limitações:** todos os processos compartilham a mesma máquina, o mesmo relógio e o mesmo disco; latência geográfica é modelada.

### 2. Topologia hierárquica (origem, regionais, edges)

- **O que é:** organização em camadas, como em CDNs reais: a origem guarda o conteúdo, regionais agregam regiões e edges atendem clientes.
- **Problema:** uma malha completa cresce com N² conexões e torna o gossip caro.
- **Onde:** `TopologyService.build()` (papéis) e `SimulationController._build_peer_graph()` (arestas).
- **Como:** regionais = `min(8, max(1, N // 12))`; origem ligada a todas as regionais; cada edge ligado às duas regionais mais próximas (Haversine).
- **Benefícios:** número de arestas linear em N; dois caminhos por edge reduzem o risco de isolamento quando uma regional falha.
- **Limitações:** a origem é ponto central do grafo de gossip; se a origem e uma regional caírem, uma parte do grafo pode ficar isolada até que as novas tentativas pendentes consigam chegar ou até a próxima reconciliação pelo controller.

### 3. Disseminação por gossip com deduplicação e limite de saltos

- **O que é:** cada nó repassa uma mensagem aos vizinhos, que repassam aos seus, até cobrir a rede.
- **Problema:** propagar alertas de quarentena e blacklist sem que o controller precise falar com cada nó.
- **Onde:** `node_app.py` (recebimento, repasse e fila de nova tentativa), `BlacklistService` (publicação inicial).
- **Como:** mensagens têm `message_id` único e contador de saltos (máximo 8); cada nó guarda os IDs vistos e ignora repetições; o repasse usa até 4 threads; falhas entram numa fila revisitada a cada 1 s.
- **Por quê:** tolera a falha de um vizinho sem coordenação central.
- **Benefícios:** observado em execução: com 12 nós, um timeout de propagação foi absorvido e os 12 nós convergiram para a mesma blacklist (mesmo digest).
- **Limitações:** não há garantia de entrega em tempo limitado. A fila de nova tentativa não tem limite de tentativas, mas só existe enquanto o nó remetente estiver ativo; a reconciliação (item 6) cobre apenas inicialização, troca de cenário e adição de nó.

### 4. Idempotência

- **O que é:** aplicar a mesma operação várias vezes produz o mesmo resultado que aplicá-la uma vez.
- **Problema:** gossip e novas tentativas entregam a mesma mensagem mais de uma vez.
- **Onde:** inserção na blacklist (por `client_id`), deduplicação por `message_id`, registro de claims único por `(key_id, marker)`, revisão única por investigação (a segunda revisão retorna 400).
- **Benefícios:** duplicatas não corrompem o estado.

### 5. Failover determinístico

- **O que é:** desviar o pedido para outro servidor quando o escolhido falha.
- **Problema:** um nó offline, saturado ou que recusa o cliente não pode interromper a entrega.
- **Onde:** `StreamService` com `utils/geo.rank_delivery_servers`.
- **Como:** os candidatos são ordenados por distância e pressão; nós não saudáveis são excluídos; em erro HTTP, `429` (saturação) ou `403` (blacklist local), o próximo candidato é tentado. A resposta informa `routing_reason` e a lista de candidatos.
- **Políticas:** `hybrid-latency-capacity` (padrão), `nearest-healthy` e `least-utilized`, escolhidas na gamificação.
- **Benefícios:** observado: nó escolhido marcado offline → entrega servida por outro nó em 2,03 s (execução local) e 1,13 s (Docker).
- **Limitações:** o failover é feito pelo controller; se o controller cair, não há quem roteie.

### 6. Consistência eventual e reconciliação

- **O que é:** réplicas podem divergir por algum tempo, mas convergem quando as mensagens param de chegar.
- **Problema:** um nó que perdeu mensagens, reiniciou ou foi adicionado depois precisa receber a blacklist completa.
- **Onde:** `/internal/blacklist/reconcile` e `/internal/quarantine/reconcile`, chamados pelo controller (`_reconcile_blacklist`) na inicialização da simulação, na troca de cenário e quando um nó é adicionado. Não há reconciliação periódica: entre esses eventos, a convergência depende do gossip e da fila de nova tentativa.
- **Como:** o controller envia o conjunto autoritativo; o nó substitui seu estado. A reconciliação insere direto no repositório, sem passar pela deduplicação do gossip (correção registrada em `tests/test_report_regressions.py`).
- **Observabilidade:** cada nó publica `blacklist_size` e `blacklist_digest`; o painel compara com o conjunto do controller ("sincronizado"/"divergente").
- **Limitações:** o controller é a fonte da verdade; não há consenso entre nós.

### 7. Leases para coordenação temporária

- **O que é:** posse com prazo de validade; se o dono some, o recurso é liberado ou reatribuído.
- **Problema:** a quarentena não pode prender um cliente para sempre se a análise travar ou o nó responsável cair.
- **Onde:** `BlacklistService.quarantine` e `maintain_quarantines`.
- **Como:** lease de 120 s (mínimo 30 s) com `owner_server_id` e `expires_at`; renovado a cada nova tentativa; reatribuído se o dono deixa de estar saudável; liberado ao expirar ou ao esgotar as tentativas.
- **Limitações:** o relógio do controller decide a expiração.

### 8. Concorrência dentro do control plane

- **O que é:** várias atividades simultâneas sobre o mesmo estado.
- **Onde:** threads de `ClientActivityService`, `LeakService` (pool de 2 a 8 capturas), `MonitorService` (uma thread por nó) e o servidor HTTP.
- **Como:** `SimulationRepository` usa trava e entrega cópias defensivas (`snapshot()`); a escrita na cadeia de eventos forenses é serializada (`_EVENT_APPEND_LOCK`), o que evita que duas investigações simultâneas apontem para o mesmo evento anterior e bifurquem a cadeia. Há teste de regressão com 8 escritas concorrentes.
- **Limitações:** a serialização vale dentro de um processo; dois backends gravando no mesmo Supabase ainda poderiam bifurcar a cadeia.

### 9. Escalabilidade por virtualização

- **O que é:** representar parte dos componentes por modelos em vez de processos.
- **Problema:** milhares de processos tornariam a demonstração inviável.
- **Como:** até 64 nós e 32 clientes são processos; o restante (até 500 nós e 5.000 clientes) é virtual. A demanda virtual (`clientes_ativos × demand_rps_per_client`) atualiza pressão, fila e utilização. Requisições HTTP reais são medidas à parte, e capturas forenses não entram no SLO.
- **Limitações:** números de nós e clientes virtuais **não** são medições de desempenho real.

### 10. Observabilidade distribuída

- **O que é:** reconstruir o que aconteceu em vários processos a partir de eventos e métricas correlacionados.
- **Onde:** eventos com `trace_id`, `request_id`, `simulation_id`; métricas p50/p95/p99, RTT, fila e erros por nó; SSE `/api/observability/realtime/stream`; histórico arquivado ao encerrar a simulação.
- **Limitações:** o buffer de eventos guarda os 500 mais recentes. Varreduras periódicas sem vazamento não são publicadas como eventos, para não expulsar evidências do buffer.

### 11. Persistência e recuperação

- **Como:** checkpoints do estado do controller e histórico no Supabase; ledger forense no Supabase ou SQLite.
- **Limitações:** depois de reiniciar, o controller **não** recria os processos de nó a partir do checkpoint (restaurar PIDs e sockets mortos produziria telemetria falsa); é preciso iniciar nova simulação.

## O que o sistema não é

| Afirmação | Situação |
|---|---|
| "Vários serviços = tolerância a falhas" | Falso no geral. O plano de dados tolera a falha de nós (failover, gossip, reconciliação), mas o **control plane é ponto único de falha**: sem ele não há roteamento, monitoramento nem decisão forense. |
| "Há consenso entre nós" | Não. Não há Raft/Paxos; o controller é a autoridade. |
| "A blacklist é fortemente consistente" | Não. É eventualmente consistente; a interface diz que "N nós receberam a propagação (não comprova o estado atual)". |
| "A distribuição é geográfica" | Não. Coordenadas e distâncias são modeladas; os processos estão na mesma máquina. |
