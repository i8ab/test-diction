import { useRef, useCallback, useEffect, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { firstLetterKey } from "../../lib/utils/searchUtils";
import { LoaderIcon } from "../common/Icons";
import EntryCard from "../common/EntryCard";
import { isBookEntryId } from "../../lib/state/bookEntries";
import EmptyState from "./EmptyState";

/**
 * Letter rail + paginated word list for the dictionary main view.
 * Letter rail uses seamless circular (infinite) scroll on tablet/desktop —
 * independent from the words list scroll.
 */
export default function WordListPanel({
  railOpen: railOpenProp,
  onRailOpenChange,
  hideRailToggle = false,
  cfg,
  section,
  isAr,
  appIsAr,
  entriesLoaded,
  filtered,
  query,
  studyFilter,
  filtersActive,
  onClearFilters,
  onOpenAdd,
  flatSorted,
  totalWords,
  visibleCount,
  grouped,
  hasMore,
  loadMoreRef,
  loadMore,
  availableLetters,
  jumpTo,
  isAdmin,
  accountCode,
  deviceMode,
  studiedIds,
  favoriteIds,
  accountNameByCode,
  onDelete,
  onEdit,
  onOpenZoom,
  onToggleStudied,
  onToggleFavorite,
  wordPriorities = {},
  onCyclePriority,
  srsDueAt = {},
  exportMarkedIds,
  onToggleExportMark,
}) {
  const letterRefs = useRef({});
  const railRef = useRef(null);
  const railAdjustingRef = useRef(false);
  // Circular (infinite) scroll on tablet/desktop vertical rail — one strip that loops
  const enableCircularRail = deviceMode === "tablet" || deviceMode === "desktop";
  const baseLetters = cfg.letters || [];
  // Render letters twice so the rail can loop seamlessly
  const railLetters = enableCircularRail
    ? [...baseLetters, ...baseLetters]
    : baseLetters;

  function handleJump(letter) {
    if (typeof jumpTo === "function") {
      jumpTo(letter, letterRefs);
      return;
    }
    const el = letterRefs.current[letter];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Seamless loop in both directions (duplicate list technique)
  const handleRailScroll = useCallback(() => {
    if (!enableCircularRail || railAdjustingRef.current) return;
    const el = railRef.current;
    if (!el) return;
    const half = el.scrollHeight / 2;
    if (half <= 0) return;
    if (el.scrollTop >= half) {
      railAdjustingRef.current = true;
      el.scrollTop -= half;
      railAdjustingRef.current = false;
    } else if (el.scrollTop <= 0) {
      railAdjustingRef.current = true;
      el.scrollTop += half;
      railAdjustingRef.current = false;
    }
  }, [enableCircularRail]);

  // Start at the top of the first copy (natural A→Z order)
  useEffect(() => {
    if (!enableCircularRail) return;
    const el = railRef.current;
    if (!el) return;
    const id = requestAnimationFrame(() => {
      railAdjustingRef.current = true;
      el.scrollTop = 0;
      railAdjustingRef.current = false;
    });
    return () => cancelAnimationFrame(id);
  }, [enableCircularRail, section, baseLetters.length]);

  // On a phone the letter strip wrapped to four rows and pushed the first word
  // most of a screen down. It starts folded to a single bar there, and open on
  // the wider layouts where it costs nothing.
  //
  // On a phone the toggle now sits in the shared chip row above the list, next
  // to "Filters & sort", so this panel takes that state from its parent when it
  // is given (railOpen !== undefined) and only owns it otherwise.
  const [ownRailOpen, setOwnRailOpen] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.innerWidth > 700;
  });
  const railControlled = typeof railOpenProp === "boolean";
  const railOpen = railControlled ? railOpenProp : ownRailOpen;
  const setRailOpen = railControlled && typeof onRailOpenChange === "function"
    ? onRailOpenChange
    : setOwnRailOpen;

  return (
    <div className="app-container app-main-row">
      {/* With nothing to show the letter strip is dead weight: on a phone it
          wrapped to four rows and pushed the "no results" card off screen. */}
      {filtered.length > 0 && (railOpen || !hideRailToggle) && (
      <aside
        ref={railRef}
        className={
          "letter-rail" +
          (enableCircularRail ? " letter-rail--circular" : "") +
          (railOpen ? "" : " letter-rail--collapsed")
        }
        aria-label="Alphabet"
        data-section={section}
        style={{ "--letter-accent": cfg.accent }}
        onScroll={enableCircularRail ? handleRailScroll : undefined}
      >
        {!hideRailToggle && (
        <button
          type="button"
          className="letter-rail-toggle"
          onClick={() => setRailOpen((v) => !v)}
          aria-expanded={railOpen}
        >
          {railOpen
            ? tr(isAr, "Hide A–Z", "إخفاء الحروف")
            : tr(isAr, "Jump to a letter", "انتقل لحرف")}
          <span aria-hidden="true" className="letter-rail-toggle-caret">
            {railOpen ? "▴" : "▾"}
          </span>
        </button>
        )}
        {railLetters.map((l, i) => {
          const hasWords = availableLetters.has(l);
          const key = enableCircularRail ? `${l}-${i}` : l;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (hasWords) handleJump(l);
              }}
              disabled={!hasWords}
              className={"letter-rail-btn" + (hasWords ? " has-words" : " no-words")}
              // A screen reader only ever heard "A", "B", "C" from this rail.
              // Say what the button does, and why a letter cannot be used.
              aria-label={
                hasWords
                  ? tr(isAr, `Jump to words starting with ${l}`, `انتقل إلى الكلمات اللي تبدأ بحرف ${l}`)
                  : tr(isAr, `No words start with ${l}`, `مفيش كلمات تبدأ بحرف ${l}`)
              }
              title={
                hasWords
                  ? undefined
                  : isAr
                    ? "لا توجد كلمات بهذا الحرف"
                    : "No words for this letter"
              }
            >
              {l}
            </button>
          );
        })}
      </aside>
      )}

      <div className="word-list-main">
        {!entriesLoaded ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              color: "var(--muted-strong)",
              padding: "30px 0",
            }}
          >
            <LoaderIcon size={18} />
            <span>{tr(isAr, "Loading entries…", "جارٍ تحميل الكلمات…")}</span>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            section={section}
            hasQuery={!!query.trim()}
            hasFilters={studyFilter !== "all" || !!filtersActive}
            totalWords={totalWords}
            onClearFilters={onClearFilters}
            onAdd={onOpenAdd}
            accent={cfg.accent}
            onAccent={cfg.onAccent}
            isAr={appIsAr}
          />
        ) : (
          <>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--entry-gap, 10px)",
              }}
            >
              {flatSorted.slice(0, visibleCount).map((e, idx) => {
                const letterKey = firstLetterKey(e.word, section);
                const prevLetter =
                  idx > 0
                    ? firstLetterKey(flatSorted[idx - 1].word, section)
                    : null;
                const isFirstOfLetter = letterKey && letterKey !== prevLetter;
                const letterCount =
                  (grouped[letterKey] && grouped[letterKey].length) || 0;
                return (
                  <div
                    key={e.id}
                    id={`entry-${e.id}`}
                    data-entry-id={e.id}
                    className={isFirstOfLetter ? "letter-section-anchor" : undefined}
                    ref={
                      isFirstOfLetter
                        ? (el) => {
                            letterRefs.current[letterKey] = el;
                          }
                        : undefined
                    }
                  >
                    {isFirstOfLetter && (
                      <div
                        className="letter-divider"
                        aria-label={letterKey}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          marginTop: idx === 0 ? 0 : 8,
                          marginBottom: 4,
                        }}
                      >
                        <span
                          className="letter-divider-chip"
                          style={{
                            "--letter-accent": cfg.accent,
                            fontFamily:
                              section === "ar-ar"
                                ? "'Amiri', serif"
                                : "'Fraunces', serif",
                          }}
                        >
                          {letterKey}
                        </span>
                        <div className="letter-divider-line" />
                        <span className="letter-divider-count" dir={isAr ? "rtl" : "ltr"}>
                          {letterCount === 1
                            ? tr(isAr, "1 word", "كلمة واحدة")
                            : tr(isAr, `${letterCount} words`, `${letterCount} كلمة`)}
                        </span>
                      </div>
                    )}
                    <EntryCard
                      entry={e}
                      cfg={cfg}
                      isAdmin={isAdmin}
                      isAr={appIsAr}
                      mobileLayout={deviceMode === "mobile"}
                      tabletLayout={deviceMode === "tablet"}
                      canEdit={!isBookEntryId(e.id) && (isAdmin || e.addedBy === accountCode)}
                      onDelete={onDelete}
                      onEdit={onEdit}
                      onOpenZoom={onOpenZoom}
                      isStudied={studiedIds.has(e.id)}
                      onToggleStudied={onToggleStudied}
                      isFavorite={favoriteIds.has(e.id)}
                      onToggleFavorite={onToggleFavorite}
                      priority={Number(wordPriorities[e.id]) || 0}
                      onCyclePriority={onCyclePriority}
                      dueAt={srsDueAt[e.id]}
                      isStudiedEntry={studiedIds.has(e.id)}
                      isMarkedForExport={!!exportMarkedIds && exportMarkedIds.has(e.id)}
                      onToggleExportMark={onToggleExportMark}
                      addedByLabel={
                        e.addedBy
                          ? accountNameByCode[e.addedBy] ||
                            tr(appIsAr, "a former member", "عضو سابق")
                          : tr(appIsAr, "an unknown member", "عضو غير معروف")
                      }
                      editedByLabel={
                        e.editedBy
                          ? accountNameByCode[e.editedBy] ||
                            tr(appIsAr, "a former member", "عضو سابق")
                          : ""
                      }
                    />
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div
                ref={loadMoreRef}
                style={{
                  display: "flex",
                  justifyContent: "center",
                  padding: "10px 0 24px",
                }}
              >
                <button
                  type="button"
                  onClick={() => loadMore()}
                  style={{
                    padding: "9px 18px",
                    fontSize: 13,
                    fontWeight: 600,
                    color: cfg.accent,
                    background: "var(--input-bg)",
                    border: "1px solid rgba(var(--border-rgb),0.2)",
                    borderRadius: 10,
                    cursor: "pointer",
                  }}
                >
                  {tr(
                    isAr,
                    `Load more (${flatSorted.length - visibleCount} left)`,
                    `تحميل المزيد (${flatSorted.length - visibleCount} متبقي)`
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
