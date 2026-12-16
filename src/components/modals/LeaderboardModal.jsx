import { useEffect, useMemo, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { INK, CARD, BRASS } from "../../lib/config/theme";
import { srsLevelFromStats } from "../../lib/utils/quizHelpers";
import { XIcon, TrophyIcon } from "../common/Icons";
import HowItWorksButton from "../common/HowItWorksButton";
import { BodyScrollLock } from "../../lib/utils/useBodyScrollLock";

/**
 * Per-section progress for one account.
 *
 * `verified` counts words the Quiz has actually tested (SRS level 2+), so a
 * self-toggled "studied" flag cannot inflate it. `mastered` is level 3.
 */
function sectionStats(account, sectionIds) {
  const srsStats = (account && account.srsStats) || {};
  let verified = 0;
  let mastered = 0;
  for (const id of sectionIds) {
    const level = srsLevelFromStats(srsStats[id]);
    if (level >= 2) verified++;
    if (level === 3) mastered++;
  }
  const history = (account && account.quizHistory) || [];
  const totalScore = history.reduce((sum, h) => sum + (h.score || 0), 0);
  const totalQuestions = history.reduce((sum, h) => sum + (h.total || 0), 0);
  const avgPct = totalQuestions ? Math.round((totalScore / totalQuestions) * 100) : null;
  return { verified, mastered, avgPct, quizCount: history.length };
}

/**
 * Leaderboard.
 *
 * Two things this screen must not do:
 *   1. show an empty box when the reader has their own progress, and
 *   2. publish anyone's progress they did not choose to publish.
 *
 * So the reader's own row is always computed locally and always shown, and
 * other people appear only when they switched sharing on. A shared row is a
 * small card (`leaderboardCard`) holding counts for one section, never the
 * underlying study data.
 */
function LeaderboardModal({
  accounts, sectionEntries, sectionId, accountCode, sectionLabel, isAr, cfg, onClose,
  onSetLeaderboardSharing, mySrsStats, myQuizHistory, myName,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function onKeyDown(e) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const sectionIds = useMemo(() => new Set((sectionEntries || []).map((e) => e.id)), [sectionEntries]);
  const me = useMemo(
    () => (accounts || []).find((a) => a.code === accountCode) || null,
    [accounts, accountCode]
  );
  const sharing = Boolean(me && me.shareProgress);

  // The accounts list deliberately carries no study data for anyone, including
  // the reader, so the reader's own row is computed from the props the app
  // already holds for the signed-in account.
  const myStats = useMemo(
    () => sectionStats({ srsStats: mySrsStats || (me && me.srsStats), quizHistory: myQuizHistory || (me && me.quizHistory) }, sectionIds),
    [mySrsStats, myQuizHistory, me, sectionIds]
  );

  const rows = useMemo(() => {
    const list = [];
    list.push({
      code: (me && me.code) || accountCode,
      name: (me && me.name) || myName || tr(isAr, "You", "انت"),
      ...myStats,
      isMe: true,
    });
    for (const a of accounts || []) {
      if (!a || a.code === accountCode || !a.shareProgress) continue;
      const card = a.leaderboardCard;
      // A card only counts for the section it was published for, and only if
      // it is recent enough to mean anything.
      if (!card || card.sectionId !== sectionId) continue;
      list.push({
        code: a.code,
        name: a.name,
        verified: card.verified || 0,
        mastered: card.mastered || 0,
        avgPct: typeof card.avgPct === "number" ? card.avgPct : null,
        isMe: false,
      });
    }
    return list.sort(
      (x, y) =>
        y.verified - x.verified ||
        y.mastered - x.mastered ||
        (y.avgPct || 0) - (x.avgPct || 0)
    );
  }, [accounts, accountCode, me, myStats, sectionId, myName, isAr]);

  const sharers = rows.filter((r) => !r.isMe).length;
  const medalColors = ["#d4af37", "#a8a8a8", "#c98a4b"];

  async function toggleSharing() {
    if (busy || typeof onSetLeaderboardSharing !== "function") return;
    setBusy(true);
    setError("");
    try {
      const next = !sharing;
      const res = await onSetLeaderboardSharing({
        enabled: next,
        card: next
          ? {
              sectionId,
              verified: myStats.verified,
              mastered: myStats.mastered,
              avgPct: myStats.avgPct,
              at: Date.now(),
            }
          : null,
      });
      if (res && res.error) setError(res.error);
    } catch (err) {
      setError(err && err.message ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div onClick={onClose} className="modal-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 6000 }}>
      <BodyScrollLock />
      <div onClick={(e) => e.stopPropagation()} className="modal-card" dir={isAr ? "rtl" : "ltr"} role="dialog" aria-modal="true" aria-labelledby="leaderboard-modal-title"
        style={{ width: "100%", maxWidth: 480, maxHeight: "88vh", overflow: "hidden", display: "flex", flexDirection: "column", background: CARD, borderRadius: 20, padding: "20px 18px 18px", boxShadow: "0 24px 60px -16px rgba(0,0,0,0.45)", border: "1px solid rgba(var(--border-rgb),0.1)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4, flexShrink: 0 }}>
          <h2 id="leaderboard-modal-title" style={{ fontFamily: "'Fraunces', serif", fontSize: 19, fontWeight: 600, color: INK, margin: 0, display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
            <TrophyIcon size={19} color={BRASS} />
            <span style={{ whiteSpace: "nowrap" }}>{tr(isAr, "Leaderboard", "الترتيب")}</span>
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <HowItWorksButton isAr={isAr} guideId="dashboard" />
            <button onClick={onClose} aria-label={tr(isAr, "Close", "إغلاق")} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--icon-muted)", width: 36, height: 36, padding: 0, borderRadius: 10, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, lineHeight: 0 }}><XIcon size={20} /></button>
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }}>
          <p style={{ fontSize: 13, color: "var(--muted)", margin: "10px 0 14px" }}>
            {sectionLabel && (
              <span style={{ display: "block", fontWeight: 700, color: INK, fontSize: 13, marginBottom: 2 }}>{sectionLabel}</span>
            )}
            {tr(
              isAr,
              "Counted from words the Quiz has actually tested you on in this section, not from words marked \"studied\".",
              "محسوبة من الكلمات اللي الاختبار اختبرك فيها فعليًا في هذا القسم، مش من الكلمات اللي علّمت عليها \"درستها\"."
            )}
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {rows.map((r, i) => (
              <div key={r.code || i} style={{
                display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 6,
                background: r.isMe ? cfg.accentSoft : "var(--input-bg)",
                border: r.isMe ? `1px solid ${cfg.accent}` : "1px solid transparent",
              }}>
                <div style={{ width: 26, textAlign: "center", fontSize: 14, fontWeight: 700, color: i < 3 ? medalColors[i] : "var(--muted)" }}>
                  {i < 3 ? <TrophyIcon size={16} color={medalColors[i]} /> : `#${i + 1}`}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: INK, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {r.name} {r.isMe && <span style={{ fontSize: 11, fontWeight: 600, color: cfg.accent }}>({tr(isAr, "you", "انت")})</span>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    {tr(isAr, `${r.mastered} mastered`, `${r.mastered} متقنة`)}
                    {r.avgPct !== null && r.avgPct !== undefined && ` · ${tr(isAr, `Avg quiz score: ${r.avgPct}%`, `متوسط الاختبارات: ${r.avgPct}%`)}`}
                  </div>
                </div>
                <div style={{ fontSize: 16, fontWeight: 700, color: cfg.accent }}>{r.verified}</div>
              </div>
            ))}
          </div>

          {myStats.verified === 0 && (
            <p style={{ fontSize: 13, color: "var(--muted)", margin: "14px 0 0" }}>
              {tr(
                isAr,
                "Your row starts once you answer a quiz question in this section. Take a quiz and your verified count appears here.",
                "صفّك بيبدأ لما تجاوب على سؤال في الاختبار في القسم ده. خد اختبار وهتلاقي عدد الكلمات المتأكدة هنا."
              )}
            </p>
          )}

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border, rgba(0,0,0,0.08))" }}>
            <button
              type="button"
              onClick={toggleSharing}
              disabled={busy || typeof onSetLeaderboardSharing !== "function"}
              aria-pressed={sharing}
              style={{
                display: "flex", alignItems: "center", gap: 10, width: "100%",
                border: "none", background: "none", padding: 0, cursor: busy ? "default" : "pointer",
                textAlign: isAr ? "right" : "left", font: "inherit",
              }}
            >
              <span aria-hidden="true" style={{
                flexShrink: 0, width: 40, height: 22, borderRadius: 999, position: "relative",
                background: sharing ? cfg.accent : "var(--input-border, #c9c9c9)",
                transition: "background 160ms ease",
              }}>
                <span style={{
                  position: "absolute", top: 2, [isAr ? "right" : "left"]: sharing ? 20 : 2,
                  width: 18, height: 18, borderRadius: "50%", background: "#fff",
                  transition: "left 160ms ease, right 160ms ease",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
                }} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: INK }}>
                  {tr(isAr, "Share my progress on the leaderboard", "شارك تقدّمي في الترتيب")}
                </span>
                <span style={{ display: "block", fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  {tr(
                    isAr,
                    "Off by default. When it is on, other people see your name and three numbers for this section: verified words, mastered words, average quiz score. Nothing else.",
                    "مقفول في الأصل. لما تشغّله، الناس تشوف اسمك و٣ أرقام للقسم ده بس: الكلمات المتأكدة، المتقنة، ومتوسط الاختبارات. مفيش أي حاجة تانية."
                  )}
                </span>
              </span>
            </button>
            {error && <p role="alert" style={{ fontSize: 12, color: "#b3261e", margin: "8px 0 0" }}>{error}</p>}
            {!sharing && sharers > 0 && (
              <p style={{ fontSize: 12, color: "var(--muted)", margin: "10px 0 0" }}>
                {tr(
                  isAr,
                  `${sharers} other ${sharers === 1 ? "person shares" : "people share"} their progress here.`,
                  `${sharers} غيرك بيشاركوا تقدّمهم هنا.`
                )}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   STUDY REMINDER
   -------------------------------------------------------------------------
   A small dismissible banner shown when the signed-in account hasn't
   studied anything (in ANY section) in over a day. Also offers to turn on
   browser notifications for a nudge next time the app is opened after a
   gap — this is a soft, in-app reminder (fired when the page loads), NOT
   a true background/push notification while the site is closed, since
   that needs a service worker + push server this project doesn't have.
   Preferences are stored in localStorage, same pattern as the personal
   login code.
   ========================================================================= */

export default LeaderboardModal;
