# 01 — Visão geral e requisitos

## Contexto

Plataformas de vídeo entregam o mesmo conteúdo a milhares de assinantes por meio de redes de distribuição de conteúdo (CDNs): servidores espalhados geograficamente que aproximam a mídia do usuário, reduzem latência e dividem a carga. Qualquer assinante autorizado, porém, pode gravar o que assiste e republicar o material em um site pirata. Neste projeto o site pirata usado como exemplo narrativo é o fictício **FakeFlix.com**; na simulação, as plataformas de republicação recebem os nomes também fictícios `MirrorFlix`, `StreamBox` e `Torrent Index`.

## Motivação e problema

Controles de acesso (login, sessão, DRM) decidem **quem pode assistir**. Eles não respondem a outra pergunta: **depois que o conteúdo vazou, de qual entrega ele saiu?** Um vídeo gravado da tela já passou por todos os controles de acesso legitimamente.

O CDN-Sentinel trata desse segundo problema. A distinção é central para o projeto:

| Prevenir pirataria | Rastrear a origem de um vazamento |
|---|---|
| Impede ou dificulta a cópia (DRM, criptografia de transporte, bloqueio de captura). | Aceita que a cópia pode acontecer e permite descobrir de qual entrega ela veio. |
| Atua antes do vazamento. | Atua depois do vazamento. |
| Falha silenciosamente quando contornada (ex.: gravação de tela). | Continua útil quando a prevenção falha, desde que a marca sobreviva às transformações. |
| **Não é o foco deste projeto.** | **É o foco deste projeto.** |

A solução adotada é o **watermark forense**: cada entrega recebe, dentro dos próprios quadros do vídeo, uma marca invisível e diferente por sessão. Se uma cópia aparecer em um site pirata, a marca é extraída, consultada em um registro autenticado (ledger) e associada à sessão, ao cliente e ao nó que fez a entrega. O cliente identificado é então bloqueado em todos os nós da CDN.

## Objetivos

1. Simular uma CDN de vídeo distribuída, com nós HTTP independentes, roteamento por proximidade e carga, failover e observabilidade.
2. Emitir, para cada entrega, uma prova de origem autenticada (claim `CDNWM4`) e embutir no vídeo um marcador visual vinculado a ela.
3. Recuperar o marcador a partir de uma cópia vazada, sem o vídeo original e sem saber de antemão qual cliente é suspeito, e validar a prova criptograficamente.
4. Responder ao vazamento de forma coordenada: quarentena temporária enquanto a análise ocorre, blacklist permanente propagada entre os nós quando há prova válida e liberação quando não há.
5. Registrar a investigação em uma trilha de custódia verificável (cadeia HMAC de eventos).
6. Oferecer um modo de gestão (gamificação) para experimentar decisões de capacidade, cache, balanceamento e preço sobre a mesma simulação.
7. Documentar os conceitos de Segurança Computacional e de Sistemas Distribuídos efetivamente aplicados, com suas limitações.

## Escopo

**Dentro do escopo**

- Até 500 servidores e 5.000 clientes por simulação (`MAX_SERVERS` e `MAX_CLIENTS` em `config.py`). Até 64 servidores rodam como processos HTTP reais (`CDN_REAL_NODE_LIMIT`); os demais são virtuais, com métricas modeladas.
- Entrega de vídeo MP4 real, marcada por quadro, via nós HTTP locais.
- Investigação de vazamentos simulados (gerados pela própria simulação) e de arquivos enviados pelo operador.
- Persistência de checkpoints, histórico e ledger forense em Supabase (PostgreSQL), com SQLite como contingência local para o ledger.
- Console web (React) para operação, investigação, laboratório de watermark e histórico.

**Fora do escopo**

- Prevenção de cópia (DRM, bloqueio de captura de tela).
- Distribuição geográfica real: todos os processos rodam na mesma máquina; coordenadas, distâncias e latências geográficas são modeladas.
- Valor jurídico da evidência: o sistema produz indícios técnicos para revisão humana, não prova legal.
- Resistência a todos os ataques de remoção de marca (ver [09](09-testes-e-resultados.md) e [10](10-limitacoes-e-trabalhos-futuros.md)).
- Custos e demanda comerciais reais: o modelo econômico é didático.

## Requisitos funcionais

| ID | Requisito | Situação |
|---|---|---|
| RF01 | Inicializar uma simulação com N servidores, M clientes, probabilidade de cliente malicioso, semente e intervalo de tick. | Implementado e validado (testes e execução). |
| RF02 | Selecionar o nó de entrega por proximidade, saúde e carga, com políticas configuráveis. | Implementado e validado. |
| RF03 | Desviar a entrega para outro nó quando o escolhido falha, está saturado ou recusa o cliente. | Implementado e validado (falha injetada observada em 2,03 s). |
| RF04 | Marcar cada entrega com um claim autenticado e um marcador visual por sessão. | Implementado e validado. |
| RF05 | Não expor o token de prova ao cliente na API pública nem nos cabeçalhos da mídia. | Implementado e validado (testes E2E). |
| RF06 | Detectar o marcador em uma cópia reencodada, sem o original. | Implementado e validado para as transformações medidas; não para recorte (crop). |
| RF07 | Colocar o suspeito em quarentena temporária distribuída durante a análise. | Implementado e validado. |
| RF08 | Propagar blacklist permanente a todos os nós quando a prova é válida; liberar a quarentena quando não é. | Implementado e validado. |
| RF09 | Registrar a investigação em trilha de eventos encadeada e verificável. | Implementado e validado. |
| RF10 | Permitir revisão humana (aceitar, rejeitar, inconclusiva) de investigações de arquivos externos. | Implementado e validado (API e interface). |
| RF11 | Injetar falhas (nó offline, latência extra, perda de pacotes) e observar o efeito. | Implementado e validado. |
| RF12 | Simular decisões de gestão com custo, prazo e efeito sobre métricas reais da simulação. | Implementado e validado. |
| RF13 | Arquivar cada execução encerrada com topologia, séries temporais e, na gamificação, o resultado econômico. | Implementado e validado. |

## Requisitos não funcionais

| ID | Requisito | Como é atendido |
|---|---|---|
| RNF01 | Confidencialidade e integridade das mensagens internas. | Assinatura HMAC-SHA256 de cabeçalhos, envelope AES-256-GCM no corpo de mensagens de controle, assinatura Ed25519 entre pares. |
| RNF02 | Resistência a replay em mensagens internas. | Timestamp com janela de 30 s e cache de nonces por nó. |
| RNF03 | Prova de origem não forjável sem a chave. | Claim cifrado com AES-256-GCM e autenticado com HMAC-SHA256, chaves derivadas por HKDF. |
| RNF04 | Não atribuir sem evidência suficiente. | Estados `NOT_FOUND`, `INCONCLUSIVE` e `CANDIDATE` não geram blacklist; vínculos com o registro do vazamento são conferidos. |
| RNF05 | Disponibilidade da entrega diante da falha de um nó. | Failover determinístico para o próximo candidato. |
| RNF06 | Escalabilidade da demonstração sem milhares de processos. | Nós e clientes acima dos limites de processo são virtuais. |
| RNF07 | Observabilidade. | Eventos com `trace_id`/`request_id`, métricas p50/p95/p99, SSE para o painel, histórico arquivado. |
| RNF08 | Segredos fora do frontend e do repositório. | Chaves só no backend (`.env` ignorado pelo Git e pelo Docker); RLS no Supabase restrito a `service_role`. |
| RNF09 | Reprodutibilidade. | Semente configurável para topologia, seleção de maliciosos e cenários. |
