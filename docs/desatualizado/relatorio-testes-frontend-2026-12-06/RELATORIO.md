# CDN-Sentinel: relatório de testes pelo front-end

Data: 06/12/2026 · Base: commit `9289b21`

## Resumo

Os fluxos principais **funcionam de ponta a ponta**: subir a topologia, escalar em tempo real, derrubar nós, detectar vazamento, bloquear o cliente, jogar um cenário e rodar o Watermark Studio.

O problema está na **correção do que é mostrado**. Há quatro pontos que podem comprometer uma demonstração:

1. A blacklist "propagada via gossip" é **apagada em alguns nós** quando um servidor é adicionado.
2. Depois de **pausar e retomar**, o tráfego fica congelado, e a tela continua mostrando "100% saudável".
3. A aplicação **não sustenta escala**: com 5.000 clientes, o painel leva dezenas de segundos para atualizar.
4. As telas de **segurança e injeção de falhas não aparecem no menu**.

Na gamificação ainda falta o "jogo": não há alertas na tela, avaliação de objetivo nem resultado final.

## Como foi testado

- Navegação real em Chrome headless (1440×900, mais uma checagem em 390 px), com capturas de tela. Quando a tela não bastava, os valores foram conferidos pela API e pelo código.
- Instância local isolada (backend e Vite), com o **Supabase desligado** para não gravar execuções de teste no banco real.
- Os tempos são desta máquina e servem como ordem de grandeza.
- **Não testado:** build Docker/nginx, persistência no Supabase, modo `secure`, HLS, 100.000 clientes, 500 servidores, outros navegadores.

## O que funciona bem

- Inicialização de 4 nós e 32 clientes em cerca de 3 s, com barra de progresso.
- Escalar servidores e clientes sem reiniciar (cerca de 10 s para poucas unidades).
- Ao desligar um nó, o tráfego é redistribuído entre os demais.
- Cadeia forense real: vazamento → detecção → quarentena → blacklist em poucos segundos.
- Injeção de latência, perda e queda muda o estado dos nós de forma visível.
- Watermark Studio: didático, com evidências reais (claim, envelope, ECC, PSNR/SSIM, mapa de blocos) em 13 a 30 s.
- Nenhum falso positivo observado: vídeo original e cópia redimensionada resultaram em `INCONCLUSIVE`.

---

## 1. Problemas críticos

### C1. Blacklist é apagada nos nós
- **O que se vê:** 4 nós com 6 entradas cada; após adicionar 1 servidor pelo mapa, o `cdn-02` ficou com **0**. Em outra execução, o histórico terminou com 4 / 4 / 4 / 4 / 17. A tela "Security" continua dizendo "N nós sincronizados".
- **Causa:** `reconcile_blacklist` ([node_app.py:435](../../node_app.py#L435)) zera a lista e reenvia as entradas com um `message_id` fixo (`reconcile-…`). Se o nó já viu esse ID, inclusive por gossip de um vizinho segundos antes, ele ignora a mensagem e não reinsere a entrada.
- **Impacto:** o controlador ainda recusa o cliente, mas a defesa **em cada nó** se perde. É exatamente a parte distribuída do projeto.
- **Correção:** inserir direto no repositório durante a reconciliação, sem passar pela deduplicação do gossip, ou usar um ID único por rodada. Vale um teste que adiciona um nó e compara as listas.

![Histórico com blacklist divergente entre nós](img/historico-orquestracao.png)

### C2. "Retomar" congela o tráfego
- **O que se vê:** depois de retomar, **zero requisições por 51 s**. A tela segue com "Saúde 100%" e "25 rotas recentes". Os platôs no gráfico acima são esse efeito.
- **Causa:** o contador de ticks recomeça em 0 ([client_activity_service.py:54](../../services/client_activity_service.py#L54)), mas cada cliente guarda um `next_activity_tick` absoluto ([linha 123](../../services/client_activity_service.py#L123)). O congelamento dura mais ou menos o tempo que a simulação tinha rodado: 10 min rodando significam cerca de 10 min parada.
- **Correção:** manter o contador no estado da simulação.

### C3. A aplicação não escala
| Situação | Medido |
|---|---|
| Ampliar ao vivo para 5.000 clientes | não terminou em 300 s (cerca de 700 clientes criados) |
| Inicializar com 5.000 clientes | 5 s para criar; depois **26 s por snapshot** |
| Gamificação com 283 clientes, ~5 min | snapshot de **5 MB** em 5,4 s; dia simulado de 10 s (esperado: 2,5 s) |

- **Causa 1:** cada evento faz `deepcopy` do estado inteiro ([in_memory.py:24](../../repositories/in_memory.py#L24)), mesmo sem Supabase configurado. Medição isolada de `append_event`: 0,7 ms (32 clientes), 15 ms (700), **107 ms (5.000)**; sem a cópia, 0,01 ms.
- **Causa 2:** o snapshot enviado a cada segundo leva os históricos de cada cliente.
- **Correção:** só copiar quando houver backend ativo e o intervalo de checkpoint tiver vencido; mandar o histórico do cliente apenas quando ele for selecionado.
- A interface promete até 100.000 clientes. Corrija ou reduza o limite antes de apresentar.

### C4. Segurança e falhas estão escondidas
- O menu só tem Command center, History e Watermark. **`/security` e `/network-lab` existem, funcionam e só abrem digitando a URL.**
- Sem elas, o usuário vê "Blacklist 6" e não descobre quem, por quê, nem por qual evidência.
- Um alerta do jogo manda "verificar failover no Network Lab", que não está no menu.
- `ActivityFeed`, `EventLogPanel`, `DistributedEvidencePanel` e `NoiseVideoPreview` não são importados por nenhuma tela.
- **Correção:** colocar as duas páginas no menu e mostrar um resumo de eventos de segurança no Command center.

![Página Security, hoje fora do menu](img/pagina-security-oculta.png)

---

## 2. Problemas altos

| # | Tela | Problema | Sugestão |
|---|---|---|---|
| A1 | Orquestração | Após criar servidor ou usuário pelo pincel, o formulário não atualiza e "Aplicar alterações" fica habilitado. Um clique **remove o que foi criado**. Causa: o formulário só sincroniza quando muda o `simulation_id`. | Sincronizar os campos não editados com o estado real. |
| A2 | Orquestração, mapa | Linhas animadas ficam **por cima dos servidores**; com a simulação rodando, o clique no nó não funcionou em nenhum dos 4. | Desenhar marcadores num pane superior ou usar linhas não interativas. |
| A3 | Gamificação | "Metadados" e "Escala vertical" compartilham o campo `tier`. O seletor mostra `linear` ou `standard`, mas envia outro valor, e a decisão é recusada. | Estado separado por tipo de ação. |
| A4 | Gamificação | A mensagem de erro aparece **atrás do diálogo**, borrada (z-index 1200 contra 2000). Parece que o botão não fez nada. | Mostrar o erro dentro do diálogo. |
| A5 | Gamificação | **Nenhum alerta é exibido.** O backend gera "queda de nó", "SLA fora da meta" e "pressão", mas o front nunca lê `alerts`. | Faixa de alertas no topo e registro de eventos. |
| A6 | Gamificação | O "Objetivo da partida" (dias, SLA, satisfação) **nunca é avaliado**. Passou o dia 30 e nada aconteceu. Não há vitória, derrota nem pausa. | Progresso por meta, tela de fim e botão de pausa. |
| A7 | Gamificação, mapa | Clientes que **cancelaram** aparecem como **bloqueados** (vermelho), porque `banned` inclui `!active` ([MapView.tsx:294](../../frontend/src/components/MapView.tsx#L294)). Churn parece pirataria. | Estado visual próprio para "saiu". |
| A8 | Gamificação | "Impacto previsto" erra o custo recorrente: escala vertical para enterprise mostra US$ 80/mês e aplica **US$ 500**. Metadados e balanceamento também usam valor fixo. | Calcular a prévia no backend. |
| A9 | Gamificação | Preço domina o jogo: de 25 para 150, metade dos pagantes sai (213 → 109), mas o lucro diário salta de US$ 137 para US$ 504 no mesmo dia. Dá para enfileirar dois reajustes, pois o cooldown só olha ações já aplicadas. | Rever a elasticidade e contar pendentes no cooldown. |
| A10 | Troca de modo | Iniciar cenário com orquestração rodando **descarta a execução sem aviso e sem arquivar**. O histórico mistura as duas durações. | Confirmar e arquivar antes. |
| A11 | Dashboard | Execução de gamificação **não mostra nada de economia**: caixa, lucro, satisfação, decisões, resultado. O arquivo não guarda esses dados. | Arquivar o estado de gestão e criar uma seção própria. |
| A12 | Topo | Com o backend parado há mais de 20 s, continua **"LIVE / control plane online"** até recarregar (observado com o proxy do Vite). Não há verificação de idade do último dado. | Marcar como `STALE` após alguns segundos sem snapshot. |
| A13 | Security | Arquivo inválido exibe o **comando `ffprobe` com caminho do servidor e nome do usuário** do Windows. | Mensagem genérica; detalhe só no log. |
| A14 | Segurança | O front **não tem tela de login**: `api.login` e `authSession` nunca são chamados. O modo `secure` fica inutilizável pela interface (verificado no código). | Implementar login ou declarar o modo como somente API. |

![Erro escondido atrás do diálogo](img/erro-atras-do-dialogo.png)

![Queda de nó sem alerta; vermelho na América do Sul não é bloqueio](img/gamificacao-queda-de-no.png)

---

## 3. Problemas médios e baixos

**Dados incoerentes**
- "Saúde 65%" e "SLO violado" com zero nós, antes de iniciar e depois de encerrar.
- Duas "latências médias" diferentes na mesma tela (27 ms no card, 25,5 ms no painel).
- "Todos os clientes permanecem ativos" ao lado de 26 ativos entre 32.
- A blacklist conta clientes já removidos (13 entradas, 8 de clientes inexistentes).
- Cliente bloqueado aparece com "processo online".
- "N pendentes" conta todas as ações, inclusive as aplicadas.
- "1 tick = 1 dia" está errado: com os valores padrão, são 2 ticks por dia.
- "Nós iniciais" na prévia mostra 4 ou 5 (da execução anterior); a partida nova começou com 3.
- Dica "preço acima da referência" no cenário de queda, com Preço 10/10: a referência está fixa em 25.
- Histórico abre na execução **mais antiga** quando acessado pelo menu ([HistoryPage.tsx:24](../../frontend/src/pages/HistoryPage.tsx#L24)).
- "Eventos 500" é o teto do buffer, não o total; requisições e gráficos também são truncados.
- "Security" afirma que a conta **não** é bloqueada automaticamente, mas é.
- Network lab rotula lotes **virtuais** como "e2e real".

**Formulários e ações**
- "Prob. malícia" inválida (ex.: 5): o botão "Inicializar" não faz nada, sem mensagem.
- Botões de energia e pincel ativos com a simulação encerrada; geram erros 503 e 409 técnicos ("não foi inicializada").
- "Encerrar" não pede confirmação na orquestração, mas pede na gamificação.
- "Resetar métricas" apaga os gráficos sem confirmar e não zera os contadores dos nós.
- Esc não fecha o diálogo de posicionamento.
- Após "recuperar", o nó segue "sobrecarregado" por 45 a 50 s; os cartões não mostram qual falha está ativa.

**Texto e apresentação**
- Texto corrompido: "simulaÃ§Ã£o encerrada" e "em anÃ¡lise forense" ([DashboardPage.tsx:137](../../frontend/src/pages/DashboardPage.tsx#L137) e [:180](../../frontend/src/pages/DashboardPage.tsx#L180)).
- **"190.736 req/s"** parece 190 mil em português; é 190,7. O mesmo vale para demanda e capacidade.
- "janela: 15.00097370147705s" sem arredondar; latitude com 14 casas.
- Mistura de inglês e português; IDs crus (`free`, `node-outage`, `running`).
- Botão "OFF" em nó ligado parece indicar o estado, não a ação.
- Gráficos do histórico sem eixo de tempo.
- Rodapé "API docs em /docs" não é link e, no modo dev, a URL volta ao Command center.
- Celular: o menu não fecha ao navegar e é translúcido demais.
- Histórico do cliente repete linhas idênticas e gera avisos de chave duplicada no React.

![Texto corrompido no cabeçalho](img/texto-corrompido.png)

**Watermark**
- Os itens "CDN-Sentinel demo" aparecem no catálogo, mas têm 2 s e falham (mínimo de 3 s). Testados dois.
- O resultado se perde ao trocar de página.
- O mesmo vídeo marcado dá `VALID` num analisador e `CANDIDATE` no outro, sem explicar a diferença.
- Um quadro PNG do vídeo marcado mostrou um marcador **errado** com "58,3% de confiança", o que induz a erro.

---

## 4. Visão do usuário, por tela

| Tela | É compreensível? | Dados suficientes? | Está poluída? |
|---|---|---|---|
| **Orquestração** | Parcialmente. Os cards do topo são claros; a lista de processos e o painel de escalabilidade são densos. | Muito sobre infraestrutura, quase nada sobre segurança. Falta uma linha do tempo do que acabou de acontecer. | Sim, nos nós (cerca de 12 métricas por linha, em fonte miúda) e no rodapé técnico ("p50/p99", "forense: 6/6"). |
| **Gamificação** | É a tela mais clara. Os cartões de decisão e o diálogo com efeitos e compromissos são bons. | Falta o essencial para jogar: alertas, metas, tendência de caixa e clientes, fila de decisões e efeito de cada uma. | Não. |
| **History** | Sim, mas não explica o que aconteceu. | Não: sem vazamentos, eventos, configuração, modo ou economia, embora quase tudo (menos economia) já esteja arquivado. | Não; está enxuta demais. |
| **Watermark** | Sim. O trilho de 9 etapas guia bem. | Sim. | As etapas 6 e 9 despejam JSON longo; recolher por padrão e resumir em linguagem simples. |

![Command center no modo orquestração](img/orquestracao.png)

---

## 5. Pontos que a banca pode cobrar

**Sistemas distribuídos**
- Convergência da blacklist (C1): mostrar por nó se está sincronizado, comparando com a lista real.
- Quase todo o tráfego é simulado em lote (ex.: `sim. 150 · HTTP 0`). Deixem isso explícito na tela e na apresentação.
- O controlador é um ponto único de decisão; expliquem o que acontece se ele cair.
- Desligar o nó "origin" teve o mesmo efeito de desligar qualquer outro. Se o papel não muda nada, justifiquem ou implementem.
- Failover funciona, mas não gera aviso visível.

**Segurança computacional**
- **Robustez da marca:** no clipe padrão, "escala + reencode" recuperou 0/48 bits e "borramento leve" falhou (3 de 5 cenários). No Big Buck Bunny passou 5 de 5. Um upload redimensionado para 480p não foi atribuído. Redimensionar é o ataque mais comum em pirataria: apresentem como limitação medida.
- Bloqueio automático contra "revisão humana pendente": decidam a política e alinhem o texto.
- Vazamento de detalhes internos em erros (A13) e ausência de login no front (A14).

![Ensaios de resistência](img/watermark-robustez.png)

## 6. Ordem sugerida de correção

1. **Antes de qualquer demonstração:** C1, C2, C4, A1, A3, A4 e o texto corrompido. São correções pequenas e localizadas.
2. **Para a gamificação virar jogo:** A5, A6, A7, A8, A9, A11.
3. **Para sustentar o discurso de escala:** C3.
4. **Acabamento:** A12, A13, formatação numérica, idioma e itens da seção 3.
