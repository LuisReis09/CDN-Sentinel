import { useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Fingerprint,
  FlaskConical,
  Grid2X2,
  Loader2,
  LockKeyhole,
  Play,
  ScanLine,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { mutate } from "@/lib/sentinel/api";
import { useResource } from "@/lib/sentinel/hooks";
import { list, num, obj, text, validateUpload, type Data } from "@/lib/sentinel/data";
import { Details, Empty, ErrorNotice, Fields, Footer, Panel, Pill } from "./shared";
import { Quality, Robustness, StageVisual, watermarkSteps } from "./watermark-result";
const variants = [
  { key: "original", label: "Original" },
  { key: "control", label: "Controle" },
  { key: "watermarked", label: "Marcado" },
  { key: "residual", label: "Residual" },
  { key: "difference", label: "Diferença" },
  { key: "detection_map", label: "Mapa de detecção" },
];
export function WatermarkPage() {
  const catalog = useResource("/security/watermark/catalog");
  const [result, setResult] = useState<Data | null>(null);
  const [step, setStep] = useState(0);
  const [variant, setVariant] = useState("watermarked");
  const [split, setSplit] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [detected, setDetected] = useState<Data | null>(null);
  const [videoId, setVideoId] = useState("");
  const upload = useRef<HTMLInputElement>(null);
  const reduced = useReducedMotion();
  const videoOptions = list(catalog.data["videos"]);
  const catalogTotal = num(catalog.data["total"]);
  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await mutate("/security/watermark/demo/forensic", {
        algorithm: "qim3",
        ...(videoId.trim() ? { video_id: videoId.trim() } : {}),
      });
      setResult(data);
      setStep(0);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("O experimento falhou."));
    } finally {
      setBusy(false);
    }
  };
  const diagnostic =
    variant === "residual" || variant === "difference" || variant === "detection_map";
  return (
    <div className="page">
      <div className="flex justify-between items-start gap-5 flex-wrap">
        <div>
          <div className="eyebrow mb-3 flex items-center gap-2 text-primary">
            <Fingerprint size={12} /> FORENSIC WATERMARK LAB
          </div>
          <h1 className="page-title">
            Watermark Studio<span className="text-primary">.</span>
          </h1>
          <p className="subtitle">
            Uma identidade invisível ao olhar. Uma trilha verificável de evidências.
          </p>
        </div>
        <div className="flex gap-2 pt-2">
          <Pill tone="primary">CDNWM4</Pill>
          <Pill tone="signal">QIM3</Pill>
          <Pill>Revisão humana</Pill>
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-4 mt-7 mb-6 items-end">
        <label className="sm:w-80 w-full">
          Vídeo da execução (opcional)
          <input
            list="watermark-video-catalog"
            placeholder={
              videoOptions.length
                ? `Ex.: ${text(videoOptions[0]?.["video_id"], "bigbuckbunny")}`
                : "bigbuckbunny (fallback local)"
            }
            value={videoId}
            onChange={(e) => setVideoId(e.target.value)}
          />
          <datalist id="watermark-video-catalog">
            {videoOptions.map((video, index) => (
              <option key={index} value={text(video["video_id"])}>
                {text(video["label"])}
              </option>
            ))}
          </datalist>
          <span className="text-[10px] text-muted-foreground">
            {catalog.loading
              ? "Consultando IDs aceitos pelo backend..."
              : videoOptions.length
                ? `${videoOptions.length}${catalog.data["truncated"] === true ? " primeiros de " : " de "}${catalogTotal ?? videoOptions.length} ID(s) válido(s) no catálogo local.`
                : "Sem catálogo: deixe vazio para usar a seleção local padrão."}
          </span>
        </label>
        <Button disabled={busy} onClick={run}>
          {busy ? <Loader2 className="loading-icon" /> : <FlaskConical />}
          {busy
            ? "Processando no backend…"
            : result
              ? "Executar novamente"
              : "Executar experimento"}
        </Button>
      </div>
      <ErrorNotice error={error} retry={() => void run()} />
      <section className="panel">
        <header className="panel-head">
          <h2 className="panel-title">
            <Film size={16} className="text-primary" />
            {result ? text(result["video_label"], "Pipeline forense") : "Da fonte à evidência"}
          </h2>
          <span className="text-[10px] text-muted-foreground">
            {String(step + 1).padStart(2, "0")} / 08
          </span>
        </header>
        <div className="studio-steps">
          {watermarkSteps.map((s, i) => (
            <Button
              key={s.label}
              variant="ghost"
              className={i === step ? "selected" : ""}
              onClick={() => setStep(i)}
            >
              <s.icon size={18} />
              <span>{s.label}</span>
            </Button>
          ))}
        </div>
        <div className="studio-stage technical-grid">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${step}-${!!result}`}
              className="w-full flex justify-center"
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduced ? {} : { opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              {result ? (
                <StageVisual result={result} step={step} split={split} variant={variant} />
              ) : (
                <div className="studio-frame">
                  <Empty
                    loading={busy}
                    title={busy ? "Processando vídeo" : "O experimento começa com um vídeo real"}
                    message={
                      busy
                        ? "A captura, inserção e análise são executadas pelo backend."
                        : "Nenhuma mídia ou resultado foi recebido. Execute o experimento para percorrer o pipeline."
                    }
                    icon={<Film size={36} />}
                  />
                  <div className="absolute left-4 top-4">
                    <Pill>{busy ? "Processando" : "Aguardando mídia"}</Pill>
                  </div>
                  <span className="absolute bottom-4 right-4 text-[9px] font-mono text-muted-foreground">
                    {watermarkSteps[step]?.label} / CDNWM4
                  </span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        {result && step === 4 && (
          <div className="px-5 py-4 border-b border-border">
            <div className="flex flex-wrap gap-2 items-center">
              <div className="segmented">
                <Button
                  size="sm"
                  variant="ghost"
                  className={!split ? "selected" : ""}
                  onClick={() => setSplit(false)}
                >
                  Individual
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className={split ? "selected" : ""}
                  onClick={() => setSplit(true)}
                >
                  <Grid2X2 />
                  Sincronizado
                </Button>
              </div>
              {!split && (
                <select
                  className="w-auto max-w-full"
                  value={variant}
                  onChange={(e) => setVariant(e.target.value)}
                >
                  {variants.map((v) => (
                    <option key={v.key} value={v.key}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {diagnostic && !split && (
              <div className="safe-note mt-3">
                Visualização amplificada para diagnóstico; não representa o que o espectador vê.
              </div>
            )}
          </div>
        )}
        <div className="flex justify-between items-center gap-4 px-5 py-4">
          <Button variant="ghost" size="sm" disabled={step === 0} onClick={() => setStep(step - 1)}>
            <ChevronLeft />
            Anterior
          </Button>
          <span className="text-[10px] text-muted-foreground hidden sm:block">
            {result
              ? "Análise real · visualização conceitual nas etapas ilustradas"
              : "Sem mídia, sem veredito, sem evidência simulada"}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={step === 7}
            onClick={() => setStep(step + 1)}
          >
            Próxima etapa
            <ChevronRight />
          </Button>
        </div>
      </section>
      <div className="grid lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5 mt-5">
        <Panel
          title="Qualidade visual"
          icon={<Film size={15} />}
          aside={<Pill>Referência humana</Pill>}
        >
          <div className="p-5">
            {result ? (
              <Quality result={result} />
            ) : (
              <Empty
                title="Aguardando comparação"
                message="PSNR, SSIM e MS-SSIM serão exibidos a partir do resultado real."
              />
            )}
            <p className="text-[10px] text-muted-foreground border-t border-border pt-4 mt-5">
              O vídeo marcado é a referência visual humana. Residual e diferença são diagnósticos
              amplificados.
            </p>
          </div>
        </Panel>
        <Panel title="Veredito forense" icon={<ShieldCheck size={15} />}>
          <div className="p-5">
            {result ? (
              <>
                <div className="mb-4">
                  <Pill
                    tone={
                      obj(result["investigation"])["decision"] === "PENDING_REVIEW"
                        ? "warning"
                        : "neutral"
                    }
                  >
                    {text(obj(result["investigation"])["decision"])}
                  </Pill>
                </div>
                <Fields
                  data={{
                    status: obj(result["visual_detection"])["status"],
                    ledger_status: result["ledger_status"],
                    attribution: obj(result["investigation"])["attribution"],
                    content_match: obj(obj(result["investigation"])["content_match"])["status"],
                  }}
                  keys={["status", "ledger_status", "attribution", "content_match"]}
                />
              </>
            ) : (
              <Empty
                title="Nenhuma análise realizada"
                message="Sem extração e validação não há associação forense."
              />
            )}
            <div className="safe-note mt-4">
              PENDING_REVIEW não é punição automática nem prova de autoria humana.
            </div>
          </div>
        </Panel>
      </div>
      <div className="mt-5">
        <Panel
          title="Matriz de robustez"
          icon={<Grid2X2 size={15} className="text-primary" />}
          aside={<Pill tone="warning">Limites da amostra</Pill>}
        >
          <div className="p-5">
            <Robustness rows={list(result?.["robustness_checks"])} />
          </div>
        </Panel>
      </div>
      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <Panel
          title="Investigar vídeo suspeito"
          icon={<ScanLine size={15} />}
          aside={<Pill>Até 64 MiB</Pill>}
        >
          <div className="p-5">
            <input
              ref={upload}
              className="hidden"
              type="file"
              accept="video/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setDetected(null);
                setError(null);
                try {
                  validateUpload(file);
                  const form = new FormData();
                  form.append("file", file);
                  setUploading(true);
                  setDetected(await mutate("/security/watermark/detect", form));
                } catch (err) {
                  setError(err instanceof Error ? err : new Error("Falha ao investigar vídeo."));
                } finally {
                  setUploading(false);
                  e.target.value = "";
                }
              }}
            />
            <Button variant="outline" disabled={uploading} onClick={() => upload.current?.click()}>
              {uploading ? <Loader2 className="loading-icon" /> : <Upload />}
              {uploading ? "Analisando…" : "Enviar vídeo"}
            </Button>
            {detected && (
              <div className="mt-5">
                <Pill tone={detected["status"] === "ERROR" ? "danger" : "warning"}>
                  {text(detected["status"])}
                </Pill>
                <Fields data={detected} keys={["status", "ledger_status"]} />
                <Details data={detected} />
              </div>
            )}
            <p className="text-[11px] text-muted-foreground mt-4 leading-relaxed">
              O resultado pode ser VALID, CANDIDATE, INCONCLUSIVE, NOT_FOUND ou ERROR. A atribuição
              exige revisão humana.
            </p>
          </div>
        </Panel>
        <Panel title="Envelope criptográfico" icon={<LockKeyhole size={15} />}>
          <div className="p-5">
            {result ? (
              <>
                <Fields
                  data={obj(result["forensic_envelope"])}
                  keys={["key_id", "key_fingerprint"]}
                />
                <Details
                  data={Object.fromEntries(
                    [
                      "key_id",
                      "key_fingerprint",
                      "nonce_base64url",
                      "hmac_sha256",
                      "token_sha256",
                    ].map((key) => [key, obj(result["forensic_envelope"])[key]]),
                  )}
                  label="Ver identificadores e assinaturas não sensíveis"
                />
              </>
            ) : (
              <Empty
                title="Envelope ainda não gerado"
                message="AES-256-GCM + HMAC-SHA256. A chave fica no backend."
                icon={<LockKeyhole size={25} />}
              />
            )}
          </div>
        </Panel>
      </div>
      {result && (
        <details className="mt-5">
          <summary className="text-xs text-muted-foreground cursor-pointer">
            Metadados, alinhamento e diagnósticos
          </summary>
          <Fields
            data={result}
            keys={[
              "pipeline",
              "algorithm",
              "algorithm_id",
              "fingerprint_scheme",
              "video_label",
              "video_id",
              "source",
              "ledger_status",
            ]}
          />
          <Details
            data={{
              visual_detection: result["visual_detection"],
              quality_vs_control: result["quality_vs_control"],
              video_alignment: result["video_alignment"],
              diagnostics: result["diagnostics"],
            }}
          />
        </details>
      )}
      <Footer />
    </div>
  );
}
