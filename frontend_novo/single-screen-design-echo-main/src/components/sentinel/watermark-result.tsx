import { useRef, type CSSProperties } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Check,
  Film,
  Fingerprint,
  Grid2X2,
  LockKeyhole,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  format,
  list,
  mediaUrl,
  num,
  obj,
  robustnessState,
  text,
  type Data,
} from "@/lib/sentinel/data";
import { Details, Empty, Fields, Panel, Pill } from "./shared";
export const watermarkSteps = [
  { label: "Fonte", icon: Film },
  { label: "Identidade", icon: Fingerprint },
  { label: "Proteção ECC", icon: ShieldCheck },
  { label: "Inserção QIM3", icon: Grid2X2 },
  { label: "Comparação", icon: Film },
  { label: "Envelope", icon: LockKeyhole },
  { label: "Recuperação", icon: ScanLine },
  { label: "Robustez", icon: ShieldCheck },
];
export function SynchronizedPlayers({
  variants,
  split,
  variant,
}: {
  variants: Data;
  split: boolean;
  variant: string;
}) {
  const refs = useRef<(HTMLVideoElement | null)[]>([]);
  const keys = split ? ["original", "control", "watermarked"] : [variant];
  function sync(index: number, event: "play" | "pause" | "seek") {
    const leader = refs.current[index];
    if (!leader) return;
    refs.current.forEach((video, i) => {
      if (!video || i === index) return;
      if (Math.abs(video.currentTime - leader.currentTime) > 0.15)
        video.currentTime = leader.currentTime;
      if (event === "play" && video.paused) void video.play().catch(() => {});
      if (event === "pause" && !video.paused) video.pause();
    });
  }
  return (
    <div className={split ? "grid md:grid-cols-3 gap-3 w-full p-5" : "studio-frame"}>
      {keys.map((key, i) => {
        const url = mediaUrl(variants[key]);
        return (
          <div key={key} className={split ? "min-w-0" : "w-full h-full"}>
            {split && (
              <div className="eyebrow mb-2">
                {key === "original" ? "Original" : key === "control" ? "Controle" : "Marcado"}
              </div>
            )}
            {url ? (
              <video
                ref={(el) => {
                  refs.current[i] = el;
                }}
                src={url}
                controls={i === 0}
                muted
                playsInline
                preload="metadata"
                onPlay={() => sync(i, "play")}
                onPause={() => sync(i, "pause")}
                onSeeked={() => sync(i, "seek")}
                onTimeUpdate={() => {
                  if (i === 0) sync(i, "seek");
                }}
                className="aspect-video w-full bg-background"
              />
            ) : (
              <Empty
                title="Mídia não fornecida"
                message={`A API não retornou URL oficial para ${key}.`}
                icon={<Film size={22} />}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
export function StageVisual({
  result,
  step,
  split,
  variant,
}: {
  result: Data;
  step: number;
  split: boolean;
  variant: string;
}) {
  const reduced = useReducedMotion();
  const detection = obj(result["visual_detection"]);
  const envelope = obj(result["forensic_envelope"]);
  const investigation = obj(result["investigation"]);
  if (step === 0 || step === 4)
    return (
      <SynchronizedPlayers
        variants={obj(result["video_variants"])}
        split={step === 4 && split}
        variant={step === 0 ? "original" : variant}
      />
    );
  if (step === 1)
    return (
      <div className="text-center p-8">
        <Fingerprint size={45} className="text-primary mx-auto mb-5" />
        <div className="eyebrow mb-4">IDENTIDADE PSEUDÔNIMA</div>
        <motion.div
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          className="font-mono text-2xl text-signal break-all"
        >
          {text(result["issued_marker"], text(obj(result["issued_marker"])["marker"]))}
        </motion.div>
        <p className="subtitle">Marcador visual, não texto anexado ao MP4.</p>
      </div>
    );
  if (step === 2)
    return (
      <div className="p-8 text-center">
        <div className="eyebrow mb-6">ECC · SECDED / HAMMING</div>
        <div className="flex gap-3 justify-center flex-wrap">
          {["Bits", "Redundância", "Correção"].map((label, i) => (
            <div className="contents" key={label}>
              <motion.div
                initial={reduced ? false : { y: 10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: i * 0.2 }}
                className="border border-border bg-secondary rounded-md px-5 py-4"
              >
                <ShieldCheck size={22} className="text-primary mx-auto mb-2" />
                {label}
              </motion.div>
              {i < 2 && <ArrowRight className="text-muted-foreground self-center" size={18} />}
            </div>
          ))}
        </div>
        <div className="mt-6 flex justify-center gap-3">
          <Pill>{text(detection["ecc_status"])}</Pill>
          <Pill tone="signal">{format(detection["ecc_corrected_bits"])} bits corrigidos</Pill>
        </div>
        <p className="subtitle">Representação conceitual · estado ECC informado pela análise.</p>
      </div>
    );
  if (step === 3)
    return (
      <div className="flex flex-wrap items-center justify-center gap-10 p-8">
        <div className="relative">
          <div className="dct-grid">
            {Array.from({ length: 64 }, (_, i) => (
              <div
                className={`dct-cell ${[10, 26, 43, 53].includes(i) ? "changed" : ""}`}
                key={i}
              />
            ))}
          </div>
          {!reduced && (
            <motion.div
              className="scan-line"
              animate={{ top: ["0%", "100%", "0%"] }}
              transition={{ duration: 5, repeat: Infinity, ease: "linear" }}
            />
          )}
        </div>
        <div className="max-w-[240px]">
          <Pill tone="primary">{text(result["algorithm_id"], text(result["algorithm"]))}</Pill>
          <h3 className="text-xl mt-4">
            Micro-ajustes.
            <br />
            Identidade persistente.
          </h3>
          <p className="subtitle">
            Representação conceitual de coeficientes DCT. Pequenos deslocamentos em textura e
            luminância, não ruído grosseiro.
          </p>
          <p className="text-xs text-warning mt-3">
            A persistência depende da amostra e do ataque.
          </p>
        </div>
      </div>
    );
  if (step === 5) {
    const claimBefore = obj(envelope["claim_before_encryption"]);
    const claimAfter = obj(envelope["claim_after_decryption"]);
    const ciphertext = text(envelope["ciphertext_and_tag_base64url"], "Não informado");
    const mac = text(envelope["hmac_sha256"], "Não informado");
    const abbreviate = (value: string) =>
      value.length > 56 ? `${value.slice(0, 34)}…${value.slice(-16)}` : value;
    return (
      <div className="w-full px-6 py-9">
        <div className="flex flex-wrap gap-3 justify-center items-center">
          {["Claim", "AES-GCM", "Ciphertext / tag", "HMAC", "Ledger"].map((label, i) => (
            <div className="contents" key={label}>
              <motion.div
                initial={reduced ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.15 }}
                className="border border-border rounded-md p-4 bg-secondary"
              >
                <LockKeyhole
                  className={i === 4 ? "text-signal mx-auto mb-2" : "text-primary mx-auto mb-2"}
                  size={20}
                />
                <span className="text-xs">{label}</span>
              </motion.div>
              {i < 4 && <ArrowRight size={14} className="text-muted-foreground" />}
            </div>
          ))}
        </div>
        <p className="subtitle text-center mt-6">
          AES-256-GCM + HMAC-SHA256 · a chave permanece no backend.
        </p>
        <div className="max-w-xl mx-auto mt-4">
          <Fields data={envelope} keys={["key_id", "key_fingerprint"]} />
        </div>
        <div className="grid xl:grid-cols-3 gap-3 mt-6 text-left">
          <div className="border border-border rounded-md bg-secondary p-4">
            <div className="eyebrow text-primary mb-3">01 · Claim antes da cifragem</div>
            <Fields
              data={claimBefore}
              keys={[
                "watermark_id",
                "client_id",
                "server_id",
                "content_id",
                "segment_range",
                "algorithm_id",
              ]}
            />
          </div>
          <div className="border border-primary/30 rounded-md bg-secondary p-4">
            <div className="eyebrow text-primary mb-3">02 · Após AES-256-GCM</div>
            <Fields data={envelope} keys={["nonce_base64url"]} />
            <div className="mt-3 text-[10px] text-muted-foreground">
              ciphertext + tag (base64url)
            </div>
            <code className="block mt-1 text-[10px] text-signal break-all" title={ciphertext}>
              {abbreviate(ciphertext)}
            </code>
            <div className="mt-3 text-[10px] text-muted-foreground">HMAC-SHA256</div>
            <code className="block mt-1 text-[10px] break-all" title={mac}>
              {abbreviate(mac)}
            </code>
          </div>
          <div className="border border-border rounded-md bg-secondary p-4">
            <div className="eyebrow text-signal mb-3">03 · Recuperação verificada</div>
            <Fields
              data={claimAfter}
              keys={["watermark_id", "client_id", "content_id", "segment_range", "algorithm_id"]}
            />
            <p className="text-[10px] text-muted-foreground mt-3 flex gap-2 items-center">
              <Check size={13} className="text-success" />
              Claim reconstituído após validar tag e HMAC no backend.
            </p>
          </div>
        </div>
        <div className="max-w-4xl mx-auto mt-4">
          <Details
            data={{
              claim_before_encryption: claimBefore,
              nonce_base64url: envelope["nonce_base64url"],
              ciphertext_and_tag_base64url: envelope["ciphertext_and_tag_base64url"],
              hmac_sha256: envelope["hmac_sha256"],
              claim_after_decryption: claimAfter,
            }}
            label="Ver envelope criptográfico completo deste experimento"
          />
        </div>
      </div>
    );
  }
  if (step === 6)
    return (
      <div className="w-full p-7">
        <div className="flex gap-2 justify-center flex-wrap items-center">
          {[
            "Vídeo suspeito",
            "Frames",
            "Correlação QIM",
            "ECC",
            "Marcador",
            "Ledger",
            "Claim",
            "Content match",
          ].map((label, i) => (
            <div className="contents" key={label}>
              <motion.span
                initial={reduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: i * 0.1 }}
                className="pill"
              >
                {label}
              </motion.span>
              {i < 7 && <ArrowRight size={11} className="text-primary" />}
            </div>
          ))}
        </div>
        <div className="text-center mt-9">
          <ScanLine size={35} className="text-signal mx-auto mb-4" />
          <Pill tone={investigation["decision"] === "PENDING_REVIEW" ? "warning" : "neutral"}>
            {text(investigation["decision"], "Veredito não informado")}
          </Pill>
          <p className="subtitle">Associação forense não é prova de autoria humana.</p>
        </div>
        <div className="max-w-xl mx-auto mt-4">
          <Fields
            data={{
              ...detection,
              ledger_status: result["ledger_status"],
              attribution: investigation["attribution"],
              content_match: obj(investigation["content_match"])["status"],
            }}
            keys={["status", "ledger_status", "attribution", "content_match"]}
          />
        </div>
      </div>
    );
  return (
    <div className="p-7 w-full">
      <Robustness rows={list(result["robustness_checks"])} />
    </div>
  );
}
export function Robustness({ rows }: { rows: Data[] }) {
  return (
    <>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {rows.map((check, i) => (
          <div className="border border-border rounded-md p-4 bg-secondary" key={i}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs">
                {text(
                  check["filter"] ?? check["attack"] ?? check["name"] ?? check["transformation"],
                  `Teste ${i + 1}`,
                )}
              </span>
              <Pill tone={robustnessState(check["survives"])}>
                {check["survives"] === true
                  ? "Sobreviveu"
                  : check["survives"] === false
                    ? "Falhou"
                    : "Não informado"}
              </Pill>
            </div>
            <div className="font-display text-xl mt-4">
              {format(check["bits_correct"])}
              <span className="text-muted-foreground text-xs">
                {" "}
                / {format(check["bits_total"])} bits
              </span>
            </div>
          </div>
        ))}
      </div>
      {!rows.length && (
        <Empty
          title="Nenhum teste de robustez recebido"
          message="Não é possível afirmar resistência a ataques sem os resultados da API."
        />
      )}
      <div className="safe-note mt-4">
        Resultados são específicos desta amostra e desta matriz de ataques.
      </div>
    </>
  );
}
export function Quality({ result }: { result: Data }) {
  const quality = obj(result["quality_vs_control"]);
  return (
    <div className="grid sm:grid-cols-3 gap-6">
      {[
        { key: "psnr_db", label: "PSNR", unit: " dB", max: 60 },
        { key: "ssim_windowed", label: "SSIM", unit: "", max: 1 },
        { key: "ms_ssim_3scale_approx", label: "MS-SSIM", unit: "", max: 1 },
      ].map((item) => {
        const value = num(quality[item.key]);
        const progress =
          value === undefined ? 0 : Math.min(100, Math.max(0, (value / item.max) * 100));
        const style = { "--progress": `${progress}%` } as CSSProperties;
        return (
          <div key={item.key}>
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>{item.label}</span>
              <span>vs. controle</span>
            </div>
            <div className="font-display text-xl my-3">{format(value, item.unit)}</div>
            <div className="quality-bar">
              <div className="quality-fill" style={style} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
