# 03 — Segurança

Este documento descreve os mecanismos de Segurança Computacional aplicados, o papel de cada primitiva criptográfica e o modelo de ameaças. A seção "Distinções" no final separa conceitos que costumam ser confundidos.

## 1. Mapa de primitivas: o que é cifrado, assinado, resumido ou referenciado

| Dado | Cifrado | Autenticado / assinado | Resumido (hash) | Referenciado | Onde |
|---|---|---|---|---|---|
| Corpo de mensagens POST controller → nó e nó → nó | AES-256-GCM (envelope `CDNENC1`, AAD = caminho HTTP) | Tag GCM; cabeçalhos HMAC-SHA256; gossip também com Ed25519 | SHA-256 do corpo entra no material do HMAC | `message_id` para deduplicação | `utils/crypto.py`, `utils/protocol.py`, `utils/node_identity.py` |
| Cabeçalhos de requisições internas (inclusive GET) | Não | HMAC-SHA256 sobre `timestamp.nonce.MÉTODO.caminho.sha256(corpo)` | — | Nonce (anti-replay) | `utils/protocol.py` |
| Resposta JSON de `/internal/stream` (mídia em base64 + token) | **Não** (só canal local) | Indiretamente: a requisição é autenticada | — | — | `node_app.py` |
| Claim `CDNWM4` (quem, qual sessão, qual nó, qual conteúdo, validade) | AES-256-GCM, nonce aleatório de 12 bytes, AAD `CDNWM4` | HMAC-SHA256 sobre `CDNWM4.kid.ciphertext` | — | `kid` identifica a chave | `watermark/claims.py` |
| Marcador visual no vídeo | Não (é público por construção) | Não diretamente: só vale se levar a um claim autêntico no ledger | **É** um hash: primeiros 48 bits de SHA-256(token) | Chave de busca no ledger | `watermark/claims.py`, `utils/qim_watermark.py` |
| Posição dos bits no vídeo | — | — | Permutação de blocos e inversões derivadas por SHA-256 do segredo visual | — | `utils/qim_watermark.py` |
| Claim armazenado no ledger | Token cifrado; claim canônico em claro no servidor | — | `claim_hash` = SHA-256 do JSON canônico | `(key_id, marker)` único | `services/watermark_registry.py` |
| Eventos da trilha forense | Não | HMAC-SHA256 encadeado (`payload_hash` inclui `previous_hash`) | — | `previous_hash` liga ao evento anterior | `services/watermark_registry.py` |
| Mídia vazada analisada | Não | — | SHA-256 do arquivo (`media_sha256`) | Vinculada ao registro do vazamento | `services/forensic_investigation_service.py` |
| Senhas de operador | Não armazenadas | — | PBKDF2-HMAC-SHA256, 310.000 iterações, sal de 16 bytes | — | `services/operator_auth_service.py` |
| Sessões de espectador | Não | HMAC-SHA256 sobre o payload codificado, validade de 60 s a 24 h | — | `session_id` | `services/viewer_session_service.py` |
| Identidade de chave do ledger | — | — | `key_id` = SHA-256 do segredo (nunca o segredo) | Separa cadeias por chave | `services/watermark_registry.py` |

## 2. Conceitos aplicados

Cada conceito segue o mesmo roteiro: o que é, que problema resolve, onde aparece, como foi implementado, por que, benefícios e limitações.

### 2.1 Cifragem autenticada (AEAD) com AES-256-GCM

- **O que é:** cifragem que garante, ao mesmo tempo, confidencialidade (ninguém lê sem a chave) e integridade/autenticidade (qualquer alteração invalida a tag).
- **Problema:** mensagens internas e claims não podem ser lidos nem alterados por quem observa ou intercepta o tráfego.
- **Onde:** envelope `CDNENC1` dos POST internos; claims `CDNWM4`.
- **Como:** `AESGCM` da biblioteca `cryptography`, nonce aleatório de 96 bits por mensagem, AAD vinculando o envelope ao caminho HTTP (impede reaproveitar um envelope válido em outro endpoint) ou ao rótulo de versão `CDNWM4`.
- **Por quê:** GCM é padrão, rápido e evita a composição manual "cifrar e depois MAC".
- **Benefícios:** um payload alterado é rejeitado antes de qualquer processamento; o claim não revela cliente nem sessão a quem não tem a chave.
- **Limitações:** a chave do envelope interno usa a derivação legada `SHA-256("CDN-Sentinel/internal\0" + segredo)`, e o mesmo segredo bruto é usado no HMAC dos cabeçalhos (separação de chaves incompleta no protocolo interno; o claim `CDNWM4` usa HKDF com separação correta). GET internos e a resposta de `/internal/stream` não são cifrados; isso é aceitável apenas porque o tráfego fica em `127.0.0.1`.

### 2.2 Autenticação de mensagens com HMAC-SHA256

- **O que é:** código de autenticação calculado com uma chave secreta compartilhada; prova que a mensagem veio de quem conhece a chave e não foi alterada.
- **Problema:** um processo qualquer na máquina não deve conseguir comandar um nó (configurar, bloquear, pedir mídia).
- **Onde:** cabeçalhos `X-CDN-Timestamp`, `X-CDN-Nonce`, `X-CDN-Signature` em toda chamada interna; assinatura externa do claim `CDNWM4`; cadeia de eventos; sessões de espectador.
- **Como:** `hmac.new(chave, material, sha256)`; verificação com `hmac.compare_digest` (tempo constante, sem vazamento por tempo de resposta).
- **Por quê:** barato, simples e suficiente quando as duas pontas são do mesmo domínio administrativo.
- **Benefícios:** rejeita mensagens forjadas ou adulteradas; no claim, a verificação HMAC acontece antes da decifragem, então lixo é descartado sem custo de AES.
- **Limitações:** chave simétrica: qualquer detentor pode gerar mensagens válidas, então HMAC não distingue *qual* nó enviou. Isso é tratado com Ed25519 (2.3).

### 2.3 Assinatura digital Ed25519 entre pares

- **O que é:** assinatura com par de chaves; só o dono da chave privada assina, qualquer um com a pública verifica.
- **Problema:** no gossip, um nó precisa saber que a mensagem veio de um par específico, e não apenas de "alguém com o segredo comum".
- **Onde:** cabeçalhos `X-CDN-Peer-Id` e `X-CDN-Peer-Signature` nas mensagens nó → nó.
- **Como:** o controller gera um par Ed25519 por nó, entrega a privada pela variável `CDN_NODE_PRIVATE_KEY` do processo e distribui as públicas no diretório de pares (`/internal/peers`). A assinatura cobre `{sender_id, path, encrypted_payload}`.
- **Por quê:** autenticação de origem por nó sem criar um segredo por par.
- **Benefícios:** um nó comprometido não consegue se passar por outro nas mensagens de gossip.
- **Limitações:** as chaves são efêmeras por simulação e distribuídas pelo próprio controller, que é a raiz de confiança; não há PKI nem revogação.

### 2.4 Proteção contra replay (nonce + janela de tempo)

- **O que é:** impedir que uma mensagem válida capturada seja reenviada depois.
- **Problema:** um `BLACKLIST_ALERT` ou uma ordem de configuração legítima, se repetida, poderia causar efeitos indevidos.
- **Onde:** `verify_headers` em `utils/protocol.py`, chamado pelos nós.
- **Como:** timestamp aceito numa janela de ±30 s e nonce registrado em cache; nonce repetido é recusado.
- **Benefícios:** reenvio fora da janela ou com nonce visto falha.
- **Limitações:** o cache de nonces é em memória por processo (reinício limpa o cache, mas a janela de 30 s limita o efeito); depende de relógios próximos, trivial aqui porque tudo roda na mesma máquina.

### 2.5 Funções de hash criptográfico (SHA-256)

- **O que é:** função unidirecional que gera um resumo de tamanho fixo; não tem chave e não protege sigilo.
- **Problema:** identificar algo de forma compacta e detectar alteração quando o resumo de referência é confiável.
- **Onde:** marcador visual (48 bits de SHA-256 do token), `claim_hash`, `media_sha256`, `key_id`, material do HMAC de cabeçalho, digest da blacklist de cada nó.
- **Por quê:** o marcador precisa ser curto para caber no vídeo; um hash do token é curto e não revela o claim.
- **Limitações:** 48 bits permitem colisões por acaso em volumes muito grandes (paradoxo do aniversário: probabilidade relevante perto de 2^24 ≈ 16,7 milhões de marcadores sob a mesma chave); o ledger impõe unicidade de `(key_id, marker)` e um marcador colidente seria rejeitado no registro.

### 2.6 Derivação e separação de chaves (HKDF) e rotação

- **O que é:** gerar chaves independentes a partir de um segredo mestre, uma por finalidade.
- **Onde:** `derive_key_hkdf` com `info` `CDN-Sentinel/CDNWM4/{kid}` (cifragem) e `CDN-Sentinel/CDNWM4/signing/{kid}` (HMAC) em `watermark/claims.py`.
- **Como:** HKDF-SHA256 com 32 bytes de saída; o `kid` entra no token e na derivação. `WatermarkService.rotate_key` ativa uma nova chave e mantém até 8 anteriores para verificar tokens antigos.
- **Benefícios:** comprometer uma chave derivada não revela a outra; rotação sem invalidar evidências passadas.
- **Limitações:** o segredo mestre vem de variável de ambiente; o padrão `local-development-secret` só é aceito no modo `local`. O modo `secure` exige pelo menos 32 caracteres.

### 2.7 Autenticação e autorização do operador

- **Autenticação** responde "quem é você?"; **autorização** responde "o que você pode fazer?". São etapas distintas.
- **Modo `local` (padrão):** o servidor escuta só em `127.0.0.1`. Se `CDN_CONTROL_TOKEN` estiver definido, rotas de controle e mutações exigem o cabeçalho `X-CDN-Control-Token` (comparado em tempo constante). Não há usuários.
- **Modo `secure`:**
  - autenticação: contas em `CDN_OPERATOR_ACCOUNTS` com hash PBKDF2 (mínimo 200.000 iterações aceito na leitura, 310.000 na geração; senha de pelo menos 16 caracteres), login limitado por taxa, cookie `HttpOnly; Secure; SameSite=Strict` de 15 min vinculado ao hash do User-Agent;
  - autorização por papel: `operator` (tudo), `investigator` (detectar, verificar, enviar investigações, ver vazamentos), `reviewer` (somente revisar investigações);
  - mutações exigem o cabeçalho `X-CDN-CSRF` com o token da sessão; operações caras têm limite de taxa por usuário.
- **Espectador:** com `CDN_REQUIRE_VIEWER_AUTH=1`, a mídia exige um bearer de sessão de visualização assinado com HMAC e vinculado a cliente, conteúdo e simulação. O teste E2E confirma que o bearer de um cliente não serve para outro.
- **Limitações:** contas são configuradas por variável de ambiente (sem cadastro); sessões ficam em memória.

### 2.8 Watermark forense como mecanismo de rastreabilidade

- **O que é:** marca imperceptível e única por entrega, inserida no conteúdo, que permite identificar a origem de uma cópia.
- **Problema:** depois de um vazamento, descobrir de qual entrega a cópia saiu.
- **Onde e como:** ver [04-watermark-forense.md](04-watermark-forense.md).
- **Por quê:** é o único mecanismo do projeto que sobrevive à saída do conteúdo do sistema (gravação, reencodificação).
- **Limitações:** não impede a cópia; pode ser destruído por transformações fortes (recorte, desfoque); a atribuição é ao **titular da sessão**, não necessariamente à pessoa que gravou.

### 2.9 Cadeia de custódia com encadeamento HMAC

- **O que é:** registro sequencial em que cada evento carrega um autenticador que inclui o autenticador do evento anterior; alterar ou remover um evento quebra a cadeia daí em diante.
- **Onde:** tabela `forensic_events`; `verify_forensic_events()`; a revisão humana (`review`) recusa prosseguir se a cadeia não verifica.
- **Como:** `payload_hash = HMAC(segredo, [tipo, watermark_id, previous_hash, payload canônico])`. Escritas são serializadas no processo do control plane (`_EVENT_APPEND_LOCK`).
- **Benefícios:** adulteração detectável por quem tem a chave.
- **Limitações:** não é imutável (quem tem a chave e acesso ao banco pode reescrever a cadeia inteira); o append remoto não é atômico entre processos diferentes. Uma cadeia já bifurcada por escritas concorrentes antigas continua inválida até ser limpa (ver [10](10-limitacoes-e-trabalhos-futuros.md)).

### 2.10 Contenção e resposta a incidentes (quarentena → blacklist)

- **O que é:** limitar o dano assim que há suspeita, antes do veredito, e só tornar a sanção permanente com evidência.
- **Onde:** `BlacklistService.quarantine` e `report`; nós recusam entrega a clientes em quarentena ou bloqueados.
- **Como:** quarentena com lease de 120 s (mínimo 30 s) e nó responsável; prova válida → blacklist permanente propagada; prova ausente após até 4 tentativas → quarentena liberada.
- **Limitações:** a quarentena atinge também um cliente honesto sob suspeita, durante a análise; no simulador a suspeita é gerada pela própria simulação (sorteio de clientes maliciosos).

### 2.11 Menor privilégio e defesa em profundidade

- Segredos (`CDN_SECRET_KEY`, `SUPABASE_SECRET_KEY`) só no backend; `.env` fora do Git e do contexto Docker; nada de chave em variáveis `VITE_*`.
- Supabase com RLS nas seis tabelas; permissões revogadas de `anon` e `authenticated`; acesso só por `service_role`.
- Contêiner backend como usuário sem privilégio (uid 10001); portas publicadas apenas em `127.0.0.1`.
- O token de prova nunca sai pela API pública: `/api/clients/{id}/stream` remove `watermark_token` e `/media` envia só o MP4 com `X-Watermark-Visual: embedded-in-video-frames`.
- Mensagens de erro de upload não expõem caminhos do servidor (teste de regressão em `tests/test_report_regressions.py`).

## 3. Fronteiras de confiança

```mermaid
flowchart LR
  subgraph untrusted["Não confiável"]
    pirate["Cópia vazada / upload externo"]
    browser["Navegador"]
  end
  subgraph host["Máquina do backend (confiável)"]
    cp["Control plane<br/>detém segredos mestres"]
    nodes["Nós CDN<br/>segredo comum + chave Ed25519 própria"]
    ledger[("Ledger")]
  end
  supa[("Supabase<br/>service_role")]
  browser -->|sessão/token, CSRF| cp
  pirate -->|bytes analisados sem confiança| cp
  cp <-->|HMAC + AES-GCM| nodes
  nodes <-->|HMAC + AES-GCM + Ed25519| nodes
  cp --> ledger
  nodes --> ledger
  cp -->|chave de servidor| supa
```

- Tudo que chega de fora (uploads, mídia vazada, parâmetros do navegador) é tratado como dado não confiável: a mídia é analisada pelos bytes, sem aceitar o cliente informado; o simulador trata a dica de cliente do vazamento como não confiável e só a usa para conferir vínculos depois que o claim foi validado.
- O control plane é a raiz de confiança: gera e distribui chaves dos nós e detém o segredo do watermark.

## 4. Modelo de ameaças

| # | Ameaça (STRIDE) | Cenário | Mitigação | Situação |
|---|---|---|---|---|
| T1 | Falsificação (S) | Processo local se passa pelo controller e manda um nó bloquear clientes. | HMAC nos cabeçalhos + envelope AES-GCM. | Implementado e testado. |
| T2 | Falsificação (S) | Nó comprometido envia gossip como se fosse outro nó. | Assinatura Ed25519 por nó. | Implementado e testado. |
| T3 | Adulteração (T) | Alteração de um alerta de blacklist em trânsito. | Tag GCM + HMAC; o nó revalida o token de prova da entrada (`_validate_entry`). | Implementado e testado. |
| T4 | Repúdio / replay (R) | Reenvio de uma mensagem antiga válida. | Nonce + janela de 30 s; deduplicação por `message_id`. | Implementado e testado. |
| T5 | Divulgação (I) | Cliente lê o token da própria entrega e descobre o formato da prova. | Token removido da API pública e dos cabeçalhos; vídeo carrega só o marcador. | Implementado e testado. |
| T6 | Falsificação de prova (S/T) | Pirata forja um marcador para incriminar outro cliente. | Marcador só vale se existir claim autêntico no ledger; claim verificado (HMAC → AES-GCM → campos → kid → validade); vínculos conferidos contra o registro do vazamento. Forjar um marcador válido exige conhecer o token de outra sessão. | Implementado; não há avaliação formal contra adversário adaptativo. |
| T7 | Evasão | Pirata reencoda, redimensiona, desfoca ou recorta para apagar a marca. | QIM3 com repetição, ECC SECDED e decodificação suave. | Parcial: sobrevive a reencodificação e ruído medidos; falha em recorte (0/4) e é fraco com desfoque. |
| T8 | Colusão | Vários assinantes combinam cópias para misturar marcas. | Experimento `watermark/anticollusion.py` (teste unitário). | Não coberto no pipeline principal. |
| T9 | Negação de serviço (D) | Envio de vídeos grandes para análise ou login por força bruta. | Limites de taxa no modo `secure`, limites de tamanho/duração na análise. | Parcial; o modo `local` confia no isolamento em `127.0.0.1`. |
| T10 | Elevação de privilégio (E) | Revisor tenta executar ações de operador. | Autorização por papel no modo `secure`. | Implementado e testado. |
| T11 | Adulteração da trilha | Alteração de eventos forenses no banco. | Encadeamento HMAC verificado antes da revisão. | Implementado; quem detém a chave pode reescrever a cadeia inteira. |
| T12 | Falso positivo | Cliente honesto acusado por ruído. | Limiares calibrados (0/128 falsos positivos em dois conjuntos), estados `CANDIDATE`/`INCONCLUSIVE` sem sanção, verificação de vínculos, revisão humana em uploads externos. | Implementado; o limite superior estatístico com 0/128 é de cerca de 2,3% (95%). |

## 5. Distinções

| Conceito A | Conceito B | Diferença no projeto |
|---|---|---|
| Criptografia (cifragem) | Hashing | AES-GCM esconde o claim e é reversível com a chave. SHA-256 gera o marcador e o `claim_hash`, não tem chave e não esconde nada; serve para identificar e comparar. |
| HMAC | Assinatura digital | HMAC usa segredo compartilhado (qualquer detentor pode gerar). Ed25519 usa chave privada exclusiva do nó (só ele assina; todos verificam). |
| Autenticação | Autorização | Login/cookie/token prova identidade; o papel (`operator`, `investigator`, `reviewer`) decide o que a identidade pode fazer. |
| Rastreabilidade | Prevenção de pirataria | O watermark não impede a gravação; ele permite descobrir a origem depois. |
| Identificar a sessão | Identificar a pessoa | O claim aponta o cliente/sessão que recebeu a entrega; não prova quem operou a gravação. |
| Quarentena | Blacklist | Quarentena é temporária, sob suspeita, com lease; blacklist é permanente e exige prova válida. |
