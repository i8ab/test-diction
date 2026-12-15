import { tr } from "../../lib/config/i18n";
import { WHISPER_MODEL_MB } from "../../lib/utils/speech";
import { formatMb } from "../../lib/utils/speechCache";

/**
 * Consent + progress for the on-device speech model.
 *
 * Pronunciation practice falls back to an in-browser Whisper model the first
 * time the device engine's answer is weak. That model is a one-time ~43 MB
 * download, and it used to start behind a bare "Getting ready…" label. On
 * mobile data that is somebody's allowance spent without being asked.
 *
 * phase "offer"       → say what it costs, let the person accept or skip
 * phase "downloading" → show real bytes as they arrive
 *
 * The copy follows `reason`, so it never asks for a download the device
 * already has:
 *   "partial" → part of the model is here, only the rest is left
 *   "repair"  → the saved copy would not load, downloading again is the fix
 *   "no-cache" → this browser keeps nothing, so the next visit downloads again
 *
 * Presentational only: the caller owns the download and passes progress in.
 */
export default function SpeechModelPrompt({
  isAr = false,
  accent = "var(--accent-1)",
  phase = "offer",
  percent = 0,
  loadedMb = 0,
  totalMb = WHISPER_MODEL_MB,
  metered = false,
  saveData = false,
  required = false,
  reason = "uncached",
  cachedMb = 0,
  missingMb,
  cacheKept = true,
  onAccept,
  onSkip,
}) {
  const downloading = phase === "downloading";
  const pct = Math.max(0, Math.min(99, Math.round(Number(percent) || 0)));
  const partMb = Math.max(0, Number(missingMb == null ? WHISPER_MODEL_MB : missingMb) || 0);

  const title = downloading
    ? tr(isAr, "Downloading the speech model…", "بيحمّل نموذج النطق…")
    : reason === "repair"
    ? tr(isAr, "The saved speech model wouldn't load", "نموذج النطق المحفوظ مش راضي يشتغل")
    : reason === "partial"
    ? tr(isAr, "Finish the speech model download?", "نكمّل تحميل نموذج النطق؟")
    : required
    ? tr(isAr, "This browser needs a speech model", "المتصفح ده محتاج نموذج نطق")
    : tr(isAr, "Use the on-device speech model?", "نستخدم نموذج النطق على الجهاز؟");

  // The "cached afterwards" promise only holds if the browser is keeping
  // files. When it told us it is not, say that instead of contradicting
  // ourselves two lines later.
  const keepWarning = reason === "repair" || cacheKept
    ? ""
    : tr(
        isAr,
        "This browser isn't keeping downloaded files, so it may download again next visit.",
        "المتصفح ده مش بيحتفظ بالملفات اللي بتنزل، فممكن ينزّل تاني في الزيارة الجاية."
      );

  const body = reason === "repair"
    ? tr(
        isAr,
        `About ${WHISPER_MODEL_MB} MB of the model is saved on this device but did not load. Downloading it again replaces that copy.`,
        `حوالي ${WHISPER_MODEL_MB} ميجا من النموذج محفوظة على الجهاز بس مش شغالة. تحميلها تاني بيستبدل النسخة دي.`
      )
    : reason === "partial"
    ? tr(
        isAr,
        `About ${cachedMb} MB of the ${WHISPER_MODEL_MB} MB model is already on this device. Finishing it needs about ${partMb} MB more.`,
        `حوالي ${cachedMb} ميجا من أصل ${WHISPER_MODEL_MB} موجودين على الجهاز. إكمال التحميل محتاج حوالي ${partMb} ميجا كمان.`
      )
    : required
    ? cacheKept
      ? tr(
          isAr,
          `Your browser has no built-in speech engine, so practice needs this one-time download (about ${WHISPER_MODEL_MB} MB). It is cached afterwards and works offline.`,
          `المتصفح ده مفيهوش محرك نطق مدمج، فالتمرين محتاج التحميل ده مرة واحدة (حوالي ${WHISPER_MODEL_MB} ميجا). بيتحفظ بعدها ويشتغل أوفلاين.`
        )
      : tr(
          isAr,
          `Your browser has no built-in speech engine, so practice needs this download (about ${WHISPER_MODEL_MB} MB).`,
          `المتصفح ده مفيهوش محرك نطق مدمج، فالتمرين محتاج التحميل ده (حوالي ${WHISPER_MODEL_MB} ميجا).`
        )
    : cacheKept
    ? tr(
        isAr,
        `Practice works with your device's speech engine. The on-device model is a one-time download of about ${WHISPER_MODEL_MB} MB, cached after that, and handles accents and offline speech better.`,
        `التمرين شغّال أصلًا بمحرك النطق بتاع جهازك. النموذج على الجهاز تحميل مرة واحدة بحوالي ${WHISPER_MODEL_MB} ميجا، بيتحفظ بعدها، وبيتعرف على اللهجات والكلام أوفلاين أحسن.`
      )
    : tr(
        isAr,
        `Practice works with your device's speech engine. The on-device model is a download of about ${WHISPER_MODEL_MB} MB and handles accents and offline speech better.`,
        `التمرين شغّال أصلًا بمحرك النطق بتاع جهازك. النموذج على الجهاز تحميل بحوالي ${WHISPER_MODEL_MB} ميجا، وبيتعرف على اللهجات والكلام أوفلاين أحسن.`
      );

  const dataWarning = saveData
    ? tr(isAr, "Data saver is on. This download still uses data.", "وضع توفير البيانات شغّال، والتحميل ده هيستخدم بيانات برضه.")
    : metered
    ? tr(isAr, "On mobile data: this comes out of your allowance.", "إنت على بيانات الموبايل: التحميل ده هيتخصم من باقتك.")
    : "";

  return (
    <div
      role="group"
      aria-live="polite"
      style={{
        marginTop: 10,
        padding: "12px 12px 10px",
        borderRadius: 12,
        background: "var(--card)",
        border: "1px solid rgba(var(--border-rgb),0.18)",
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", lineHeight: 1.4 }}>
        {title}
      </div>
      <div
        style={{
          marginTop: 6,
          fontSize: 12,
          lineHeight: 1.55,
          color: "var(--muted-strong)",
          textAlign: isAr ? "right" : "left",
        }}
      >
        {downloading
          ? tr(
              isAr,
              "One-time download. You can keep using the app while it runs.",
              "تحميل مرة واحدة. تقدر تفضل تستخدم التطبيق وهو بينزل."
            )
          : body}
      </div>

      {!!dataWarning && (
        <div
          style={{
            marginTop: 8,
            padding: "8px 10px",
            borderRadius: 10,
            display: "block",
            fontSize: 11.5,
            fontWeight: 700,
            color: "var(--warning, #8a5a00)",
            background: "color-mix(in srgb, var(--warning, #e6a817) 16%, transparent)",
            border: "1px solid color-mix(in srgb, var(--warning, #e6a817) 40%, transparent)",
          }}
        >
          {dataWarning}
        </div>
      )}

      {!!keepWarning && (
        <div
          style={{
            marginTop: 8,
            padding: "8px 10px",
            borderRadius: 10,
            fontSize: 11.5,
            lineHeight: 1.5,
            color: "var(--muted-strong)",
            background: "var(--input-bg)",
            border: "1px solid rgba(var(--border-rgb),0.16)",
            textAlign: isAr ? "right" : "left",
          }}
        >
          {keepWarning}
        </div>
      )}

      {downloading && (
        <div style={{ marginTop: 10 }}>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label={tr(isAr, "Speech model download progress", "تقدّم تحميل نموذج النطق")}
            style={{
              height: 6,
              borderRadius: 999,
              background: "rgba(var(--border-rgb),0.18)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: "100%",
                borderRadius: 999,
                background: accent,
                transition: "width 220ms ease",
              }}
            />
          </div>
          <div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 700, color: "var(--muted-strong)" }}>
            {tr(
              isAr,
              `${pct}% · ${loadedMb} of ${totalMb} MB`,
              `${pct}% · ${loadedMb} من ${totalMb} ميجا`
            )}
          </div>
        </div>
      )}

      {!downloading && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 10 }}>
          <button
            type="button"
            onClick={onAccept}
            style={{
              border: "none",
              borderRadius: 999,
              padding: "9px 16px",
              fontSize: 12.5,
              fontWeight: 700,
              color: "var(--on-accent, #fff)",
              background: accent,
              cursor: "pointer",
            }}
          >
            {tr(
              isAr,
              `Download (${reason === "partial" ? formatMb(partMb) : WHISPER_MODEL_MB} MB)`,
              `تحميل (${reason === "partial" ? formatMb(partMb) : WHISPER_MODEL_MB} ميجا)`
            )}
          </button>
          <button
            type="button"
            onClick={onSkip}
            style={{
              border: "1px solid rgba(var(--border-rgb),0.22)",
              borderRadius: 999,
              padding: "9px 16px",
              fontSize: 12.5,
              fontWeight: 700,
              color: "var(--muted-strong)",
              background: "var(--input-bg)",
              cursor: "pointer",
            }}
          >
            {required ? tr(isAr, "Cancel", "إلغاء") : tr(isAr, "Not now", "مش دلوقتي")}
          </button>
        </div>
      )}
    </div>
  );
}
