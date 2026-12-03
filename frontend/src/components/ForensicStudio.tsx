import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  CirclePlay,
  Eye,
  FileKey2,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  Search,
  ShieldCheck,
  Video,
  X,
} from "lucide-react";
import { api } from "../api";
import type { ForensicStudio as StudioResult } from "../types";

type CatalogVideo = { video_id: string; label: string };
type VideoKey = "original" | "control" | "watermarked" | "residual" | "difference";

const steps = [
  { key: "source", label: "Fonte", detail: "O arquivo original e seus bytes antes da marca.", icon: Video },
  { key: "claim", label: "Claim", detail: "A identidade da sessão em JSON, antes da cifra.", icon: FileKey2 },
  { key: "envelope", label: "Envelope", detail: "AES-256-GCM, nonce, ciphertext, tag e HMAC.", icon: LockKeyhole },
  { key: "ecc", label: "ECC", detail: "Bits de sincronização e redundância SECDED.", icon: ShieldCheck },
  { key: "embedding", label: "Inserção", detail: "O marcador QIM3 nos coeficientes do vídeo.", icon: Eye },
  { key: "delivery", label: "Entrega", detail: "O MP4 marcado e a comparação com o controle.", icon: Video },
  { key: "capture", label: "Captura", detail: "A cópia marcada submetida à investigação local.", icon: Search },
  { key: "extraction", label: "Extração", detail: "Leitura visual, testes de resistência e ledger.", icon: Fingerprint },
  { key: "recovered", label: "Claim recuperado", detail: "Autenticação, descriptografia e decisão.", icon: CheckCircle2 },
] as const;

const variantLabels: Record<VideoKey, string> = {
  original: "Original",
  control: "Controle H.264",
  watermarked: "Marcado",
  residual: "Resíduo 8×",
  difference: "Diferença 8×",
};

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2) ?? "Aguardando dados do backend.";
}

export function ForensicStudio({ onError }: { onError: (message: string) => void }) {
  const [result, setResult] = useState<StudioResult | null>(null);
  const [progress, setProgress] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedVideoId, setSelectedVideoId] = useState("");
  const [catalog, setCatalog] = useState<CatalogVideo[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [selectedVariant, setSelectedVariant] = useState<VideoKey>("watermarked");
  const playbackPosition = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setCatalogLoading(true);
      api.watermarkCatalog(search === selectedVideoId ? "" : search.trim(), 20)
        .then((response) => {
          if (cancelled) return;
          setCatalog(response.videos);
          setCatalogTotal(response.total);
        })
        .catch(() => {
          if (!cancelled) setCatalog([]);
        })
        .finally(() => {
          if (!cancelled) setCatalogLoading(false);
        });
    }, search ? 180 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, selectedVideoId]);

  function selectVideo(video: CatalogVideo) {
    setSearch(video.video_id);
    setSelectedVideoId(video.video_id);
    setCatalogOpen(false);
    setResult(null);
    setProgress({});
    setActiveStep(0);
    playbackPosition.current = 0;
  }

  async function run() {
    setBusy(true);
    setResult(null);
    setProgress({});
    playbackPosition.current = 0;
    setActiveStep(0);
    try {
      const completed = await api.forensicStudioStream(
        { algorithm: "qim3", ...(selectedVideoId ? { video_id: selectedVideoId } : {}) },
        (stage, data) => {
          setProgress((current) => ({ ...current, ...data, stage }));
          const nextStep: Record<string, number> = {
            source: 0, claim: 1, envelope: 2, ecc: 3,
            embedding: 4, media: 5, detection: 7, robustness: 7,
          };
          if (stage in nextStep) setActiveStep(nextStep[stage]);
        },
      );
      setResult(completed);
      setActiveStep(8);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Falha ao executar o ensaio de watermark.");
    } finally {
      setBusy(false);
    }
  }

  const step = steps[activeStep];
  const Icon = step.icon;
  const videoId = selectedVideoId || String(progress.video_id ?? result?.video_id ?? "");
  const videoVariants = (result?.video_variants ?? progress.video_variants) as StudioResult["video_variants"] | undefined;
  const claimBefore = result?.forensic_envelope.claim_before_encryption ?? progress.claim;
  const envelope = result?.forensic_envelope ?? progress;
  const ecc = result?.ecc_payload ?? progress.ecc_payload as StudioResult["ecc_payload"] | undefined;
  const detection = result?.visual_detection ?? progress.visual_detection as StudioResult["visual_detection"] | undefined;
  const quality = result?.quality_vs_control ?? progress.quality_vs_control as StudioResult["quality_vs_control"] | undefined;
  const robustness = result?.robustness_checks ?? progress.robustness_checks as StudioResult["robustness_checks"] | undefined;

  function media(options: VideoKey[]) {
    const available = options.filter((key) => Boolean(videoVariants?.[key]));
    if (!available.length) return <Pending text="O backend ainda está produzindo as variantes reais do vídeo." />;
    const chosen = available.includes(selectedVariant) ? selectedVariant : available[0];
    return (
      <div className="studio-media">
        {available.length > 1 && <div className="studio-media-tabs" role="tablist" aria-label="Variantes do vídeo">
          {available.map((key) => <button key={key} type="button" role="tab" aria-selected={chosen === key} className={chosen === key ? "is-active" : ""} onClick={() => setSelectedVariant(key)}>{variantLabels[key]}</button>)}
        </div>}
        <video
          key={videoVariants?.[chosen]}
          src={videoVariants?.[chosen]}
          controls
          muted
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => {
            const player = event.currentTarget;
            player.currentTime = Math.min(Math.max(playbackPosition.current, 0.01), Math.max(0.01, player.duration - 0.02));
          }}
          onTimeUpdate={(event) => { playbackPosition.current = event.currentTarget.currentTime; }}
        />
        <small>{chosen === "residual" || chosen === "difference" ? "Diagnóstico amplificado 8× para enxergar diferenças; essa variante não é entregue ao cliente." : "Use as abas para comparar os arquivos no mesmo ponto da reprodução."}</small>
      </div>
    );
  }

  function content() {
    switch (step.key) {
      case "source":
        return <>
          {videoId ? <div className="studio-media"><video key={videoId} src={api.watermarkVideoUrl(videoId)} controls muted playsInline preload="auto" onLoadedMetadata={(event) => { event.currentTarget.currentTime = 0.01; }} /></div> : <Pending text="Escolha um clipe no campo acima ou execute com a fonte padrão do backend." />}
          <div className="studio-facts">
            <Field label="ID do arquivo" value={videoId || "Aguardando seleção"} />
            <Field label="Fonte" value={result?.source ?? "Catálogo local da CDN"} />
            {result && <>
              <Field label="SHA-256 do MP4 original" value={result.media_payloads.original.sha256} />
              <Field label="Tamanho original" value={result.media_payloads.original.size_bytes + " bytes"} />
              <Field label="Primeiros 48 bytes do MP4 (Base64)" value={result.media_payloads.original.prefix_base64} wide />
            </>}
          </div>
        </>;
      case "claim":
        return claimBefore ? <>
          <JsonView label="Payload do claim antes da criptografia" value={claimBefore} />
          <p className="studio-explain">Este JSON é o dado vinculado à sessão. O backend o cifra antes de criar o token; a marca visual carrega um identificador derivado do token.</p>
        </> : <Pending text="Aguardando o backend emitir o claim da sessão." />;
      case "envelope":
        return envelope.nonce_base64url ? <>
          <div className="studio-facts">
            <Field label="Formato" value={envelope.format ?? "CDNWM4.<key_id>.<nonce+ciphertext+tag base64url>.<HMAC-SHA256 hex>"} wide />
            <Field label="Versão" value={envelope.version} />
            <Field label="ID da chave" value={envelope.key_id} />
            <Field label="Fingerprint da chave" value={envelope.key_fingerprint ?? "Chave protegida no backend"} wide />
            <Field label="Nonce AES-GCM (Base64URL)" value={envelope.nonce_base64url} wide />
            <Field label="Ciphertext + tag AES-GCM (Base64URL)" value={envelope.ciphertext_and_tag_base64url} wide />
            <Field label="Assinatura HMAC-SHA256 (hex)" value={envelope.hmac_sha256} wide />
            {result && <Field label="SHA-256 do token" value={result.forensic_envelope.token_sha256} wide />}
          </div>
          {result && <JsonView label="Metadados do envelope" value={result.forensic_envelope.metadata} />}
          <p className="studio-explain">Nonce, ciphertext, tag e HMAC estão completos. O segredo bruto permanece no backend; mostrar seu fingerprint permite conferir qual chave foi usada.</p>
        </> : <Pending text="Aguardando a cifra AES-GCM e a assinatura HMAC do backend." />;
      case "ecc":
        return ecc ? <>
          <div className="studio-facts">
            <Field label="Marcador visual (hex)" value={ecc.marker_hex} />
            <Field label="Código" value={ecc.scheme} />
            <Field label="Bits do marcador" value={ecc.marker_bits} wide />
            <Field label="Bits de sincronização" value={ecc.synchronization_bits} wide />
            <Field label="Codeword SECDED gravado" value={ecc.codeword_bits} wide />
            <Field label="Comprimento" value={ecc.payload_bit_count + " bits úteis → " + ecc.coded_bit_count + " bits protegidos"} wide />
          </div>
          <p className="studio-explain">Os bits acima são calculados pelo mesmo codec SECDED usado na inserção QIM3; não são uma animação simulada.</p>
        </> : <Pending text="Aguardando a codificação dos bits reais do marcador." />;
      case "embedding":
        return <>
          {media(["watermarked", "residual"])}
          <div className="studio-facts">
            <Field label="Marcador emitido" value={result?.issued_marker ?? progress.issued_marker} />
            <Field label="Algoritmo" value={result?.algorithm_id ?? "QIM3 / DCT com máscara perceptual"} />
            {result && <Field label="Leitura do resíduo" value={result.diagnostics.residual} wide />}
          </div>
          <p className="studio-explain">O resíduo amplia a diferença para estudo. O arquivo marcado mantém a intensidade real definida pelo algoritmo.</p>
        </>;
      case "delivery":
        return <>
          {media(["original", "control", "watermarked", "difference"])}
          {quality && <div className="studio-metrics">
            <Metric label="PSNR vs. controle" value={quality.psnr_db.toFixed(2) + " dB"} />
            <Metric label="SSIM janelado" value={quality.ssim_windowed.toFixed(4)} />
            <Metric label="MS-SSIM 3 escalas" value={quality.ms_ssim_3scale_approx.toFixed(4)} />
            <Metric label="Pico de luma regional" value={quality.region_mean_abs_luma_max.toFixed(2)} />
          </div>}
          {result && <>
            <div className="studio-facts">
              <Field label="SHA-256 do MP4 entregue" value={result.media_payloads.watermarked.sha256} wide />
              <Field label="Tamanho do MP4 entregue" value={result.media_payloads.watermarked.size_bytes + " bytes"} />
              <Field label="Primeiros 48 bytes (Base64)" value={result.media_payloads.watermarked.prefix_base64} wide />
            </div>
            <JsonView label="Alinhamento das variantes" value={result.video_alignment} />
          </>}
          <p className="studio-explain">O controle usa o mesmo H.264/CRF24 sem marca. A diferença 8× isola o sinal que sobreviveu à codificação; o cliente recebe somente o MP4 marcado.</p>
        </>;
      case "capture":
        return <>
          {media(["watermarked"])}
          <div className="studio-facts">
            <Field label="Origem da análise" value="Cópia do MP4 marcado nesta sessão do Studio" wide />
            {result && <Field label="SHA-256 da cópia analisada" value={result.media_payloads.watermarked.sha256} wide />}
          </div>
          <p className="studio-explain">Esta demonstração envia a cópia gerada à investigação local. Ela não afirma ter interceptado uma entrega externa da CDN.</p>
        </>;
      case "extraction":
        return <>
          {detection ? <div className="studio-metrics">
            <Metric label="Resultado visual" value={detection.forensic_status ?? detection.status} />
            <Metric label="Quadros analisados" value={String(detection.frames_sampled ?? 0)} />
            <Metric label="ECC" value={detection.ecc_status ?? "Sem decodificação"} />
            <Metric label="Marcador lido" value={detection.marker ?? "Não recuperado"} />
          </div> : <Pending text="Aguardando a extração visual, sem receber o token esperado." />}
          {robustness && <RobustnessPanel checks={robustness} />}
          {videoVariants?.detection_map && <div className="studio-detection-map"><img src={videoVariants.detection_map} alt="Correlação real dos blocos QIM no primeiro quadro analisado" /><p>Verde: concordância com o marcador. Vermelho: divergência. Cinza: bloco mascarado.</p></div>}
          {detection && <details className="studio-evidence-details"><summary>Ver evidência visual completa em JSON</summary><JsonView label="Evidência visual extraída" value={detection} /></details>}
        </>;
      case "recovered":
        return result ? <>
          {result.recovery_verdict.status !== "MATCH" && <div className="studio-verdict-alert" role="status">
            <strong>Não houve prova de recuperação deste claim</strong>
            <span>O token emitido pelo Studio é verificável, mas isso não demonstra que o detector o recuperou do vídeo. A atribuição só é aceita quando marcador e claim autenticado correspondem exatamente.</span>
          </div>}
          {result.recovery_verdict.status === "MATCH" && result.investigation.content_match?.status !== "MATCH" && <div className="studio-verdict-alert studio-verdict-alert--partial" role="status">
            <strong>Marca e claim autenticados; vínculo de conteúdo inconclusivo</strong>
            <span>O marcador emitido foi recuperado exatamente e o ledger confirmou a sessão. A comparação independente dos quadros com o catálogo não atingiu o limiar para uma decisão administrativa.</span>
          </div>}
          <div className="studio-metrics">
            <Metric label="Status visual" value={result.visual_detection.forensic_status ?? result.visual_detection.status} />
            <Metric label="Ledger" value={result.ledger_status} />
            <Metric label="Conteúdo" value={result.investigation.content_match?.status ?? "INCONCLUSIVE"} />
            <Metric label="Decisão" value={result.investigation.decision} />
          </div>
          {result.forensic_envelope.claim_after_decryption
            ? <JsonView label="Claim recuperado do vídeo após HMAC, AES-GCM e ledger" value={result.forensic_envelope.claim_after_decryption} />
            : <Pending text="Nenhum claim foi autenticado a partir do vídeo. A descriptografia do token emitido não substitui a extração visual." />}
          <JsonView label="Investigação e vínculo de conteúdo" value={result.investigation} />
          <div className="studio-facts">
            <Field label="Marcador emitido" value={result.issued_marker} />
            <Field label="Marcador recuperado" value={result.visual_detection.marker ?? "Não recuperado"} />
            <Field label="Marcador + claim de entrada = prova recuperada" value={result.recovery_verdict.status === "MATCH" ? "Sim, correspondência exata e autenticada" : result.recovery_verdict.claim_recovered_from_video ? "Não, prova autenticada de outra sessão" : "Não comprovado: nenhum claim recuperado do vídeo"} wide />
          </div>
        </> : <Pending text="Aguardando o marcador, a consulta ao ledger e a descriptografia autenticada." />;
    }
  }

  const needsSelection = Boolean(search.trim() && !selectedVideoId);
  return (
    <section className="forensic-studio studio" aria-label="Watermark Studio CDNWM4">
      <div className="studio-toolbar">
        <div className="studio-picker">
          <label htmlFor="studio-video-search">Vídeo da execução</label>
          <div className="studio-picker-input">
            <Search size={16} />
            <input
              id="studio-video-search"
              type="text"
              autoComplete="off"
              value={search}
              placeholder="Buscar por nome ou ID; vazio usa o padrão"
              aria-expanded={catalogOpen}
              aria-controls="studio-video-options"
              onFocus={() => setCatalogOpen(true)}
              onBlur={() => window.setTimeout(() => setCatalogOpen(false), 120)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setCatalogOpen(false);
                if (event.key === "Enter" && catalogOpen && catalog[0]) selectVideo(catalog[0]);
              }}
              onChange={(event) => {
                setSearch(event.target.value);
                setSelectedVideoId("");
                setResult(null);
                setProgress({});
                setActiveStep(0);
                setCatalogOpen(true);
              }}
            />
            {search && <button type="button" aria-label="Limpar vídeo" onMouseDown={(event) => event.preventDefault()} onClick={() => { setSearch(""); setSelectedVideoId(""); setResult(null); setProgress({}); setActiveStep(0); }}><X size={14} /></button>}
          </div>
          {catalogOpen && <div id="studio-video-options" className="studio-picker-options" role="listbox">
            {catalogLoading ? <p>Buscando vídeos reais no catálogo…</p> : catalog.length
              ? catalog.map((video) => <button key={video.video_id} type="button" role="option" aria-selected={selectedVideoId === video.video_id} onMouseDown={(event) => event.preventDefault()} onClick={() => selectVideo(video)}><strong>{video.label}</strong><small>{video.video_id}</small></button>)
              : <p>Nenhum vídeo encontrado.</p>}
            <span>{catalogLoading ? "Carregando" : catalog.length + " exibidos · " + catalogTotal + " encontrados"}</span>
          </div>}
          <small>{needsSelection ? "Escolha uma opção da lista antes de executar." : selectedVideoId ? "Fonte selecionada e pronta para prévia." : "Deixe vazio para usar a escolha padrão do backend."}</small>
        </div>
        {/* <div className="studio-algorithm"><KeyRound size={17} /><span><strong>CDNWM4 · QIM3</strong><small>AES-256-GCM · HMAC-SHA256 · SECDED</small></span></div> */}
        <button className="button button-primary studio-run" type="button" disabled={busy || needsSelection} onClick={() => void run()}><CirclePlay size={16} />{busy ? "Processando etapas…" : "Executar demonstração"}</button>
      </div>

      <div className="studio-rails">
        <StageRail title="01 · Criptografia e entrega" subtitle="Da fonte à versão enviada ao cliente" stages={steps.slice(0, 6)} offset={0} activeStep={activeStep} onSelect={setActiveStep} />
        <StageRail title="02 · Extração e descriptografia" subtitle="Do vídeo analisado ao claim recuperado" stages={steps.slice(6)} offset={6} activeStep={activeStep} onSelect={setActiveStep} />
      </div>

      <section className="studio-workbench" aria-live="polite">
        <header className="studio-workbench-heading">
          <span className="studio-workbench-icon"><Icon size={21} /></span>
          <div><p className="eyebrow">ETAPA {String(activeStep + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}</p><h3>{step.label}</h3><p>{step.detail}</p></div>
          {busy && <span className="studio-working">Backend em execução</span>}
        </header>
        <div className="studio-stage-screen">{content()}</div>
        <footer className="studio-stage-navigation">
          <button type="button" className="button button-secondary" disabled={activeStep === 0} onClick={() => setActiveStep(activeStep - 1)}>Anterior</button>
          <span>{result ? "Ensaio concluído · evidências reais" : busy ? "Etapas chegando do backend" : "Selecione um vídeo e acompanhe a execução"}</span>
          <button type="button" className="button button-secondary" disabled={activeStep === steps.length - 1} onClick={() => setActiveStep(activeStep + 1)}>Próxima etapa <ChevronRight size={14} /></button>
        </footer>
      </section>
    </section>
  );
}

function StageRail({ title, subtitle, stages, offset, activeStep, onSelect }: {
  title: string;
  subtitle: string;
  stages: readonly (typeof steps)[number][];
  offset: number;
  activeStep: number;
  onSelect: (step: number) => void;
}) {
  return <section className="studio-rail" aria-label={title}>
    <div className="studio-rail-heading"><strong>{title}</strong><small>{subtitle}</small></div>
    <ol>{stages.map((step, index) => {
      const Icon = step.icon;
      const position = offset + index;
      return <li key={step.key}><button type="button" className={position === activeStep ? "is-active" : position < activeStep ? "is-complete" : ""} aria-current={position === activeStep ? "step" : undefined} onClick={() => onSelect(position)}><span><Icon size={16} /></span><strong>{step.label}</strong></button></li>;
    })}</ol>
  </section>;
}

function Field({ label, value, wide = false }: { label: string; value: unknown; wide?: boolean }) {
  return <div className={"studio-field" + (wide ? " studio-field-wide" : "")}><span>{label}</span><code>{value == null ? "Aguardando" : String(value)}</code></div>;
}

function JsonView({ label, value }: { label: string; value: unknown }) {
  return <div className="studio-json"><strong>{label}</strong><pre>{pretty(value)}</pre></div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="studio-metric"><small>{label}</small><strong>{value}</strong></div>;
}

function Pending({ text }: { text: string }) {
  return <div className="studio-pending"><Video size={28} /><p>{text}</p></div>;
}

function RobustnessPanel({ checks }: { checks: StudioResult["robustness_checks"] }) {
  const transforms = checks.filter((check) => check.filter_id !== "negative-control");
  const passed = transforms.filter((check) => check.survives).length;
  const negative = checks.find((check) => check.filter_id === "negative-control");
  const negativePassed = negative ? !negative.survives : null;
  return <section className="studio-robustness" aria-label="Ensaios de resistência realizados">
    <header><div><strong>Ensaios de resistência realizados</strong><p>Transformações MP4 reais. O número de bits é diagnóstico; só o marcador exato associado ao ledger permite atribuição.</p></div></header>
    <div className="studio-robustness-kpis">
      <Metric label="Marcador recuperado" value={`${passed} / ${transforms.length} cenários`} />
      <Metric label="Sem recuperação exata" value={`${transforms.length - passed} cenários`} />
      <Metric label="Controle sem marca" value={negativePassed === null ? "Não executado" : negativePassed ? "Sem atribuição · correto" : "Falha · marca indevida"} />
    </div>
    <div className="studio-robustness-grid">
      {transforms.map((check) => {
        const ratio = check.bits_total ? Math.max(0, Math.min(100, 100 * check.bits_correct / check.bits_total)) : 0;
        const weak = check.recovery_class === "weak-exact";
        return <article key={check.filter_id} className={`studio-robustness-test ${check.survives ? weak ? "is-weak" : "is-pass" : "is-fail"}`}>
          <div className="studio-robustness-test-heading"><div><strong>{check.filter}</strong><small>{check.intensity || check.filter_id}</small></div><span>{check.survives ? weak ? "Exato · sinal fraco" : "Recuperado" : "Não recuperado"}</span></div>
          <div className="studio-robustness-track" role="meter" aria-label={`${check.filter}: ${check.bits_correct} de ${check.bits_total} bits coincidem`} aria-valuenow={check.bits_correct} aria-valuemin={0} aria-valuemax={check.bits_total}><i style={{ width: `${ratio}%` }} /></div>
          <footer><b>{check.bits_correct} / {check.bits_total} bits</b><small>{check.frame_support != null ? `${Math.round(check.frame_support * 100)}% dos quadros sustentam candidato` : check.status}</small></footer>
        </article>;
      })}
    </div>
    {negative && <p className={`studio-robustness-control ${negativePassed ? "is-pass" : "is-fail"}`}><strong>Controle negativo · vídeo original sem marca:</strong> {negativePassed ? "nenhum marcador exato foi atribuído" : "marcador esperado detectado indevidamente"}. Status bruto: {negative.status}.</p>}
  </section>;
}
