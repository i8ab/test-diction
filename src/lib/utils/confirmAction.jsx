/**
 * An in-app confirmation, for actions that used to call window.confirm.
 *
 * window.confirm is not dependable: a browser, an embedded webview or an
 * automation surface can suppress native dialogs, and then the answer comes
 * back false with nothing shown. "Delete all words" then did nothing at all,
 * silently. This renders the app's own card instead and always answers.
 */
import { createRoot } from "react-dom/client";

let open = null;

export function confirmAction({
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = false,
  isAr = false,
} = {}) {
  // One at a time: a second request while the first is open replaces it.
  if (open) open(false);

  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    const finish = (answer) => {
      try {
        root.unmount();
      } catch (_) {}
      try {
        host.remove();
      } catch (_) {}
      if (open === finish) open = null;
      resolve(answer);
    };
    open = finish;

    const cancel = isAr ? "إلغاء" : "Cancel";
    const confirm = confirmLabel || (isAr ? "تأكيد" : "Confirm");

    root.render(
      <div
        className="modal-backdrop"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 9500,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) finish(false);
        }}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={title || confirm}
          className="modal-card"
          style={{
            width: "100%",
            maxWidth: 380,
            background: "var(--card)",
            color: "var(--ink)",
            borderRadius: 16,
            padding: 18,
            boxShadow: "0 20px 50px -12px rgba(0,0,0,0.45)",
            border: "1px solid rgba(var(--border-rgb),0.16)",
          }}
        >
          {title ? (
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 8 }}>{title}</div>
          ) : null}
          <div style={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--muted-strong)" }}>{message}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button
              type="button"
              onClick={() => finish(false)}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 12,
                border: "1px solid rgba(var(--border-rgb),0.2)",
                background: "var(--card)",
                color: "var(--ink)",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {cancelLabel || cancel}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => finish(true)}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 12,
                border: "none",
                background: danger ? "var(--danger, #e5484d)" : "var(--accent-1)",
                color: "#fff",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {confirm}
            </button>
          </div>
        </div>
      </div>
    );
  });
}
