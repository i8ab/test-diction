// Unified vertical word card (mobile / tablet / desktop).
// Actions sit in a bottom bar so they never crowd the word row.
// Each action button has an isolated hit target (no oversized tap areas).
import { useState, useEffect, useRef, memo } from "react";
import { tr } from "../../lib/config/i18n";
import { INK, CARD, BRASS } from "../../lib/config/theme";
import { cambridgeUrl } from "../../lib/utils/wordCard";
import { formatDueIn, isSrsDue } from "../../lib/utils/quizHelpers";
import { entryPosList, posLabelForWord, getEntrySenses } from "../../lib/utils/wordTypes";
import { detectDir, detectFont } from "../../lib/utils/searchUtils";
import { entryHasMeaning } from "../../lib/utils/wordQuality";
import {
  ChevronIcon, CheckIcon, StarIcon, EditIcon, TrashIcon, ZoomIcon, FlameIcon,
  EyeIcon, EyeOffIcon, SpeakButton, MoreIcon, DownloadIcon,
} from "./Icons";

/** Compact Cambridge Dictionary crest (shield only — no banner text). */
function CambridgeShieldIcon({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      {/* Shield outline */}
      <path
        d="M12 1.5C12 1.5 3.5 4.2 3.5 4.2V12.8C3.5 19.2 7.8 24.6 12 26.5C16.2 24.6 20.5 19.2 20.5 12.8V4.2S12 1.5 12 1.5Z"
        fill="#1D2A57"
        stroke="#C4A35A"
        strokeWidth="1.2"
      />
      {/* Inner book / open pages hint */}
      <path
        d="M12 7.2V20.2M12 7.2C10.2 6.6 8.2 6.4 7 6.8V18.8C8.2 18.4 10.2 18.6 12 19.2M12 7.2C13.8 6.6 15.8 6.4 17 6.8V18.8C15.8 18.4 13.8 18.6 12 19.2"
        stroke="#E8D5A3"
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Small star / crest jewel */}
      <circle cx="12" cy="12.5" r="1.35" fill="#C4A35A" />
    </svg>
  );
}

function MobilePairChips({ label, pairs, tone = "success" }) {
  const words = (pairs || []).map((p) => (p && (p.word || p.meaning) ? (p.word || p.meaning) : "")).filter(Boolean);
  if (!words.length) return null;
  const color = tone === "danger" ? "var(--danger)" : "var(--success)";
  const bg = tone === "danger"
    ? "color-mix(in srgb, var(--danger) 12%, transparent)"
    : "color-mix(in srgb, var(--success) 12%, transparent)";
  return (
    <div className="entry-pair-chips-block" style={{ marginTop: 10 }} onClick={(e) => e.stopPropagation()}>
      <div style={{ fontSize: 11, fontWeight: 800, color, marginBottom: 6, letterSpacing: "0.02em" }}>{label}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {words.map((w, i) => (
          <span
            key={i}
            style={{
              fontSize: 13,
              fontWeight: 600,
              padding: "6px 11px",
              borderRadius: 999,
              background: bg,
              color: "var(--ink)",
              border: `1px solid color-mix(in srgb, ${color} 28%, transparent)`,
              maxWidth: "100%",
              overflowWrap: "anywhere",
              lineHeight: 1.35,
            }}
          >
            {w}
          </span>
        ))}
      </div>
    </div>
  );
}

function EntryCard({
  entry, cfg, isAdmin, isAr, canEdit, onDelete, onEdit, onOpenZoom,
  isStudied, onToggleStudied, isFavorite, onToggleFavorite, priority = 0, onCyclePriority, dueAt = null, isStudiedEntry = false,
  isMarkedForExport = false, onToggleExportMark,
  addedByLabel, editedByLabel,
  mobileLayout = false, tabletLayout = false,
}) {
  const [confirmDel, setConfirmDel] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenuRef = useRef(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return;
    const onDoc = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) setMoreOpen(false);
    };
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, [moreOpen]);
  const hasDefinition = !!entry.definition;
  const hasExample = !!entry.example || !!(entry.examples && entry.examples.length);
  const hasSynAnt = !!((entry.synonyms && entry.synonyms.length) || (entry.antonyms && entry.antonyms.length));
  
  const dueLabel = (isStudiedEntry || isStudied) && dueAt != null
    ? formatDueIn(dueAt, isAr)
    : (isStudiedEntry || isStudied) && dueAt == null
      ? (isAr ? "مستحق" : "Due")
      : null;
  const dueNow = (isStudiedEntry || isStudied) && (dueAt == null || isSrsDue(entry.id, { [entry.id]: dueAt }));

  const isEnglishWord = cfg.wordDir === "ltr";
  const senses = getEntrySenses(entry);
  // Same layout language as tablet on every device: equal-width icon+label strip.
  // Dimensions only change by device (desktop tighter, phone/tablet roomier).
  const touchy = mobileLayout || tabletLayout;
  // A phone card stacks two words per screen, and the labelled 48px strip spent
  // more of each card on chrome than on the word. On a phone the strip is one
  // 40px row: the primary action keeps its label, the other two become icons
  // (each still has its aria-label and title). Wider layouts keep the labels.
  const compactActions = mobileLayout;
  const actionMinH = compactActions ? 40 : tabletLayout ? 48 : 44;
  const actionPad = compactActions ? "0 10px" : touchy ? "8px 4px" : "6px 2px";
  const actionRadius = touchy ? 12 : 10;
  const iconSize = touchy ? 18 : 16;

  // One row per action, not a grid of tiles. The panel holds between two and
  // six actions depending on who is signed in, and a two-column grid left the
  // odd one alone in a half-empty row.
  const moreTileStyle = (active, extra) => ({
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    minHeight: 44,
    padding: "9px 12px",
    width: "100%",
    boxSizing: "border-box",
    border: "none",
    borderTop: "1px solid rgba(var(--border-rgb),0.09)",
    borderRadius: 0,
    background: active
      ? "color-mix(in srgb, var(--accent-1) 10%, transparent)"
      : "transparent",
    color: active ? "var(--accent-1)" : "var(--ink)",
    fontSize: 13.5,
    fontWeight: 700,
    textAlign: "start",
    cursor: "pointer",
    ...extra,
  });

  // Cambridge + speak + chevron: same control *type* as mobile on every device
  // (rounded chip with background, clustered at the far end of the word row).
  // Absolute size grows with the screen: phone → tablet → desktop.
  const ctrlIcon = mobileLayout ? 16 : tabletLayout ? 18 : 20;
  const chevronIcon = mobileLayout ? 14 : tabletLayout ? 15 : 17;
  const ctrlHit = mobileLayout ? 36 : tabletLayout ? 40 : 44;
  const chevronHit = mobileLayout ? 28 : tabletLayout ? 32 : 36;
  const wordFontSize = mobileLayout ? 16 : tabletLayout ? 18 : 19;
  const ctrlGap = mobileLayout ? 4 : tabletLayout ? 5 : 6;
  const ctrlRadius = mobileLayout ? 11 : tabletLayout ? 12 : 13;
  // Shared chip look (matches mobile pronounce buttons)
  const ctrlChipStyle = {
    flexShrink: 0,
    width: ctrlHit,
    height: ctrlHit,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: ctrlRadius,
    background: "var(--input-bg)",
    border: "1px solid rgba(var(--border-rgb), 0.12)",
    boxSizing: "border-box",
    padding: 0,
    margin: 0,
    color: "var(--icon-muted)",
    textDecoration: "none",
    cursor: "pointer",
  };

  const actionBtnBase = {
    border: "none",
    background: "var(--input-bg)",
    color: "var(--icon-muted)",
    padding: actionPad,
    margin: 0,
    cursor: "pointer",
    display: "inline-flex",
    // The compact strip is one line of icon+label, so it lays out as a row.
    flexDirection: compactActions ? "row" : "column",
    alignItems: "center",
    justifyContent: "center",
    gap: compactActions ? 6 : touchy ? 3 : 2,
    flex: "1 1 0",
    minWidth: 0,
    minHeight: actionMinH,
    height: "auto",
    borderRadius: actionRadius,
    fontSize: 10,
    fontWeight: 700,
    fontFamily: "inherit",
    lineHeight: 1.1,
    WebkitTapHighlightColor: "transparent",
    touchAction: "manipulation",
    position: "relative",
    zIndex: 1,
    boxSizing: "border-box",
  };

  function renderMeaning() {
    // Arabic meaning word in green (e.g. قلم). The word-type chip already sits
    // next to the headword, so repeating it here printed "Noun" twice.
    const list = senses.length ? senses : (entry.meaning ? [{ id: "main", pos: entry.pos || "", meaning: entry.meaning }] : []);
    if (!list.length) return null;
    // A part of speech belongs to the entry, not to each meaning: when every
    // meaning carries the same one it is printed once beside the headword, so a
    // word with three noun meanings does not read "n · n · n" down the card.
    const posSet = new Set(list.map((s) => String(s.pos || "").trim()).filter(Boolean));
    const mixedPos = posSet.size > 1;
    return (
      <span dir="rtl" lang="ar" style={{ fontFamily: cfg.meaningFont, fontSize: touchy ? 20 : 18, lineHeight: 1.55, unicodeBidi: "isolate", display: "inline-block", paddingBlock: 2 }}>
        {list.map((s, i) => (
          <span key={s.id || i} style={list.length > 1 ? { display: "inline-block", whiteSpace: "nowrap" } : undefined}>
            {i > 0 ? (
              // The separator used to be var(--muted) at 75% opacity, which on
              // a dark theme is invisible: two senses read as one run of text
              // ("يلعب مسرحية" instead of two meanings).
              <span style={{ color: "var(--muted-strong)", fontWeight: 600, margin: "0 8px" }}>·</span>
            ) : null}
            {/* One meaning reads as the headword's Arabic followed by its
                glosses, joined: "مطلق - بات - لا يقبل التأويل". The headword is
                printed once and never in front of each gloss; the entry builder
                has already dropped a gloss that repeats it. */}
            <span className="entry-meaning-text" style={{ color: "#22c55e", fontWeight: 700 }}>
              {[s.meaning, ...(Array.isArray(s.glosses) ? s.glosses : [])].filter(Boolean).join(" - ")}
            </span>
            {list.length > 1 && mixedPos && s.pos ? (
              // Each sense carries its own part of speech when the entry has
              // more than one, so it is shown next to the sense it belongs to
              // instead of only in the chips beside the headword. The space is
              // a real one: on a mixed Arabic/Latin line the inline margin was
              // swallowed and the label read "يلعبVerb".
              <>
                {" "}
                <span style={{ color: "var(--muted-strong)", fontSize: 11.5, fontWeight: 600, display: "inline-block" }}>
                  {posLabelForWord(s.pos, entry.word)}
                </span>
              </>
            ) : null}
          </span>
        ))}
      </span>
    );
  }

  /**
   * The word family, on the card itself.
   *
   * The derived forms used to be cards of their own; they now live inside the
   * card of the word they come from, and a family nobody can see is the same as
   * a word that disappeared. One quiet line under the meanings says which forms
   * are in here, with their part of speech and their Arabic.
   */
  function renderFamily() {
    const fam = Array.isArray(entry.family) ? entry.family.filter((f) => f && f.word) : [];
    if (!fam.length) return null;
    return (
      <div
        style={{
          marginTop: 6,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          maxWidth: "100%",
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: "var(--muted-strong)" }}>
          {isAr ? "العائلة:" : "Family:"}
        </span>
        {fam.map((f, i) => (
          <span
            key={`${f.word}-${i}`}
            dir="ltr"
            style={{
              display: "inline-flex",
              alignItems: "baseline",
              gap: 4,
              padding: "2px 8px",
              borderRadius: 999,
              border: "1px solid rgba(var(--border-rgb), 0.18)",
              background: "color-mix(in srgb, var(--card, #fff) 88%, var(--accent, #0f6f6c) 12%)",
              fontSize: 12.5,
              lineHeight: 1.5,
              whiteSpace: "nowrap",
              maxWidth: "100%",
            }}
          >
            <span style={{ fontWeight: 600, color: "var(--text, inherit)" }}>{f.word}</span>
            {f.pos ? (
              <span style={{ fontSize: 10.5, fontWeight: 600, color: "var(--muted-strong)" }}>{f.pos}</span>
            ) : null}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div
      className={
        "lift-hover entry-card entry-card--stack" +
        (mobileLayout ? " entry-card--mobile" : "") +
        (tabletLayout ? " entry-card--tablet" : "")
      }
      dir={cfg.dir}
      style={{
        /* background owned by CSS (card surface + clarity) — do NOT set background here
           or it forces solid and breaks data-card-clarity="clear" especially on mobile scroll */
        border: "1px solid rgba(var(--border-rgb),0.12)",
        borderInlineStart: `4px solid ${isStudied ? "var(--success)" : cfg.accent}`,
        borderRadius: touchy ? 16 : 12,
        padding: touchy
          ? "10px 12px 8px"
          : "var(--entry-pad-y, 8px) var(--entry-pad-x, 12px) calc(var(--entry-pad-y, 8px) - 2px)",
        display: "flex",
        flexDirection: "column",
        gap: 0,
        animation: "fadeInUp 0.35s ease both",
        contentVisibility: "auto",
        containIntrinsicSize: "0 132px",
      }}
    >
      {/* Content — expands on tap; actions are outside this zone */}
      <div
        style={{
          cursor: "pointer",
          minWidth: 0,
          WebkitTapHighlightColor: "transparent",
          outline: "none",
          background: "transparent",
          userSelect: "none",
          WebkitUserSelect: "none",
          touchAction: "manipulation",
        }}
        onClick={(e) => {
          setOpen((o) => !o);
          // Drop focus after tap so mobile browsers don't leave a blue/teal wash
          try { e.currentTarget.blur(); } catch (_) {}
        }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
      >
        {/* Word row: word + POS on the start side; Cambridge / speak / chevron on the far end */}
        <div className="entry-card-word-row" style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <span
            className="entry-card-word"
            dir={cfg.wordDir}
            style={{
              fontFamily: cfg.wordFont,
              fontSize: wordFontSize,
              fontWeight: 700,
              color: INK,
              lineHeight: 1.25,
              flex: "0 1 auto",
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            {entry.word}
          </span>
          {dueLabel && (
            // A review-due marker, not a second badge competing with the part
            // of speech: a dot and a word, in the app's own accent instead of
            // the system red and blue pills it used to borrow.
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11,
                fontWeight: 700,
                color: dueNow ? "var(--accent-1)" : "var(--muted)",
                lineHeight: 1.3,
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
              title={tr(isAr, "Next review", "المراجعة القادمة")}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  flexShrink: 0,
                  background: dueNow ? "var(--accent-1)" : "rgba(var(--border-rgb),0.45)",
                }}
              />
              {dueNow ? (isAr ? "الآن" : "Now") : dueLabel}
            </span>
          )}
          {/* POS chips sit beside the word */}
          {entryPosList(entry).length > 0 && (
            <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 3, flex: "0 1 auto", minWidth: 0 }}>
              {entryPosList(entry).map((p) => (
                <span
                  key={p}
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: 999,
                    background: "color-mix(in srgb, var(--accent-1) 14%, transparent)",
                    color: "var(--accent-1)",
                    border: "1px solid color-mix(in srgb, var(--accent-1) 35%, transparent)",
                    lineHeight: 1.3,
                    whiteSpace: "nowrap",
                  }}
                >
                  {posLabelForWord(p, entry.word)}
                </span>
              ))}
            </span>
          )}
          {/* Spacer pushes controls to the far edge (right in LTR, left in RTL) */}
          <span style={{ flex: "1 1 0", minWidth: 8 }} aria-hidden="true" />
          {/* Cambridge + speak + chevron — same chip cluster as mobile, scales with screen */}
          <span
            className="entry-card-controls"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: ctrlGap,
              flexShrink: 0,
            }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {isEnglishWord && (
              <a
                href={cambridgeUrl(entry.word)}
                target="_blank"
                rel="noopener noreferrer"
                title={tr(isAr, "Cambridge Dictionary", "قاموس كامبريدج")}
                aria-label={tr(
                  isAr,
                  `Open "${entry.word}" in Cambridge Dictionary`,
                  `افتح "${entry.word}" في قاموس كامبريدج`
                )}
                className="lift-hover entry-cam-link"
                style={ctrlChipStyle}
              >
                <CambridgeShieldIcon size={ctrlIcon} />
              </a>
            )}
            {isEnglishWord && (
              <span className="entry-speak-slot" style={ctrlChipStyle}>
                <SpeakButton
                  text={entry.word}
                  dir={cfg.wordDir}
                  isAr={isAr}
                  size={ctrlIcon}
                  style={{
                    width: "100%",
                    height: "100%",
                    padding: 0,
                    margin: 0,
                    border: "none",
                    background: "transparent",
                    color: "var(--icon-muted)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: ctrlRadius,
                    cursor: "pointer",
                  }}
                />
              </span>
            )}
            <span
              className="entry-chevron-slot"
              style={{
                ...ctrlChipStyle,
                width: chevronHit,
                height: chevronHit,
                background: "transparent",
                border: "none",
              }}
            >
              <ChevronIcon
                size={chevronIcon}
                color={cfg.accent}
                style={{
                  transition: "transform 0.15s",
                  transform: open ? "rotate(90deg)" : "none",
                }}
              />
            </span>
          </span>
        </div>

        {/* Meanings visible on every layout (phone / tablet / PC) — Arabic + green POS */}
        <div style={{ marginTop: 4 }}>{renderMeaning()}</div>
        {renderFamily()}

        {/* A word added from the extract screen without a meaning. It is in the
            dictionary, but it cannot be asked about until someone writes one,
            so the card says so instead of looking like any other row. */}
        {!entryHasMeaning(entry) && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                fontWeight: 700,
                color: "#8a5a0f",
                background: "rgba(201,130,26,0.14)",
                borderRadius: 8,
                padding: "4px 8px",
              }}
            >
              {tr(isAr, "No meaning yet", "من غير معنى")}
            </span>
          </div>
        )}

        {(isStudied || isFavorite) && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            {isStudied && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 700, color: "var(--success)", background: "var(--success-bg)", borderRadius: 8, padding: "4px 8px" }}>
                <CheckIcon size={11} /> {tr(isAr, "Studied", "تمت الدراسة")}
              </span>
            )}
            {isFavorite && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 700, color: BRASS, background: `color-mix(in srgb, ${BRASS} 14%, transparent)`, borderRadius: 8, padding: "4px 8px" }}>
                <StarIcon size={11} fill={BRASS} /> {tr(isAr, "Favorite", "مفضلة")}
              </span>
            )}
          </div>
        )}

        {open && (
          <div className="entry-card-expanded" style={{ marginTop: 8 }} onClick={(e) => e.stopPropagation()}>
            {/* Full definition/examples: hidden via .entry-longform until Zoom — no redundant hints */}
            <div className="entry-longform">
              {senses.length > 1
                ? senses.map((s, i) => {
                    const sHasContent = !!(s.definition || (s.examples && s.examples.length) || s.notes);
                    if (!sHasContent) return null;
                    return (
                      <div key={s.id || i} style={{ marginTop: i > 0 ? 10 : 8, paddingTop: i > 0 ? 8 : 0, borderTop: i > 0 ? "1px dashed rgba(var(--border-rgb),0.18)" : "none" }}>
                        <div style={{ fontSize: 11, fontWeight: 800, color: "var(--muted-strong)", marginBottom: 3 }}>
                          {[s.pos ? posLabelForWord(s.pos, entry.word) : null, s.meaning].filter(Boolean).join(" · ")}
                        </div>
                        {!!s.definition && (
                          <p dir={detectDir(s.definition)} style={{ fontFamily: detectFont(s.definition), fontSize: 13, color: "var(--muted-strong)", margin: "2px 0 0", lineHeight: 1.6 }}>
                            {s.definition}
                          </p>
                        )}
                        {!!(s.examples && s.examples.length) &&
                          s.examples.map((ex, ei) => (
                            <p key={ei} dir={cfg.wordDir} style={{ fontFamily: cfg.wordFont, fontSize: 13, fontStyle: "italic", color: "var(--muted)", margin: "4px 0 0", lineHeight: 1.6 }}>
                              “{ex}”
                            </p>
                          ))}
                        {!!s.notes && (
                          <p dir={detectDir(s.notes)} style={{ fontFamily: detectFont(s.notes), fontSize: 12.5, color: "var(--muted)", margin: "4px 0 0", lineHeight: 1.6 }}>
                            {tr(isAr, "Note: ", "ملاحظة: ")}{s.notes}
                          </p>
                        )}
                      </div>
                    );
                  })
                : (
                  <>
                    {hasDefinition && (
                      <p dir={detectDir(entry.definition)} style={{ fontFamily: detectFont(entry.definition), fontSize: 13, color: "var(--muted-strong)", margin: "8px 0 0", lineHeight: 1.6 }}>
                        {entry.definition}
                      </p>
                    )}
                    {!!entry.example && (
                      <p dir={cfg.wordDir} style={{ fontFamily: cfg.wordFont, fontSize: 13, fontStyle: "italic", color: "var(--muted)", margin: "6px 0 0", lineHeight: 1.6 }}>
                        “{entry.example}”
                      </p>
                    )}
                    {!!(entry.examples && entry.examples.length) &&
                      entry.examples.map((ex, i) => (
                        <p key={i} dir={cfg.wordDir} style={{ fontFamily: cfg.wordFont, fontSize: 13, fontStyle: "italic", color: "var(--muted)", margin: "4px 0 0", lineHeight: 1.6 }}>
                          “{ex}”
                        </p>
                      ))}
                    {!!entry.notes && (
                      <p dir={detectDir(entry.notes)} style={{ fontFamily: detectFont(entry.notes), fontSize: 12.5, color: "var(--muted)", margin: "6px 0 0", lineHeight: 1.6 }}>
                        {tr(isAr, "Note: ", "ملاحظة: ")}{entry.notes}
                      </p>
                    )}
                  </>
                )}
            </div>

            {/* Synonyms + antonyms chips visible on EVERY layout */}
            <MobilePairChips label={tr(isAr, "Synonyms", "مرادفات")} pairs={entry.synonyms} tone="success" />
            <MobilePairChips label={tr(isAr, "Antonyms", "مضادات")} pairs={entry.antonyms} tone="danger" />

            {isAdmin && (
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
                {tr(isAr, `added by ${addedByLabel}`, `أضافها ${addedByLabel}`)}
                {entry.editedBy && editedByLabel && <span> · {tr(isAr, `edited by ${editedByLabel}`, `عدّلها ${editedByLabel}`)}</span>}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Action bar — Study + Zoom primary; More expands a full panel (never clipped) */}
      <div
        className={"entry-action-bar" + (compactActions ? " entry-action-bar--compact" : "")}
        ref={moreMenuRef}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          marginTop: 12,
          paddingTop: 10,
          borderTop: "1px solid rgba(var(--border-rgb),0.12)",
          width: "100%",
        }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="entry-action-primary-row"
          style={{
            display: "flex",
            flexWrap: "nowrap",
            gap: touchy ? 8 : 6,
            width: "100%",
            alignItems: "stretch",
            justifyContent: compactActions ? "flex-end" : "stretch",
          }}
        >
          <button
            type="button"
            className="entry-action-btn entry-action-primary"
            style={{
              ...actionBtnBase,
              flex: compactActions ? "0 0 auto" : 1,
              color: isStudied ? "var(--success)" : "var(--ink)",
              background: isStudied
                ? "color-mix(in srgb, var(--success) 14%, var(--input-bg))"
                : "var(--input-bg)",
              border: isStudied
                ? "1px solid color-mix(in srgb, var(--success) 35%, transparent)"
                : "1px solid rgba(var(--border-rgb),0.12)",
              fontWeight: 700,
            }}
            onClick={(e) => { e.stopPropagation(); setMoreOpen(false); onToggleStudied(entry.id); }}
            aria-pressed={isStudied}
            aria-label={isStudied ? tr(isAr, "Studied", "متذاكرة") : tr(isAr, "Study", "دراسة")}
            title={isStudied ? tr(isAr, "Studied", "متذاكرة") : tr(isAr, "Study", "دراسة")}
          >
            {isStudied ? <EyeIcon size={iconSize} /> : <EyeOffIcon size={iconSize} />}
            <span>{isStudied ? tr(isAr, "Studied", "متذاكرة") : tr(isAr, "Study", "دراسة")}</span>
          </button>
          <button
            type="button"
            className={
              "entry-action-btn entry-action-primary" +
              (compactActions ? " entry-action-btn--icon" : "")
            }
            style={{
              ...actionBtnBase,
              flex: compactActions ? "0 0 auto" : 1,
              color: "var(--ink)",
              fontWeight: 700,
            }}
            onClick={(e) => { e.stopPropagation(); setMoreOpen(false); onOpenZoom(entry.id); }}
            aria-label={tr(isAr, "Zoom", "تكبير")}
            title={tr(isAr, "Zoom", "تكبير")}
          >
            <ZoomIcon size={iconSize} />
            {!compactActions && <span>{tr(isAr, "Zoom", "تكبير")}</span>}
          </button>
          <button
            type="button"
            className={
              "entry-action-btn entry-action-more" +
              (compactActions ? " entry-action-btn--icon" : "")
            }
            style={{
              ...actionBtnBase,
              flex: "0 0 auto",
              minWidth: compactActions ? undefined : touchy ? 56 : 52,
              color: moreOpen ? "var(--accent-1)" : "var(--icon-muted)",
              background: moreOpen
                ? "color-mix(in srgb, var(--accent-1) 14%, var(--input-bg))"
                : "var(--input-bg)",
              border: moreOpen
                ? "1px solid color-mix(in srgb, var(--accent-1) 40%, transparent)"
                : "1px solid rgba(var(--border-rgb),0.12)",
              fontWeight: 700,
            }}
            onClick={(e) => { e.stopPropagation(); setMoreOpen((v) => !v); setConfirmDel(false); }}
            aria-expanded={moreOpen}
            aria-controls={`entry-more-panel-${entry.id}`}
            aria-label={tr(isAr, "More actions", "المزيد")}
            title={tr(isAr, "More", "المزيد")}
          >
            <MoreIcon size={iconSize} />
            {!compactActions && <span>{tr(isAr, "More", "المزيد")}</span>}
          </button>
        </div>

        {moreOpen && (
          <div
            id={`entry-more-panel-${entry.id}`}
            role="menu"
            className="entry-more-panel"
            style={{
              marginTop: 8,
              padding: "2px 4px",
              borderRadius: 14,
              background: "color-mix(in srgb, var(--input-bg) 88%, var(--card))",
              border: "1px solid rgba(var(--border-rgb),0.12)",
              display: "flex",
              flexDirection: "column",
              gap: 0,
              width: "100%",
              boxSizing: "border-box",
              overflow: "hidden",
              animation: "entryMoreIn 0.2s cubic-bezier(0.22,1,0.36,1) both",
            }}
          >
            <button
              type="button"
              role="menuitem"
              className="entry-more-tile"
              style={moreTileStyle(isFavorite)}
              onClick={(e) => { e.stopPropagation(); onToggleFavorite(entry.id); }}
            >
              <StarIcon size={17} fill={isFavorite ? BRASS : "none"} />
              <span>{tr(isAr, "Favorite", "مفضلة")}</span>
              {isFavorite && <span className="entry-more-dot" aria-hidden="true" />}
            </button>
            {typeof onCyclePriority === "function" && (
              <button
                type="button"
                role="menuitem"
                className="entry-more-tile"
                style={moreTileStyle(priority > 0)}
                onClick={(e) => { e.stopPropagation(); onCyclePriority(entry.id); }}
              >
                <FlameIcon size={17} />
                <span>{
                  priority === 3 ? tr(isAr, "High", "عالية")
                  : priority === 2 ? tr(isAr, "Medium", "متوسطة")
                  : priority === 1 ? tr(isAr, "Low", "منخفضة")
                  : tr(isAr, "Priority", "أولوية")
                }</span>
              </button>
            )}
            {typeof onToggleExportMark === "function" && (
              <button
                type="button"
                role="menuitem"
                className="entry-more-tile"
                style={moreTileStyle(isMarkedForExport)}
                onClick={(e) => { e.stopPropagation(); onToggleExportMark(entry.id); }}
              >
                <DownloadIcon size={16} />
                <span>{isMarkedForExport ? tr(isAr, "Added to PDF", "أُضيفت لـ PDF") : tr(isAr, "Add to PDF", "إضافة لـ PDF")}</span>
                {isMarkedForExport && <span className="entry-more-dot" aria-hidden="true" />}
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                role="menuitem"
                className="entry-more-tile"
                style={moreTileStyle(false)}
                onClick={(e) => { e.stopPropagation(); setMoreOpen(false); onEdit(entry.id); }}
              >
                <EditIcon size={16} />
                <span>{tr(isAr, "Edit", "تعديل")}</span>
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                role="menuitem"
                className="entry-more-tile"
                style={moreTileStyle(confirmDel, {
                  color: confirmDel ? "var(--danger)" : "var(--muted-strong)",
                  borderTop: "1px solid rgba(var(--border-rgb),0.14)",
                  background: confirmDel
                    ? "color-mix(in srgb, var(--danger) 12%, transparent)"
                    : "transparent",
                })}
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirmDel) { onDelete(entry.id); setMoreOpen(false); setConfirmDel(false); }
                  else setConfirmDel(true);
                }}
                onBlur={() => setConfirmDel(false)}
              >
                <TrashIcon size={16} />
                <span>{confirmDel ? tr(isAr, "Confirm delete", "تأكيد الحذف") : tr(isAr, "Delete", "حذف")}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Card props include handlers that the list rebuilds on every render, so the
 * default shallow memo saw a new prop every time and re-rendered every card in
 * the list on each keystroke, filter or toggle. Handlers are skipped here: they
 * act on the entry the card was built from, and every prop that decides what
 * the card shows is still compared by value.
 */
function sameCardProps(prev, next) {
  for (const key of Object.keys(next)) {
    if (typeof next[key] === "function") continue;
    if (prev[key] !== next[key]) return false;
  }
  for (const key of Object.keys(prev)) {
    if (key in next) continue;
    if (typeof prev[key] !== "function") return false;
  }
  return true;
}

export default memo(EntryCard, sameCardProps);
