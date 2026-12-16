import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { CheckIcon, PlusIcon } from "../common/Icons";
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

      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        dir="rtl"
        lang="ar"
        title={tr(isAr, "Tap for the full reference", "اضغط للمرجع كامل")}
        style={{
          display: expanded ? "block" : "-webkit-box",
          width: "100%",
          margin: "8px 0 0",
          padding: 0,
          border: "none",
          background: "transparent",
          textAlign: "right",
          cursor: "pointer",
          color: "var(--muted)",
          fontSize: 11.5,
          lineHeight: 1.6,
          fontFamily: "var(--font-arabic)",
          ...(expanded
            ? {}
            : { overflow: "hidden", textOverflow: "ellipsis", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }),
        }}
      >
        {/* The line under a dhikr is Arabic in both interface languages. */}
        <span style={{ fontWeight: 700 }}>المصدر: </span>
        {item.refAr || "حصن المسلم"}
      </button>

      <div
        style={{
          marginTop: 12,
          paddingTop: 10,
          borderTop: "1px dashed rgba(var(--border-rgb),0.14)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <button
          type="button"
          onClick={onCount}
          disabled={complete}
          aria-label={tr(
            isAr,
            complete ? "Counted" : `Count this dhikr, ${item.count} in total`,
            complete ? "تمّ العدد" : `عُدّ هذا الذكر، العدد ${num(item.count, true)}`
          )}
          style={{
            position: "relative",
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            // Label and count belong together: at opposite ends of a wide
            // button the count read as a separate number floating far from the
            // thing it counts. The fill behind still shows progress.
            justifyContent: "flex-start",
            gap: 10,
            padding: "11px 14px",
            borderRadius: 12,
            cursor: complete ? "default" : "pointer",
            overflow: "hidden",
            background: complete
              ? "color-mix(in srgb, var(--success, #30d158) 14%, var(--card))"
              : "color-mix(in srgb, var(--accent-1) 8%, var(--card))",
            border: complete
              ? "1px solid color-mix(in srgb, var(--success, #30d158) 42%, transparent)"
              : "1px solid color-mix(in srgb, var(--accent-1) 34%, transparent)",
            WebkitTapHighlightColor: "transparent",
            touchAction: "manipulation",
          }}
        >
          {/* progress fill, from the reading start edge */}
          <span
            aria-hidden
            style={{
              position: "absolute",
              insetInlineStart: 0,
              top: 0,
              bottom: 0,
              width: `${pct}%`,
              background: complete
                ? "color-mix(in srgb, var(--success, #30d158) 22%, transparent)"
                : "color-mix(in srgb, var(--accent-1) 16%, transparent)",
              transition: "width 0.25s ease",
            }}
          />
          <span
            style={{
              position: "relative",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 13,
              fontWeight: 800,
              color: complete ? "var(--success, #30d158)" : "var(--accent-1)",
            }}
          >
            {complete ? <CheckIcon size={16} /> : <PlusIcon size={16} />}
            {complete ? tr(isAr, "Done", "تمّ") : tr(isAr, "Count", "سبّح")}
          </span>
          {/* Latin digits in an isolated LTR run: Arabic-Indic digits are
              bidi-neutral and the pair could be reordered in an Arabic line,
              so "0 / 1" is what keeps counted and target in their places. */}
          <span
            dir="ltr"
            style={{
              position: "relative",
              unicodeBidi: "isolate",
              fontFamily: "var(--font-latin)",
              fontSize: 14,
              fontWeight: 800,
              color: INK,
              whiteSpace: "nowrap",
            }}
          >
            {num(done, false)} / {num(item.count, false)}
          </span>
        </button>

        {done > 0 && (
          <button
            type="button"
            onClick={onReset}
            title={tr(isAr, "Reset this dhikr", "تصفير هذا الذكر")}
            style={{
              flex: "0 0 auto",
              border: "1px solid rgba(var(--border-rgb),0.18)",
              background: "transparent",
              color: "var(--muted-strong)",
              borderRadius: 12,
              padding: "10px 12px",
              fontSize: 11.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {tr(isAr, "Reset", "تصفير")}
          </button>
        )}
      </div>
    </article>
  );
}
