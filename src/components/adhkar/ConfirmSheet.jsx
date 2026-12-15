import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";

/** Small "are you sure?" sheet — counters are only ever cleared on purpose. */
export default function ConfirmSheet({ isAr, title, body, onCancel, onConfirm }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z_INDEX.CRITICAL,
        background: "rgba(0,0,0,0.42)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 340,
          background: "var(--card)",
          borderRadius: 18,
          padding: 18,
          boxShadow: "0 30px 70px -30px rgba(0,0,0,0.6)",
          border: "1px solid rgba(var(--border-rgb),0.14)",
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: INK }}>{title}</h3>
        <p style={{ margin: "8px 0 16px", fontSize: 13, lineHeight: 1.6, color: "var(--muted-strong)" }}>
          {body}
        </p>
        <div style={{ display: "flex", gap: 10 }}>
          <button
            type="button"
            onClick={onCancel}
            style={{
              flex: 1,
              padding: "11px 12px",
              borderRadius: 12,
              border: "1px solid rgba(var(--border-rgb),0.2)",
              background: "transparent",
              color: INK,
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {tr(isAr, "Cancel", "إلغاء")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            style={{
              flex: 1,
              padding: "11px 12px",
              borderRadius: 12,
              border: "none",
              background: "var(--danger, #ff3b30)",
              color: "#fff",
              fontSize: 14,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            {tr(isAr, "Reset", "تصفير")}
          </button>
        </div>
      </div>
    </div>
  );
}
