import { useState, useMemo } from "react";
import { tr } from "../../lib/config/i18n";
import { DownloadIcon, XIcon } from "../common/Icons";
import { daysSinceLastBackup } from "../../lib/utils/backupUtils";

/* =========================================================================
   BACKUP REMINDER BANNER (admins only)
   -------------------------------------------------------------------------
   Nudges an admin to download a full backup (see backupUtils.js) once it's
   been BACKUP_REMINDER_DAYS+ since the last one downloaded on this device,
   or if none has ever been downloaded here. Purely a local, best-effort
   reminder — it has no way to know a co-admin already backed up elsewhere.
   Dismissing snoozes it for the rest of the day, same pattern as the study
   ReminderBanner.
   ========================================================================= */
const BACKUP_REMINDER_DAYS = 7;
// Snooze is kept for a full reminder period, not just the rest of the day:
// dismissing it used to bring the same banner back on the next load and it
// read as a nag that never clears.
const DISMISS_KEY = "twoTongues.backupReminderSnoozedAt";

function recentlySnoozed() {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    if (!t || !Number.isFinite(t)) return false;
    return Date.now() - t < BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;
  } catch (_) {
    return false;
  }
}

export default function BackupReminderBanner({ isAr, cfg, onOpenBackup }) {
  const [dismissed, setDismissed] = useState(recentlySnoozed);

  const days = useMemo(() => daysSinceLastBackup(), []); // null = never backed up on this device

  const shouldShow = !dismissed && (days === null || days >= BACKUP_REMINDER_DAYS);
  if (!shouldShow) return null;

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
  }

  const message = days === null
    ? tr(isAr, "You haven't downloaded a backup on this device yet — worth having one in case anything goes wrong.", "لسه معملتش نسخة احتياطية من الجهاز ده — يفضل يكون عندك واحدة لو حصل أي مشكلة.")
    : tr(isAr, `It's been ${days} days since your last backup download.`, `عدّى ${days} يوم من آخر نسخة احتياطية نزّلتها.`);

  return (
    <div className="backup-reminder-banner" dir={isAr ? "rtl" : "ltr"} style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: cfg.accentSoft, border: `1px solid ${cfg.accent}`, borderRadius: 8, padding: "10px 14px", paddingInlineEnd: 76 }}>
      <DownloadIcon size={17} color={cfg.accent} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 200, fontSize: 13.5, color: "var(--muted-strong)" }}>{message}</span>
      <button type="button" onClick={onOpenBackup} style={{ padding: "6px 12px", fontSize: 13, fontWeight: 700, color: cfg.onAccent || "var(--on-accent, #fff)", background: cfg.accent, border: "none", borderRadius: 6, cursor: "pointer" }}>
        {tr(isAr, "Back up now", "خد نسخة دلوقتي")}
      </button>
      <button type="button" onClick={dismiss} aria-label={tr(isAr, "Dismiss", "إخفاء")} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--icon-muted)", padding: 4 }}>
        <XIcon size={16} />
      </button>
    </div>
  );
}
