/**
 * Placeholder shown for the moment a lazily-loaded panel chunk is still
 * downloading (cold cache, slow link, or a chunk fetched right after a deploy).
 *
 * It sits inside the Suspense boundary next to the panel itself, so it only
 * ever appears while the browser is fetching that panel's JavaScript — never on
 * a normal, already-warm open.
 */
import { LoaderIcon } from "./Icons";

export default function ModalChunkFallback({ label = "Loading…" }) {
  return (
    <div
      className="modal-backdrop"
      role="status"
      aria-live="polite"
      aria-busy="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 8000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        className="modal-card"
        style={{
          background: "var(--card)",
          color: "var(--ink)",
          borderRadius: 18,
          padding: "22px 28px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        <LoaderIcon size={18} />
        {label}
      </div>
    </div>
  );
}
