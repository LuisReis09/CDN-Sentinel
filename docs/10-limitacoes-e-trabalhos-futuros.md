# 10 — Limitações, lições aprendidas e trabalhos futuros

## Limitações conhecidas

### Arquitetura e sistemas distribuídos

| Limitação | Consequência | Mitigação atual |
|---|---|---|
| O control plane é ponto único de falha. | Sem ele, não há roteamento, monitoramento, decisão forense nem painel. | Nenhuma além do reinício; nós continuam respondendo, mas ninguém os coordena. |
| Todos os processos rodam na mesma máquina. | Latência geográfica e partições de rede são modeladas, não reais. | Injeção de latência e perda por nó. |
| Sem consenso entre nós; o controller é a autoridade da blacklist. | Consistência eventual; um nó pode ficar temporariamente divergente. | Gossip com nova tentativa e reconciliação; digest por nó exibido no painel. |
| Processos de nó não são restaurados após reinício do backend. | É preciso iniciar nova simulação; o histórico permanece. | Checkpoint e histórico persistidos. |
| Nós e clientes acima de 64 e 32 são virtuais. | Métricas de escala não são medições de desempenho. | Separação explícita entre demanda virtual e tráfego HTTP observado. |
| Cada entrega gera uma mídia marcada nova, de forma síncrona. | No teste de carga, a vazão estabilizou em ~3,7 req/s e a latência passou a crescer com a fila; mais nós na mesma máquina não aumentaram a vazão ([09 § 3.7](09-testes-e-resultados.md#37-teste-de-carga-do-caminho-de-entrega)). | Fila e recusa `429` por nó, failover e `503` rápido quando todos saturam; variantes HLS A/B pré-marcadas existem como alternativa. |
| Buffer de 500 eventos. | Execuções longas perdem eventos antigos no painel ao vivo. | Histórico arquivado; varreduras vazias não ocupam o buffer. |

### Segurança

| Limitação | Consequência | Situação |
|---|---|---|
| Envelope interno usa derivação de chave legada (SHA-256) e o mesmo segredo bruto no HMAC dos cabeçalhos. | Separação de chaves incompleta no protocolo interno. | O claim `CDNWM4` usa HKDF com chaves separadas. |
| GET internos e a resposta de `/internal/stream` não são cifrados. | Um observador do loopback veria a mídia e o token. | Aceitável apenas porque o tráfego é local. |
| Chaves Ed25519 efêmeras distribuídas pelo próprio controller. | Sem PKI nem revogação. | Escopo de laboratório. |
| Modo `local` sem usuários. | Qualquer processo da máquina pode usar a API. | Bind em `127.0.0.1` e token de controle opcional. |
| A cadeia de eventos é verificável, não imutável. | Quem tem a chave e o banco pode reescrever a cadeia inteira. | Ver trabalhos futuros (ancoragem externa). |
| Append remoto não atômico entre processos. | Dois backends gravando no mesmo Supabase com a mesma chave podem bifurcar a cadeia. | Escrita serializada dentro de um processo. |
| **Cadeia remota existente bifurcada.** No projeto Supabase usado no desenvolvimento, a cadeia de eventos da chave padrão já contém bifurcações gravadas antes da correção (125 em 547 eventos na verificação de 06/12/2026). | `review` nessa base falha com "integridade da trilha forense inválida". | Limpar `cdn_forensic_events` da chave afetada ou usar novo `CDN_SECRET_KEY`. |

### Watermark forense

| Limitação | Evidência |
|---|---|
| Recorte destrói a marca. | 0/4 clipes nos três algoritmos avaliados. |
| Desfoque e redução forte são pouco tolerados. | 1/4 clipes (desfoque leve, redução para 50%, cadeia combinada). |
| Avaliação de robustez em conjunto pequeno (4 clipes de 2 s). | `benchmarks/refinement-2s-4clips.json`. |
| Limite superior de falso positivo ainda alto do ponto de vista estatístico (~2,3% a 95% com 0/128). | Calibrações versionadas. |
| Marcador de 48 bits: colisões ficam prováveis perto de ~16,7 milhões de entregas por chave. | Análise do paradoxo do aniversário; unicidade imposta pelo ledger. |
| Atribui a sessão, não a pessoa; não tem valor jurídico. | Projeto do claim. |
| Colusão não tratada no pipeline principal. | Só existe experimento unitário (`watermark/anticollusion.py`). |
| Sem o ledger, a cópia não é atribuível. | Estado `CANDIDATE`. |

### Interface

Situação dos achados do [relatório de testes da interface](desatualizado/relatorio-testes-frontend-2026-12-06/RELATORIO.md):

| Achado | Situação |
|---|---|
| C1 — reconciliação apagava a blacklist dos nós | Corrigido; teste de regressão. |
| C2 — "Retomar" congelava o tráfego | Corrigido; teste de regressão. |
| C3 — cópia do estado inteiro a cada evento | Corrigido (checkpoint só quando necessário, resumo de clientes sem histórico); testes de regressão. |
| C4 — páginas de segurança e de rede ocultas | Não adotado: `SecurityPage.tsx` e `NetworkLabPage.tsx` continuam fora do menu; a investigação de uploads é feita pela API. |
| A5 — alertas da gestão não exibidos | Corrigido (faixa de alertas). |
| A6 — objetivo da partida nunca avaliado | Corrigido; teste de regressão. |
| A8 — prévia de custo divergente | Corrigido (prévia calculada no backend); teste. |
| A9 — reajustes de preço enfileirados | Corrigido (pendente bloqueia nova submissão); teste. |
| A11 — histórico sem dados econômicos | Corrigido; teste. |
| A13 — erro de upload expunha caminho do servidor | Corrigido; teste. |
| A14 — sem tela de login no modo `secure` | Corrigido (`AuthGate`); não exercitado manualmente nesta rodada. |
| Demais itens médios e baixos | Não reavaliados individualmente nesta rodada. |

Outros pontos da interface: o bundle do frontend tem ~884 kB (aviso do Vite); parte dos rótulos técnicos permanece em inglês.

## Lições aprendidas

1. **Rastrear é um problema de canal, não só de criptografia.** A Entrega II previa um watermark HMAC simples. Na versão final, a prova (claim cifrado no ledger) foi separada do identificador gravado no vídeo (48 bits com ECC). O vídeo carrega poucos bits, e é isso que permite recuperar a marca de cópias reencodadas.
2. **Medir antes de escolher o algoritmo.** O benchmark descartou QIM2 e espalhamento adaptativo em favor do QIM3 (21/36 ataques contra 12/36 e 13/36). A intuição inicial não apontava esse resultado.
3. **Vários processos não garantem tolerância a falhas.** Os nós toleram falhas entre si, mas o control plane continua sendo ponto único de falha. Documentar esse limite foi mais útil do que escondê-lo.
4. **Concorrência aparece só sob carga real.** A bifurcação da cadeia forense só surgiu com investigações simultâneas contra o banco remoto. Um teste com 8 threads passou a reproduzi-la.
5. **O ambiente muda o comportamento.** Um teste passava no host e falhava no contêiner porque o dataset montado no Docker Desktop deixava a varredura de arquivos lenta. Rodar a suíte nos dois ambientes encontrou o defeito.
6. **Evidência não basta para punir automaticamente.** Vazamentos detectados pelo próprio monitor geram blacklist; uploads de origem desconhecida vão para revisão humana. Separar os dois casos evitou sanções sem contexto.
7. **Documentação envelhece rápido.** Afirmações que pareciam corretas, como a reconciliação periódica ou o limite de 100.000 clientes, estavam erradas quando conferidas no código. Toda afirmação da documentação vigente foi rechecada contra o código ou contra uma execução.

## Trabalhos futuros

1. **Alta disponibilidade do control plane:** réplica ativa-passiva com eleição de líder, ou mover decisões de blacklist para um protocolo de consenso entre nós.
2. **Protocolo interno:** derivar chaves com HKDF por finalidade, cifrar respostas e GETs, adotar mTLS quando os nós estiverem em máquinas diferentes.
3. **Ledger imutável de fato:** append atômico no banco (função SQL com trava ou sequência), assinatura dos eventos com chave assimétrica e ancoragem periódica do último hash em um serviço externo.
4. **Robustez do watermark:** sincronização geométrica (marcas de referência) para resistir a recorte e escala; avaliação cega com dezenas de vídeos e ataques combinados; calibração com milhares de negativos.
5. **Anti-colusão:** códigos de impressão digital colusão-resistentes (por exemplo, Tardos) no lugar do marcador simples.
6. **Distribuição real:** um contêiner ou máquina por nó, com latência de rede real.
7. **Integração do catálogo de vídeos em banco** (trabalho iniciado no ramo `video-database`, ainda não integrado ao `main`).
8. **Interface:** incluir o laboratório de rede no menu, dividir o bundle e uniformizar o idioma dos rótulos.
