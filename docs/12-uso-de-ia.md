# 12 — Uso de ferramentas de IA

A especificação do projeto exige declarar quais ferramentas de IA foram usadas, onde atuaram, como foram orientadas e uma avaliação honesta do resultado. O resumo está no [README](../README.md#12-ferramentas-de-ia-utilizadas); este documento detalha cada ferramenta.

## 1. Resumo

| Ferramenta | Período | Onde atuou |
|---|---|---|
| ChatGPT (OpenAI) | Concepção | Análise dos requisitos, pesquisa de estratégias de segurança e de orquestração, redação de prompts |
| Codex (OpenAI) | Implementação (nov. 2026; ex.: branch `codex/forensic-watermark-finalization`) | Código do watermark e da simulação, refatorações, testes, CI, documentação técnica e benchmarks |
| Claude Code (Anthropic) | Validação final (06/12/2026 e 10/12/2026) | Auditoria do código, correções pontuais, consolidação da documentação, slides e roteiros; na rodada de 10/12, testes de jogo e E2E da interface, correções da gamificação e o PDF da Entrega III |

## 2. ChatGPT

**Onde atuou**

- Análise dos requisitos do projeto.
- Pesquisa de estratégias de segurança e de orquestração da CDN.
- Redação dos prompts usados nas outras ferramentas.

**Como foi orientado:** perguntas sobre o problema e as estratégias possíveis, com a especificação do projeto como contexto.

**Avaliação**

- *Funcionou:* acelerou a conceituação e ajudou a definir a estrutura do projeto.
- *Corrigido:* toda a estrutura final passou por seleção, revisão e refinamento da equipe.
- *A completar pela equipe:* exemplos concretos de sugestões descartadas nesta fase.

## 3. Codex

**Onde atuou**

- **Código:** claims de watermark, ledger, algoritmos QIM2 e QIM3, ECC, variantes HLS A/B, fluxo de revisão, autenticação de operadores, estados forenses e alterações de interface.
- **Testes e CI:** testes de segurança, E2E e regressão, além do workflow do GitHub Actions com FFmpeg.
- **Experimentos:** scripts de benchmark (`tools/watermark_benchmark.py`, `tools/qim_threshold_calibration.py`) e relatórios em [desatualizado/watermark-experimentos/](desatualizado/watermark-experimentos/).
- **Documentação da Entrega II:** C4, ADRs iniciais, Dockerfiles, Compose e checklist.

**Como foi orientado:** recebeu o PDF da especificação, o código existente e instruções por tarefa (por exemplo: "conferir cada exigência da Entrega 2, dockerizar e validar com terminais até obter um resultado funcional"; "implementar claim autenticado e detecção QIM com testes"). Os resultados numéricos tinham de vir de execução local, com fonte e parâmetros.

**Avaliação**

- *Funcionou:* implementação rápida de módulos bem delimitados com testes, e benchmarks reproduzíveis (os JSON estão em [benchmarks/](benchmarks/)).
- *Corrigido depois:* o histórico registra correções sobre esse código. O git não separa o que foi gerado por IA do que foi escrito à mão, então a lista mostra as correções, não sua origem:
  - detecção de vídeos legados instável (`769342a`);
  - métricas do dashboard incoerentes com o backend (`636098f`, `e3c065a`);
  - colisão em HLS curto que falhava na CI (`5835b67`);
  - revisão humana que não ficava vinculada à identidade do operador (`1441b90`).
- *Descartado:*
  - o watermark HMAC simples da Entrega II;
  - os algoritmos QIM2 e espalhamento adaptativo, que perderam para o QIM3 no benchmark;
  - um token de controle exposto no Vite, substituído por sessões no backend (`067c75a`);
  - o estudo perceptual com pessoas (`tools/human_blind_study.py`), que não foi executado e cujos resultados nunca foram simulados.

## 4. Claude Code

**Onde atuou**

- **Auditoria:** leitura do código contra a documentação, execução da suíte no host e no contêiner, e execuções observadas com 4 e 12 nós, no Docker Compose e com upload pela interface.
- **Correções de código**, todas com teste ou execução que as confirma ([09](09-testes-e-resultados.md#defeitos-encontrados-e-corrigidos-durante-a-validação)):
  - trava contra bifurcação da cadeia forense;
  - isolamento do teste E2E em relação ao Supabase real;
  - varredura do dataset com `os.walk`;
  - filtro de eventos de varreduras vazias;
  - `.dockerignore`.
- **Documentação:** reestruturação de `docs/` (01 a 13), README e diagramas Mermaid.
- **Apresentação:** slides (PPTX e PDF), roteiro, roteiro da demonstração e perguntas.

**Como foi orientado:** um prompt único com seis etapas (merge, auditoria, documentação, slides, roteiros e revisão) e restrições explícitas:

- não inventar funcionalidades, métricas ou garantias;
- priorizar o código sobre a documentação antiga;
- validar empiricamente;
- não fazer push nem operações destrutivas;
- preservar as alterações locais;
- não apresentar material preparado como se fosse ao vivo.

Os testes rodaram com o Supabase desativado para não gravar no projeto real.

**Avaliação**

- *Funcionou:* encontrou defeitos que só apareciam em condições específicas. Exemplos: a bifurcação com investigações concorrentes, e o timeout que só ocorria no contêiner por causa do dataset montado (diagnosticado com dump de pilha).
- *Corrigido durante a revisão:* afirmações da própria documentação gerada foram corrigidas ao serem conferidas no código:
  - parâmetros de detecção do upload;
  - custos da escala vertical;
  - reconciliação descrita como periódica, quando só ocorre em inicialização, troca de cenário e adição de nó;
  - comando da demo que, no PowerShell, apagava a variável do Supabase em vez de esvaziá-la.
- *Descartado ou não feito:*
  - não houve renderização do PPTX pelo PowerPoint ou pelo LibreOffice (a instalação foi bloqueada), então o PDF é gerado a partir da mesma especificação dos slides;
  - nenhum dado foi escrito no Supabase real;
  - nenhum commit ou push foi feito pela ferramenta.

**Rodada de 10/12/2026 (preparação da entrega final)**

- *Como foi orientado:* testar, verificar e corrigir sem quebrar nada nem adicionar o desnecessário; garantir que os modos de gamificação reflitam a jogabilidade e que a vitória avise o jogador e leve ao histórico; atualizar a documentação e produzir o PDF da Entrega III.
- *O que fez:* jogou cada cenário de ponta a ponta pela API e dirigiu o console no Chrome com Playwright (roteiro fora do repositório). Corrigiu o contador cumulativo de rejeições lido como diário, deu ao pico regional uma concentração geográfica real, fez a explosão de catálogo afetar o P95, implementou o desfecho da vitória no console e removeu imports não usados. Acrescentou 5 testes (127 no total).
- *Avaliação:* as correções foram confirmadas por testes e por partidas jogadas (pico regional: derrota sem ações, vitória com a ação adequada). Não executou o Docker Compose (daemon parado) nem fez commit ou push.

## 5. Regras que a equipe adotou

1. Todo número citado na documentação vem de teste, execução registrada ou arquivo de benchmark versionado.
2. Código gerado por IA só entra com teste ou execução que o confirme.
3. Credenciais (`.env`) não são versionadas, e os testes executados com IA desativam o Supabase para não alterar o projeto real.
4. Decisões de arquitetura e a escolha final de algoritmos são da equipe; a IA propõe alternativas e mede.
