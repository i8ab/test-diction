import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { CheckIcon } from "../common/Icons";
import { num, countBadge } from "./adhkarUi";

/**
 * One dhikr: the published Arabic text, its repetition count, the source line
 * (tap to expand) and a counter that stops at the dhikr's own count.
 */
export default function DhikrCard({
  item,
  isAr,
  textSize,
  done,
  expanded,
  onToggleExpanded,
  onCount,
  onReset,
}) {
  const complete = done >= item.count;
  const pct = Math.min(100, Math.round((done / Math.max(1, item.count)) * 100));

  return (
    <article
      style={{
        background: "var(--card)",
        border: complete
          ? "1px solid color-mix(in srgb, var(--success, #30d158) 34%, transparent)"
          : "1px solid rgba(var(--border-rgb),0.13)",
        borderRadius: 18,
        padding: "14px 14px 12px",
        marginBottom: 12,
        boxShadow: "0 10px 26px -22px rgba(0,0,0,0.55)",
      }}
    >
      <p
        dir="rtl"
        lang="ar"
        style={{
          margin: 0,
          fontFamily: "var(--font-arabic)",
          fontSize: textSize,
          lineHeight: 2.05,
          color: INK,
          textAlign: "right",
        }}
      >
        {item.ar}
      </p>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          marginTop: 12,
          paddingTop: 10,
          borderTop: "1px dashed rgba(var(--border-rgb),0.14)",
        }}
      >
        <button
          type="button"
          onClick={onCount}
          disabled={complete}
          aria-label={tr(isAr, "Count this dhikr", "عُدّ هذا الذكر")}
          style={{
            flex: "0 0 auto",
            width: 46,
            height: 46,
            borderRadius: "50%",
            cursor: complete ? "default" : "pointer",
            border: "none",
            padding: 0,
            background: `conic-gradient(var(--accent-1) ${pct}%, rgba(var(--border-rgb),0.16) ${pct}%)`,
            WebkitTapHighlightColor: "transparent",
            touchAction: "manipulation",
          }}
        >
          <span
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "calc(100% - 8px)",
              height: "calc(100% - 8px)",
              margin: 4,
              borderRadius: "50%",
              background: complete
                ? "color-mix(in srgb, var(--success, #30d158) 16%, var(--card))"
                : "var(--card)",
              fontSize: 13,
              fontWeight: 800,
              color: complete ? "var(--success, #30d158)" : INK,
              fontFamily: "var(--font-latin)",
            }}
          >
            {complete ? <CheckIcon size={18} /> : num(done, isAr)}
          </span>
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted-strong)" }}>
            {countBadge(item, isAr, tr)}
            {done > 0 && !complete && (
              <span style={{ fontWeight: 500, color: "var(--muted)" }}>
                {" · "}
                {num(done, isAr)}/{num(item.count, isAr)}
              </span>
            )}
            {complete && (
              <span style={{ fontWeight: 700, color: "var(--success, #30d158)" }}>
                {" · "}
                {tr(isAr, "done", "تمّ")}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            dir="auto"
            title={tr(isAr, "Tap for the full reference", "اضغط للمرجع كامل")}
            style={{
              display: "block",
              width: "100%",
              marginTop: 3,
              padding: 0,
              border: "none",
              background: "transparent",
              textAlign: "start",
              cursor: "pointer",
              color: "var(--muted)",
              fontSize: 11.5,
              lineHeight: 1.55,
              ...(expanded
                ? {}
                : {
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                  }),
            }}
          >
            {item.ref || tr(isAr, "see reference", "انظر المرجع")}
          </button>
        </div>

        {(done > 0 || complete) && (
          <button
            type="button"
            onClick={onReset}
            title={tr(isAr, "Reset this dhikr", "تصفير هذا الذكر")}
            style={{
              flex: "0 0 auto",
              border: "1px solid rgba(var(--border-rgb),0.18)",
              background: "transparent",
              color: "var(--muted-strong)",
              borderRadius: 999,
              padding: "6px 10px",
              fontSize: 11,
              fontWeight: 700,
              cursor: "pointer",
              alignSelf: "flex-start",
            }}
          >
            {tr(isAr, "Reset", "تصفير")}
          </button>
        )}
      </div>
    </article>
  );
}
