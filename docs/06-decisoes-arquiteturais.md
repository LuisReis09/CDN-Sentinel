# 06 — Decisões arquiteturais (ADRs)

Cada registro segue a mesma estrutura: contexto/problema, decisão, alternativas, justificativa, benefícios, desvantagens e impactos. Todas as decisões estão em vigor na versão atual.

| ADR | Decisão |
|---|---|
| [ADR-01](#adr-01--control-plane-central-com-nós-em-processos-http-independentes) | Control plane central com nós em processos HTTP independentes |
| [ADR-02](#adr-02--grafo-hierárquico-de-pares-em-vez-de-malha-completa) | Grafo hierárquico de pares em vez de malha completa |
| [ADR-03](#adr-03--protocolo-interno-em-camadas-hmac--aes-gcm--ed25519) | Protocolo interno em camadas: HMAC + AES-GCM + Ed25519 |
| [ADR-04](#adr-04--marcador-curto-no-vídeo-e-claim-completo-no-ledger) | Marcador curto no vídeo e claim completo no ledger |
| [ADR-05](#adr-05--qim-em-blocos-dct-com-ecc-qim3) | QIM em blocos DCT com ECC (QIM3) |
| [ADR-06](#adr-06--quarentena-temporária-antes-do-veredito) | Quarentena temporária antes do veredito |
| [ADR-07](#adr-07--sanção-automática-só-para-vazamentos-simulados-revisão-humana-para-uploads) | Sanção automática só para vazamentos simulados; revisão humana para uploads |
| [ADR-08](#adr-08--supabase-como-persistência-durável-com-sqlite-de-contingência) | Supabase como persistência durável, SQLite de contingência |
| [ADR-09](#adr-09--nós-e-clientes-virtuais-acima-dos-limites-de-processo) | Nós e clientes virtuais acima dos limites de processo |
| [ADR-10](#adr-10--gamificação-sobre-a-simulação-real) | Gamificação sobre a simulação real |
| [ADR-11](#adr-11--dois-modos-de-autenticação-local-e-secure) | Dois modos de autenticação: `local` e `secure` |
| [ADR-12](#adr-12--docker-compose-para-infraestrutura-controller-para-a-aplicação) | Docker Compose para infraestrutura, controller para a aplicação |

---

## ADR-01 — Control plane central com nós em processos HTTP independentes

- **Problema:** demonstrar comunicação, falha parcial e propagação em uma CDN sem dispor de várias máquinas.
- **Decisão:** um processo Flask central (control plane) cria um processo `node_app.py` por nó, cada um com porta e estado próprios, e conversa com eles por HTTP.
- **Alternativas:** (a) tudo em um processo, com nós como objetos — sem falha real; (b) um contêiner por nó com Kubernetes ou Compose — realista, mas pesado demais para dezenas de nós em um notebook; (c) atores assíncronos em um processo — sem isolamento de memória.
- **Justificativa:** processos dão isolamento real de memória e falha com custo baixo e sem infraestrutura externa.
- **Benefícios:** falhas injetadas são reais (processo offline, latência, perda); mensagens passam pela rede local.
- **Desvantagens:** o control plane concentra coordenação e é ponto único de falha; tudo compartilha a mesma máquina.
- **Impactos:** a documentação distingue explicitamente "tolerância a falhas de nós" de "tolerância a falhas do sistema".

## ADR-02 — Grafo hierárquico de pares em vez de malha completa

- **Problema:** com malha completa, o gossip cresce com N² mensagens.
- **Decisão:** origem ligada a todas as regionais; cada edge ligado às duas regionais mais próximas.
- **Alternativas:** malha completa; anel; árvore pura (um pai por edge).
- **Justificativa:** reproduz a hierarquia de CDNs; dois pais por edge evitam isolamento com uma falha.
- **Benefícios:** número de arestas linear; propagação em poucos saltos (limite de 8).
- **Desvantagens:** a origem é central para o gossip entre regiões.
- **Impactos:** durante uma partição, as mensagens ficam na fila de nova tentativa dos nós remetentes e são entregues quando o caminho volta; a reconciliação pelo controller acontece só na inicialização, na troca de cenário e na adição de nó.

## ADR-03 — Protocolo interno em camadas: HMAC + AES-GCM + Ed25519

- **Problema:** qualquer processo da máquina poderia enviar comandos aos nós; mensagens podem ser alteradas, repetidas ou atribuídas ao nó errado.
- **Decisão:** cabeçalhos HMAC-SHA256 com timestamp e nonce em toda chamada; corpo POST em envelope AES-256-GCM com AAD = caminho; gossip assinado com Ed25519 por nó.
- **Alternativas:** mTLS entre processos (exige PKI e certificados); apenas HMAC (não distingue o nó remetente); apenas TLS (protege o canal, mas não a mensagem repassada por vários saltos).
- **Justificativa:** proteção no nível da mensagem continua válida quando ela é repassada no gossip; Ed25519 dá identidade por nó sem um segredo por par.
- **Benefícios:** rejeição de forjamento, adulteração e replay; testes cobrem cada caso.
- **Desvantagens:** custo de cifrar/assinar por mensagem; o envelope interno usa derivação de chave legada e o mesmo segredo serve ao HMAC (separação incompleta); GET internos e a resposta de mídia não são cifrados.
- **Impactos:** troca para HKDF e cifragem das respostas é trabalho futuro.

## ADR-04 — Marcador curto no vídeo e claim completo no ledger

- **Problema:** o claim completo (cliente, sessão, nó, conteúdo, validade) tem centenas de bytes; o vídeo comporta poucas dezenas de bits com robustez.
- **Decisão:** embutir apenas 48 bits (prefixo de SHA-256 do token) e guardar o token/claim no ledger, indexado pelo marcador.
- **Alternativas:** embutir o token inteiro (inviável em robustez); embutir um ID sequencial (previsível e forjável); embutir o claim em metadados do contêiner (removido por qualquer reencodificação); enviar o token em cabeçalho HTTP (expõe a prova ao cliente).
- **Justificativa:** o marcador é curto, imprevisível e inútil sem o ledger e a chave.
- **Benefícios:** o cliente nunca recebe a prova; o claim pode ter quantos campos forem necessários.
- **Desvantagens:** depende da disponibilidade e integridade do ledger; 48 bits limitam o número de entregas antes de colisões se tornarem prováveis (~16,7 milhões por chave).
- **Impactos:** o ledger impõe unicidade de `(key_id, marker)`; a perda do ledger torna cópias não atribuíveis (`CANDIDATE`).

## ADR-05 — QIM em blocos DCT com ECC (QIM3)

- **Problema:** a marca precisa ser imperceptível, recuperável sem o original e sobreviver a reencodificação.
- **Decisão:** QIM na diferença de dois coeficientes DCT de média frequência, blocos permutados pela chave, máscara perceptual, repetição ≥ 8 por bit, SECDED Hamming(55,48) e detecção cega com decodificação suave.
- **Alternativas avaliadas no mesmo benchmark:** QIM2 (versão anterior) e espalhamento espectral adaptativo.
- **Justificativa:** na avaliação com 4 clipes de 2 s, QIM3 recuperou 4/4 clipes limpos e 21/36 ataques, contra 3/4 e 12/36 (QIM2) e 2/4 e 13/36 (espalhamento), com PSNR médio de 38,3 dB.
- **Benefícios:** detecção sem vídeo original nem suspeito; 0/128 falsos positivos em duas calibrações.
- **Desvantagens:** falha com recorte (0/4) e é fraco com desfoque; o conjunto avaliado é pequeno.
- **Impactos:** resultados fracos não geram sanção (estados `CANDIDATE`/`INCONCLUSIVE`).

## ADR-06 — Quarentena temporária antes do veredito

- **Problema:** a análise forense leva segundos; nesse intervalo, o suspeito continuaria recebendo conteúdo. Bloquear de imediato puniria inocentes.
- **Decisão:** quarentena distribuída com lease (120 s, nó responsável, renovação e reatribuição); blacklist permanente só com prova válida.
- **Alternativas:** bloqueio permanente imediato; nenhuma ação até o veredito.
- **Justificativa:** separa contenção (reversível) de sanção (permanente).
- **Benefícios:** observado: do início da quarentena à blacklist propagada, cerca de 2,2 a 3,3 s por cliente na execução local.
- **Desvantagens:** cliente honesto sob suspeita fica sem serviço durante a análise.
- **Impactos:** liberação automática após 4 tentativas sem prova.

## ADR-07 — Sanção automática só para vazamentos simulados; revisão humana para uploads

- **Problema:** um arquivo trazido de fora não tem procedência conhecida; o vazamento simulado tem registro completo (quem capturou, de qual nó, hash do arquivo).
- **Decisão:** vazamentos simulados com prova válida e vínculos conferidos geram blacklist automática; uploads externos ficam em `PENDING_REVIEW` e a revisão não altera a blacklist.
- **Alternativas:** bloquear automaticamente em ambos; revisar manualmente em ambos.
- **Justificativa:** a força da evidência difere; decisão sobre terceiros deve ter um humano no circuito.
- **Benefícios:** reduz o efeito de falsos positivos e de evidências plantadas.
- **Desvantagens:** a resposta a uploads depende de ação humana.
- **Impactos:** papéis `investigator` e `reviewer` no modo `secure`.

## ADR-08 — Supabase como persistência durável, SQLite de contingência

- **Problema:** checkpoints, histórico e ledger precisam sobreviver ao processo; a demonstração não pode parar se a rede falhar.
- **Decisão:** Supabase (PostgreSQL via PostgREST) com RLS e acesso só por `service_role`; ledger em SQLite local quando o Supabase não está configurado ou disponível. O status informa `storage.backend`, `storage.durable` e o motivo.
- **Alternativas:** apenas SQLite; PostgreSQL próprio; armazenamento em arquivos JSON.
- **Justificativa:** banco gerenciado com controle de acesso, sem driver de banco nos nós.
- **Benefícios:** a interface mostra "FALLBACK LOCAL" quando a persistência não é durável.
- **Desvantagens:** o append na cadeia de eventos remota é "ler último hash e inserir" (não atômico entre processos); o fallback não é durável.
- **Impactos:** escrita serializada no processo; ver limitações em [10](10-limitacoes-e-trabalhos-futuros.md).

## ADR-09 — Nós e clientes virtuais acima dos limites de processo

- **Problema:** escalar para centenas de nós e milhares de clientes com processos reais é inviável em uma máquina.
- **Decisão:** até 64 nós e 32 clientes reais; o restante (até 500 nós e 5.000 clientes) é virtual, com demanda e pressão modeladas.
- **Alternativas:** limitar a simulação ao número de processos possíveis; virtualizar tudo.
- **Justificativa:** permite mostrar comportamento em escala sem confundir modelo com medição.
- **Benefícios:** o painel separa demanda virtual de requisições HTTP observadas.
- **Desvantagens:** métricas de nós virtuais não são medições.
- **Impactos:** limites validados no backend (teste de regressão para o limite de 5.000).

## ADR-10 — Gamificação sobre a simulação real

- **Problema:** um jogo econômico isolado não mostraria o efeito das decisões sobre a CDN.
- **Decisão:** o modo de gestão roda sobre a mesma simulação (processos, roteamento, latência observada, vazamentos); as ações alteram a topologia, a política de balanceamento e o cache de fato.
- **Alternativas:** simulador econômico separado; planilha de cenários.
- **Justificativa:** liga decisões de negócio a métricas técnicas (p95, SLA, utilização).
- **Benefícios:** o cenário "queda de nó" derruba um nó real no dia 3 e o recupera no dia 5.
- **Desvantagens:** custos, preços e demanda são didáticos.
- **Impactos:** clientes maliciosos não contam como pagantes; o pipeline de pirataria continua ativo durante o jogo.

## ADR-11 — Dois modos de autenticação: `local` e `secure`

- **Problema:** uma demonstração local não deve exigir cadastro de usuários; uma instância exposta não pode ficar sem controle de acesso.
- **Decisão:** `local` (padrão) escuta só em `127.0.0.1`, com token de controle opcional; `secure` exige contas PBKDF2, cookie seguro, CSRF, papéis e limites de taxa.
- **Alternativas:** um único modo com login sempre; nenhum controle.
- **Justificativa:** segurança proporcional à exposição.
- **Benefícios:** demonstração simples sem abrir mão de um modo endurecido testado.
- **Desvantagens:** no modo `local`, qualquer processo da própria máquina acessa a API.
- **Impactos:** o Compose publica as portas apenas em `127.0.0.1`.

## ADR-12 — Docker Compose para infraestrutura, controller para a aplicação

- **Problema:** há duas orquestrações diferentes: subir os serviços da aplicação e coordenar os nós da CDN simulada.
- **Decisão:** o Compose orquestra a infraestrutura (backend e frontend, health check, dependência, usuário sem privilégio); o `SimulationController` orquestra a aplicação (processos de nó, pares, chaves, falhas, workers).
- **Alternativas:** um contêiner por nó gerido pelo Compose; Kubernetes.
- **Justificativa:** os nós são criados e destruídos a cada simulação, em quantidade variável; isso é responsabilidade da aplicação, não da implantação.
- **Benefícios:** `docker compose up` sobe tudo; a mesma lógica funciona fora do Docker.
- **Desvantagens:** os nós rodam dentro do contêiner backend, sem isolamento entre si no nível de contêiner.
- **Impactos:** `init: true` no Compose para recolher processos filhos.
