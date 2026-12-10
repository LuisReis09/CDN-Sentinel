# Documentação do CDN-Sentinel

Esta pasta descreve a versão atual do código. O ponto de entrada geral é o [README da raiz](../README.md); os documentos abaixo aprofundam cada tema e podem ser lidos na ordem numérica.

| # | Documento | Conteúdo |
|---|---|---|
| 01 | [Visão geral e requisitos](01-visao-geral.md) | Contexto, motivação, problema, objetivos, escopo, requisitos funcionais e não funcionais. |
| 02 | [Arquitetura](02-arquitetura.md) | C4 (contexto, contêineres, componentes), responsabilidades, comunicação, API, modelo de dados e tecnologias com justificativa. |
| 03 | [Segurança](03-seguranca.md) | Conceitos de segurança aplicados, papel de cada primitiva criptográfica, autenticação e autorização, fronteiras de confiança e modelo de ameaças. |
| 04 | [Watermark forense](04-watermark-forense.md) | Pipeline I (claim → watermark → entrega), Pipeline II (captura → recuperação → identificação), ledger e estados de decisão. |
| 05 | [Sistemas distribuídos](05-sistemas-distribuidos.md) | Conceitos de sistemas distribuídos aplicados, garantias e limites. |
| 06 | [Decisões arquiteturais](06-decisoes-arquiteturais.md) | ADRs com problema, alternativas, justificativa e consequências. |
| 07 | [Orquestração e operação](07-orquestracao-e-operacao.md) | Orquestração de infraestrutura (Compose) e de aplicação (controller), configuração, modos de autenticação, Supabase, execução. |
| 08 | [Gamificação](08-gamificacao.md) | Modo de gestão: ações, cenários, métricas e relação com a simulação real. |
| 09 | [Testes e resultados](09-testes-e-resultados.md) | Estratégia de testes, resultados observados, benchmarks de watermark e validações de execução. |
| 10 | [Limitações, lições e trabalhos futuros](10-limitacoes-e-trabalhos-futuros.md) | O que não está garantido, problemas conhecidos, lições aprendidas e próximos passos. |
| 11 | [Responsabilidades](11-responsabilidades.md) | Integrantes ligados a componentes, arquivos e tarefas concretas, com a evidência de cada um. |
| 12 | [Uso de IA](12-uso-de-ia.md) | Ferramentas, onde atuaram, como foram orientadas e avaliação do que funcionou, foi corrigido ou descartado. |
| 13 | [Padrões e conformidade](13-padroes-e-conformidade.md) | Padrões arquiteturais aplicados e checagem item a item contra a especificação do projeto final. |

Recursos complementares:

- [CDN-Sentinel_Entrega-III.pdf](CDN-Sentinel_Entrega-III.pdf) — documento consolidado da entrega final (atualização do PDF da Entrega II).
- [imagens/](imagens/) — capturas reais da interface, obtidas em execuções locais (06/12/2026 e 10/12/2026).
- [benchmarks/](benchmarks/) — resultados brutos (JSON) dos experimentos de watermark citados em 09.
- [desatualizado/](desatualizado/) — ⚠️ documentos de etapas anteriores, **já superados**; não descrevem a versão atual.
- [../apresentacao/](../apresentacao/) — slides, roteiros e perguntas para a apresentação final.

## Convenções

- **Implementado e validado**: existe no código e há teste automatizado ou execução observada que o exercita.
- **Implementado, validação parcial**: existe no código, mas só foi exercitado em parte (por exemplo, sem teste automatizado ou apenas em ambiente local).
- **Limitação**: comportamento conhecido que restringe o que o sistema garante.
- **Trabalho futuro**: não implementado.

Nomes de arquivos, classes, variáveis de ambiente e endpoints aparecem em `monoespaçado` e correspondem ao código desta versão.
