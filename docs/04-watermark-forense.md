# 04 — Watermark forense

O watermark forense liga uma cópia de vídeo à entrega que a originou. O projeto divide o processo em dois pipelines que usam os mesmos componentes:

- **Pipeline I — emissão:** claim → watermark → entrega.
- **Pipeline II — investigação:** captura → recuperação → identificação → resposta.

Há dois fluxos paralelos que não devem ser confundidos:

| Fluxo de mídia | Fluxo de metadados |
|---|---|
| Bytes de vídeo: original → quadros marcados → MP4 entregue → cópia vazada → quadros analisados. | Claim cifrado, marcador, registro no ledger, eventos da trilha forense, decisão. |
| Sai do sistema (chega ao cliente e pode chegar ao pirata). | **Nunca sai do backend.** O cliente não recebe o claim nem o token. |
| Carrega apenas 48 bits (o marcador). | Carrega a identidade completa (cliente, sessão, nó, conteúdo, validade). |

## Pipeline I — claim → watermark → entrega

```mermaid
flowchart LR
  req["Pedido do cliente<br/>GET /api/clients/{id}/media"] --> route["StreamService<br/>escolhe nó (distância + saúde + carga)"]
  route --> node["Nó CDN (node_app.py)"]
  node --> claim["1. Claim CDNWM4<br/>cliente, sessão, nó, conteúdo, validade, kid"]
  claim --> enc["2. AES-256-GCM (HKDF)<br/>+ HMAC-SHA256"]
  enc --> token["Token<br/>CDNWM4.kid.ciphertext.hmac"]
  token --> marker["3. Marcador = SHA-256(token)[:48 bits]"]
  token --> ledger[("4. Ledger<br/>marcador → token, claim, claim_hash")]
  marker --> ecc["5. Sincronismo (8 bits) + SECDED Hamming(55,48)"]
  ecc --> qim["6. QIM3 em blocos DCT 8×8<br/>posições permutadas pela chave"]
  qim --> mp4["7. MP4 H.264 marcado"]
  mp4 --> client["Cliente recebe só o vídeo<br/>X-Watermark-Visual: embedded-in-video-frames"]
  classDef meta fill:#2b2340,stroke:#a78bfa,color:#fff
  classDef media fill:#10303a,stroke:#22d3ee,color:#fff
  class claim,enc,token,ledger meta
  class marker,ecc,qim,mp4,client media
```

### 1. Claim `CDNWM4`

Campos (`watermark/claims.py`): `version`, `watermark_id`, `session_id`, `client_id`, `server_id`, `content_id`, `issued_at`, `valid_from`, `valid_until`, `algorithm_id` (`dct-qim-v3`), `key_id` (`kid`), `fingerprint_scheme` e `segment_range`.

### 2. Proteção do claim

1. O claim é serializado em JSON canônico (chaves ordenadas, sem espaços).
2. É cifrado com AES-256-GCM, nonce aleatório de 12 bytes e AAD `CDNWM4`. A chave é derivada por HKDF-SHA256 com `info = CDN-Sentinel/CDNWM4/{kid}`.
3. Uma segunda chave, derivada com `info = CDN-Sentinel/CDNWM4/signing/{kid}`, calcula HMAC-SHA256 sobre `CDNWM4.{kid}.{ciphertext}`.
4. Token resultante: `CDNWM4.<kid>.<base64url(nonce‖ciphertext‖tag)>.<hmac hex>`.

Tokens das versões anteriores (`CDNWM1` a `CDNWM3`) continuam legíveis para verificação de evidências antigas (`utils/security.py`).

### 3. Marcador visual

O vídeo não carrega o token (centenas de bytes), apenas um **marcador de 48 bits**: os 12 primeiros dígitos hexadecimais de SHA-256(token). O marcador funciona como chave de busca no ledger; sozinho não revela nada.

### 4. Registro no ledger

`WatermarkRegistry` grava, para cada entrega, o marcador, o token, o claim e `claim_hash` (SHA-256 do claim canônico). A combinação `(key_id, marker)` é única. O backend é Supabase quando configurado; caso contrário, SQLite em `data/runtime/watermark_registry.sqlite3` (ou o caminho de `CDN_WATERMARK_REGISTRY_PATH`). Os nós escrevem os claims diretamente no ledger compartilhado.

### 5. Codificação de canal

Os 48 bits recebem 8 bits de sincronismo e o código **SECDED Hamming(55,48)** (`watermark/ecc.py`): corrige 1 bit errado e detecta 2. Total: 63 bits embutidos.

### 6. Inserção QIM3 (`utils/qim_watermark.py`, `algorithm_id = dct-qim-v3`)

- Cada quadro é redimensionado para 640 px de largura para o cálculo e dividido em blocos 8×8 no domínio DCT.
- A ordem dos blocos e inversões de sinal são sorteadas por um gerador pseudoaleatório semeado pela chave visual (SHA-256 do segredo); sem a chave, não se sabe onde estão os bits.
- Cada bit é gravado por **QIM (Quantization Index Modulation)** na diferença entre os coeficientes (1,2) e (2,1), com passo `QIM3_STEP = 28`.
- Uma máscara perceptual pula blocos lisos, muito escuros, muito claros ou com bordas fortes, onde a marca seria visível ou instável.
- Cada bit é repetido em pelo menos 8 blocos.

### 7. Codificação e entrega

Na simulação, o nó usa um trecho de 2 s a 12 quadros/s (`CDN_SIMULATION_CLIP_SECONDS = 2`), codificado em H.264 (`libx264`, preset `ultrafast`, CRF 30), e mantém o resultado em cache em `data/runtime/watermarked`. A API pública:

- `GET /api/clients/{id}/stream` devolve o JSON da entrega **sem** `watermark_token`;
- `GET /api/clients/{id}/media` devolve o MP4 com o cabeçalho `X-Watermark-Visual: embedded-in-video-frames` e sem `X-Watermark-Token`.

Duas sessões diferentes recebem bytes diferentes do mesmo conteúdo (verificado no teste E2E).

## Pipeline II — captura → recuperação → identificação → resposta

```mermaid
flowchart TB
  leak["Cópia vazada<br/>(simulada pelo LeakService ou enviada pelo operador)"] --> q["Quarentena temporária<br/>TEMPORARY_BLACKLIST_ALERT para todos os nós<br/>lease 120 s"]
  q --> det["Detecção cega QIM3<br/>sem original, sem suspeito informado<br/>agrega bits de vários quadros"]
  det --> sync{"Sincronismo ≥ 5/8?"}
  sync -- não --> nf["NOT_FOUND"]
  sync -- sim --> q2["Quarentena temporária do possível cliente"]
  q2 --> strong{"Sincronismo ≥ 7, correlação ≥ 0,15<br/>e ECC decodifica?"}
  strong -- não --> inc["INCONCLUSIVE"]
  strong -- sim --> look["Busca exata do marcador no ledger"]
  look -- ausente --> cand["CANDIDATE<br/>(sinal sem claim)"]
  look -- encontrado --> ver["Verifica o claim<br/>HMAC → AES-GCM → campos → kid → validade"]
  ver -- falha --> err["ERROR / rejeitado"]
  ver -- ok --> bind["Confere vínculos<br/>SHA-256 da mídia, cliente, nó, conteúdo,<br/>watermark_id, algoritmo"]
  bind -- divergente --> rb["REJECTED_BINDING<br/>libera quarentena"]
  bind -- ok --> valid["VALIDADO PELO ALGORITMO"]
  valid --> bl["BlacklistService.report(token)<br/>blacklist permanente + gossip BLACKLIST_ALERT"]
  inc --> retry{"Tentativas < 4?"}
  nf --> retry
  cand --> retry
  retry -- sim --> det
  retry -- não --> rel["Libera a quarentena"]
  classDef ok fill:#123b2a,stroke:#4ade80,color:#fff
  classDef bad fill:#3b1220,stroke:#fb7185,color:#fff
  classDef warn fill:#3b2f12,stroke:#facc15,color:#fff
  class valid,bl ok
  class nf,err,rb,rel bad
  class inc,cand,retry warn
```

### Origem dos vazamentos

- **Simulados:** `LeakService` simula a publicação externa de uma entrega capturada sem classificar previamente o cliente: pede ao nó uma entrega real marcada com a flag `forensic_capture` (excluída das métricas de SLO), salva o arquivo em `data/runtime/leaks/leak-*.mp4` e registra o vazamento com `media_sha256`, nó de origem, conteúdo, `watermark_id` e algoritmo. O monitor inspeciona a mídia e inicia a quarentena temporária apenas ao identificar um possível vínculo de watermark. As plataformas de destino são nomes fictícios (`MirrorFlix`, `StreamBox`, `Torrent Index`).
- **Externos:** o operador envia um arquivo em `POST /api/monitor/investigations` (multipart, campo `file`). O arquivo é analisado pelos bytes; nenhum cliente esperado é informado.

### Recuperação

- **Monitor da simulação** (`MonitorService`): um monitor por nó; o monitor do nó responsável pela quarentena é acordado assim que o vazamento é publicado. A detecção usa até 6 quadros com intervalo de 0,5 s e decodificação suave.
- **Uploads externos** (`investigate_video`): até 24 quadros amostrados a cada 2 s (`FORENSIC_SAMPLE_INTERVAL_SECONDS`), com seleção automática do algoritmo de detecção.
- **Laboratório de watermark**: se a primeira passada não chega a `VALID`, uma segunda usa até 16 quadros com intervalo de 0,25 s, decodificação suave e um limiar menor que só é aceito se o marcador recuperado existir **exatamente** no ledger (`recovery_gate = weak-signal-exact-ledger`).
- **Decodificação suave (Chase):** quando a decodificação direta falha, testa combinações dos 8 bits menos confiáveis, com margem mínima de 0,08.

### Identificação

O marcador recuperado é procurado no ledger (`claim_for_marker`). O claim encontrado é verificado na ordem HMAC → decifragem AES-GCM → validação dos campos → `kid` → janela de validade. Só então o sistema conhece cliente, sessão, nó e conteúdo.

No fluxo simulado, o monitor ainda confere se o claim bate com o registro do vazamento (cliente, nó, `watermark_id`, algoritmo, SHA-256 da mídia). Divergência resulta em `REJECTED_BINDING` e liberação da quarentena.

Uploads externos passam também por **correspondência de conteúdo** (`watermark/content_match.py`): a cópia é comparada com o ativo do catálogo indicado pelo claim (`MATCH`/`MISMATCH`).

### Resposta

| Situação | Ação |
|---|---|
| Vazamento simulado com prova válida | `BlacklistService.report(token)`: verifica o token, cria `BlacklistEntry`, desativa o cliente, envia `POST /internal/blacklist` ao nó detector, que propaga por gossip (até 8 saltos, fan-out com até 4 threads, fila de nova tentativa a cada 1 s). Cada nó revalida a prova (`_validate_entry`) e deduplica por `message_id`. |
| Upload externo com prova válida | `PENDING_REVIEW`. **Não** bloqueia automaticamente. Um revisor registra `ACCEPT`, `REJECT` ou `INCONCLUSIVE`; a revisão exige que a trilha de eventos verifique e não altera a blacklist (`administrative_action = NO_AUTOMATIC_BLACKLIST`). |
| `INCONCLUSIVE`, `CANDIDATE`, `NOT_FOUND`, `ERROR` | Nova tentativa com espera exponencial (base `forensic_retry_base_seconds = 1,5 s`), renovando a quarentena, até `forensic_max_attempts = 4`. Esgotadas as tentativas, a quarentena é liberada. |
| Nó responsável pela análise cai | `maintain_quarantines` reatribui o lease a outro nó ou o deixa expirar. |

## Cenários de sucesso, falha e impossibilidade

| Cenário | Resultado esperado | Evidência |
|---|---|---|
| Cópia reencodada (H.264 CRF 23–28) | Identificação correta. | Benchmark: CRF 23 em 4/4 clipes e CRF 28 em 3/4; teste E2E com CRF 24. |
| Redução para 75% | Identificação na maioria dos casos. | 3/4 clipes. |
| Ruído leve, conversão para tons de cinza | Identificação. | 4/4 clipes em cada. |
| Redução para 50%, desfoque leve, cadeia redimensiona+desfoca+reencoda | Geralmente falha → `INCONCLUSIVE`/`NOT_FOUND`, sem acusação. | 1/4 clipes em cada. |
| Recorte (crop moderado) | **Impossível** com o algoritmo atual: a grade de blocos e a permutação perdem o alinhamento. | 0/4 clipes nos três algoritmos avaliados. |
| Vídeo sem marca | Nenhuma atribuição. | 0/128 candidatos em dois conjuntos de calibração; controle sem marca no laboratório não gerou atribuição. |
| Marcador sem claim no ledger (ex.: ledger de outra instância ou chave diferente) | `CANDIDATE`, sem identidade. | Fluxo de decisão. |
| Claim adulterado | Rejeitado na verificação HMAC. | `tests/test_forensic_claims.py`, `tests/test_watermark_security.py`. |
| Colusão de várias cópias | Não tratado no pipeline principal. | Apenas experimento unitário. |

## Exemplo observado

Execução local de 06/12/2026, 12 nós e 80 clientes, semente 2026: uma cópia capturada pela simulação foi reencodada em H.264 CRF 24 sem áudio e sem metadados, e enviada a `POST /api/monitor/investigations`. Resultado em cerca de 3,7 s: `PENDING_REVIEW`, estado `VALID`, associação `AUTHENTICATED_SESSION`, correspondência de conteúdo `MATCH`, claim apontando `client-0027` e o nó emissor `cdn-04`. A revisão `ACCEPT` foi registrada sem alterar a blacklist; esse cliente já havia sido bloqueado pelo pipeline automático.

![Investigação de upload](imagens/investigacao-upload.png)

O Laboratório de watermark mostra as mesmas etapas de forma didática (claim, envelope, inserção, extração, claim recuperado):

![Claim no laboratório](imagens/studio-claim.png)
![Claim recuperado](imagens/studio-claim-recuperado.png)

## Garantias e não garantias

- **Garante:** sem a chave, não se forja um claim válido; o cliente não recebe a prova; um marcador recuperado só gera identidade se existir no ledger e o claim verificar; sinais fracos não geram sanção.
- **Não garante:** resistência a recorte, desfoque forte ou colusão; identificação da pessoa por trás da sessão; valor jurídico; imutabilidade do ledger perante quem detém a chave e o banco.
