import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { Z_INDEX } from "../../lib/config/zIndex";
import { useBodyScrollLock } from "../../lib/utils/useBodyScrollLock";
import { tr } from "../../lib/config/i18n";
import {
  ChevronIcon, XIcon, TrophyIcon, StatsIcon, QuizIcon, LayersIcon,
  DownloadIcon, UploadIcon, LoaderIcon, ClockIcon, CalendarIcon, CheckIcon, FlameIcon,
  MicIcon, StarIcon, WandIcon, MoreIcon, BookIcon, MoonIcon,
  QuranIcon, DuaIcon, HeartIcon, TargetIcon, MedalIcon, ListChecksIcon,
  MessageIcon, FileTextIcon, ShuffleIcon, PenLineIcon, SparklesIcon,
  GaugeIcon, LibraryIcon, SwordsIcon, ScanTextIcon, HistoryIcon, ReportIcon,
  TrashIcon, SearchIcon,
} from "../common/Icons";
import { preloadToolByKey } from "../modals/lazyModals";


/**
 * قائمة "المزيد" — منظمة في فئات واضحة مع عناوين فرعية.
 * تدعم العرض كـ bottom sheet على الشاشات الضيقة ولوحة مثبتة على سطح المكتب.
 */

function useIsCompact() {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 768px)").matches : false
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = () => setCompact(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    mq.addListener?.(onChange);
    return () => {
      mq.removeEventListener?.("change", onChange);
      mq.removeListener?.(onChange);
    };
  }, []);
  return compact;
}

export default function ToolsMenu({
  onBeforeOpenTool,
  accent,
  onLeaderboard,
  onStats,
  onQuiz,
  onElMoasser,
  onFlashcards,
  onTimer,
  onCalendar,
  onTodo,
  onDayAchievements,
  onGoals,
  onQuickReview,
  onDictation,
  onAchievements,
  onRandomWord,
  onExport,
  exportDisabled,
  onImport,
  importing,
  isAr,
  onExportAnki,
  onExportPdf,
  onDashboard,
  onWordLists,
  onChallenges,
  onExamMode,
  onSmartCards = null,
  onConversation = null,
  onTutorChat = null,
  onLevels = null,
  onProgressCompare = null,
  onTextExtract = null,
  onWeeklyReport = null,
  onWeaknessReview = null,
  onListeningLoop = null,
  onSentencePractice = null,
  nightStudy = false,
  onToggleNightStudy = null,
  onMotivationDua = null,
  onLanguageNotes = null,
  onDeleteAllWords = null,
  onSchedule = null,
  onAdhkar = null,
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  // Search inside the menu. Cleared whenever the menu closes, so opening it
  // always shows the full list rather than the last thing someone typed.
  const [menuQuery, setMenuQuery] = useState("");
  useEffect(() => {
    if (!open) setMenuQuery("");
  }, [open]);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const isCompact = useIsCompact();

  function closeMenu() {
    setOpen(false);
    try {
      window.dispatchEvent(new CustomEvent("twoTongues:toolsMenuClosed"));
    } catch (_) {}
  }

  function openMenu() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setAnchor({
        top: r.bottom,
        bottom: r.top,
        left: r.left,
        right: r.right,
        width: r.width,
        centerX: r.left + r.width / 2,
      });
    }
    setOpen(true);
    // Chunks are now preloaded per-item on hover/focus/touch (see the button
    // below), not all at once here — most sessions only ever open 1-2 tools,
    // so blanket-preloading all ~25 chunks wasted a lot of data.
  }

  function toggleOpen() {
    if (open) closeMenu();
    else openMenu();
  }

  // Allow bottom nav "More" (and other callers) to open this menu reliably.
  useEffect(() => {
    function onExternalOpen() {
      openMenu();
    }
    window.addEventListener("twoTongues:openToolsMenu", onExternalOpen);
    return () => window.removeEventListener("twoTongues:openToolsMenu", onExternalOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    // Only close via the X button (or Escape) — not on outside click or when opening items.
    function onKeyDown(e) {
      if (e.key === "Escape") closeMenu();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // قفل تمرير الخلفية لأي حجم شاشة طالما القائمة مفتوحة
  useBodyScrollLock(open);

  // تجميع العناصر في فئات أوضح وأقل زحمة
  const categories = [
    {
      id: "practice",
      title: tr(isAr, "Practice", "التدريب"),
      items: [
        { key: "quick", icon: <LayersIcon size={18} />, tint: "#af52de", label: tr(isAr, "Quick review", "مراجعة سريعة"), match: "Quick review مراجعة سريعة", onClick: onQuickReview },
        ...(typeof onWeaknessReview === "function"
          ? [{ key: "weakness", icon: <FlameIcon size={18} />, tint: "#ff3b30", label: tr(isAr, "Weakness review", "مراجعة الضعف"), match: "Weakness review مراجعة الضعف", onClick: onWeaknessReview }]
          : []),
        ...(typeof onSmartCards === "function"
          ? [{ key: "smartCards", icon: <SparklesIcon size={18} />, tint: "#ff9f0a", label: tr(isAr, "Smart cards", "بطاقات ذكية"), match: "Smart cards بطاقات ذكية", onClick: onSmartCards }]
          : []),
        { key: "dictation", icon: <MicIcon size={18} />, tint: "#e76f51", label: tr(isAr, "Listening & Dictation", "استماع وإملاء"), match: "Listening & Dictation استماع وإملاء", onClick: onDictation },
        ...(typeof onSentencePractice === "function"
          ? [{ key: "sentence", icon: <PenLineIcon size={18} />, tint: "#32ade6", label: tr(isAr, "Sentence practice", "تمرين الجمل"), match: "Sentence practice تمرين الجمل", onClick: onSentencePractice }]
          : []),
        ...(typeof onElMoasser === "function"
          ? [{ key: "elmoasser", icon: <FileTextIcon size={18} />, tint: "#2a9d8f", label: tr(isAr, "El-Moasser exercises", "تمارين المعاصر"), match: "El-Moasser المعاصر", onClick: onElMoasser }]
          : []),
        { key: "quiz", icon: <QuizIcon size={18} />, tint: "#af52de", label: tr(isAr, "Quiz", "اختبار"), match: "Quiz اختبار", onClick: onQuiz },
        { key: "exam", icon: <FileTextIcon size={18} />, tint: "#e85d04", label: tr(isAr, "Exam Mode", "وضع الامتحان"), match: "Exam Mode وضع الامتحان", onClick: onExamMode },
        { key: "random", icon: <ShuffleIcon size={18} />, tint: "#7b2cbf", label: tr(isAr, "Random word", "كلمة عشوائية"), match: "Random word كلمة عشوائية", onClick: onRandomWord },
      ],
    },
    {
      id: "mindset",
      title: tr(isAr, "Mindset", "تحفيز ودعاء"),
      items: [
        ...(typeof onAdhkar === "function"
          ? [{
              key: "adhkar",
              icon: <DuaIcon size={18} />, tint: "#0f766e",
              label: tr(isAr, "Adhkar", "أذكار"), match: "Adhkar أذكار",
              onClick: onAdhkar,
            }]
          : []),
        ...(typeof onMotivationDua === "function"
          ? [{
              key: "motivationDua",
              icon: <QuranIcon size={18} />, tint: "#b45309",
              label: tr(isAr, "Motivation & Du'as", "تحفيز ودعاء"), match: "Motivation & Du'as تحفيز ودعاء",
              onClick: onMotivationDua,
            }]
          : []),
      ].filter(Boolean),
    },
    {
      id: "progress",
      title: tr(isAr, "Progress", "التقدّم"),
      items: [
        { key: "dashboard", icon: <GaugeIcon size={18} />, tint: "#5b8def", label: tr(isAr, "Dashboard", "لوحة القيادة"), match: "Dashboard لوحة القيادة", onClick: onDashboard },
        { key: "stats", icon: <StatsIcon size={18} />, tint: "#5b8def", label: tr(isAr, "Stats", "إحصائياتي"), match: "Stats إحصائياتي", onClick: onStats },
        ...(typeof onWeeklyReport === "function"
          ? [{ key: "weekly", icon: <ReportIcon size={18} />, tint: "#30d158", label: tr(isAr, "Weekly report", "التقرير الأسبوعي"), match: "Weekly report التقرير الأسبوعي", onClick: onWeeklyReport }]
          : []),
        { key: "achievements", icon: <MedalIcon size={18} />, tint: "#f4a261", label: tr(isAr, "Achievements", "الإنجازات"), match: "Achievements الإنجازات", onClick: onAchievements },
        { key: "goals", icon: <TargetIcon size={18} />, tint: "#ff9f0a", label: tr(isAr, "Goals", "الأهداف"), match: "Goals الأهداف", onClick: onGoals },
        { key: "leaderboard", icon: <TrophyIcon size={18} />, tint: "#d4a017", label: tr(isAr, "Leaderboard", "الترتيب"), match: "Leaderboard الترتيب", onClick: onLeaderboard },
        ...(typeof onLevels === "function"
          ? [{ key: "levels", icon: <StarIcon size={18} />, tint: "#f5c542", label: tr(isAr, "Levels & XP", "المستويات والنقاط"), match: "Levels & XP المستويات والنقاط", onClick: onLevels }]
          : []),
        ...(typeof onProgressCompare === "function"
          ? [{ key: "compare", icon: <HistoryIcon size={18} />, tint: "#5b8def", label: tr(isAr, "You vs past you", "أنت ونفسك القديمة"), match: "You vs past you أنت ونفسك القديمة", onClick: onProgressCompare }]
          : []),
      ],
    },
    {
      id: "tools",
      title: tr(isAr, "Tools", "الأدوات"),
      items: [
        { key: "timer", icon: <ClockIcon size={18} />, tint: "#19A7CE", label: tr(isAr, "Timer", "مؤقّت"), match: "Timer مؤقّت", onClick: onTimer },
        { key: "languageNotes", icon: <BookIcon size={18} />, tint: "#5e5ce6", label: tr(isAr, "Language Notes", "ملاحظات اللغة"), match: "Language Notes ملاحظات اللغة", onClick: onLanguageNotes },
        { key: "calendar", icon: <CalendarIcon size={18} />, tint: "#e85d04", label: tr(isAr, "Calendar", "التقويم"), match: "Calendar التقويم", onClick: onCalendar },
        { key: "schedule", icon: <ClockIcon size={18} />, tint: "#6366f1", label: tr(isAr, "Schedule", "الجدول"), match: "Schedule الجدول", onClick: onSchedule },
        { key: "todo", icon: <ListChecksIcon size={18} />, tint: "#30d158", label: tr(isAr, "To-do list", "قائمة المهام"), match: "To-do list قائمة المهام", onClick: onTodo },
        ...(typeof onDayAchievements === "function"
          ? [{ key: "dayAch", icon: <MedalIcon size={18} />, tint: "#af52de", label: tr(isAr, "Day achievements", "إنجازات اليوم"), match: "Day achievements إنجازات اليوم", onClick: onDayAchievements }]
          : []),
        { key: "lists", icon: <LibraryIcon size={18} />, tint: "#19A7CE", label: tr(isAr, "Word lists", "قوائم الكلمات"), match: "Word lists قوائم الكلمات", onClick: onWordLists },
        { key: "challenges", icon: <SwordsIcon size={18} />, tint: "#d4a017", label: tr(isAr, "Challenges", "تحديات"), match: "Challenges تحديات", onClick: onChallenges },
        ...(typeof onConversation === "function"
          ? [{ key: "conversation", icon: <MessageIcon size={18} />, tint: "#5e5ce6", label: tr(isAr, "Conversation", "محادثة"), match: "Conversation محادثة", onClick: onConversation }]
          : []),
        ...(typeof onTutorChat === "function"
          ? [{ key: "studyCoach", icon: <HeartIcon size={18} />, tint: "#5b8def", label: tr(isAr, "Study coach", "مساعد المذاكرة"), match: "Study coach مساعد المذاكرة", onClick: onTutorChat }]
          : []),
        ...(typeof onTextExtract === "function"
          ? [{ key: "wordExtract", icon: <ScanTextIcon size={18} />, tint: "#ff2d55", label: tr(isAr, "Extract words from text", "استخراج كلمات من نص"), match: "Extract words from text استخراج كلمات من نص", onClick: onTextExtract }]
          : []),
        ...(typeof onToggleNightStudy === "function"
          ? [{
              key: "night",
              icon: <MoonIcon size={18} />,
              tint: "#8e8e93",
              // The label was the boolean itself, so this row rendered as a
              // blank button with no name. The wording that belonged here was
              // sitting in `match`.
              label: nightStudy
                ? tr(isAr, "Exit night study", "إغلاق وضع الليل")
                : tr(isAr, "Night study mode", "وضع المذاكرة الليلي"),
              match: "Night study mode وضع المذاكرة الليلي",
              onClick: onToggleNightStudy,
            }]
          : []),
      ],
    },
    {
      id: "data",
      title: tr(isAr, "Data", "البيانات"),
      items: [
        { key: "export", icon: <DownloadIcon size={18} />, tint: "#34c759", label: tr(isAr, "Export CSV", "تصدير CSV"), match: "Export CSV تصدير CSV", onClick: onExport, disabled: exportDisabled },
        { key: "exportPdf", icon: <DownloadIcon size={18} />, tint: "#a78bfa", label: tr(isAr, "Export PDF", "تصدير PDF"), match: "Export PDF تصدير PDF", onClick: onExportPdf },
        { key: "exportAnki", icon: <BookIcon size={18} />, tint: "#30d158", label: tr(isAr, "Export Anki", "تصدير Anki"), match: "Export Anki تصدير Anki", onClick: onExportAnki, disabled: exportDisabled },
        { key: "import", icon: importing ? <LoaderIcon size={18} /> : <UploadIcon size={18} />, tint: "#34c759", label: tr(isAr, "Import CSV", "استيراد CSV"), match: "Import CSV استيراد CSV", onClick: onImport, disabled: importing },
      ],
    },
    ...(typeof onDeleteAllWords === "function"
      ? [{
          id: "manage",
          title: tr(isAr, "Manage", "إدارة"),
          items: [
            { key: "deleteAll", icon: <TrashIcon size={18} />, tint: "#ff3b30", label: tr(isAr, "Delete all words", "حذف كل الكلمات"), match: "Delete all words حذف كل الكلمات", onClick: onDeleteAllWords },
          ],
        }]
      : []),
  ].filter((cat) => cat.items.length > 0);

  // Filter by name in either language: an Arabic speaker can type the English
  // word and still find it, and the reverse.
  const needle = menuQuery.trim().toLowerCase();
  const visibleCategories = needle
    ? categories
        .map((cat) => ({
          ...cat,
          items: cat.items.filter((it) =>
            `${it.match || ""} ${it.label || ""}`.toLowerCase().includes(needle)
          ),
        }))
        .filter((cat) => cat.items.length > 0)
    : categories;
  const noMatches = Boolean(needle) && visibleCategories.length === 0;

  // Menu entries that open a full-screen page rather than a modal.
  const PAGE_ITEM_KEYS = new Set(["adhkar", "timer", "calendar", "todo", "goals", "schedule", "languageNotes"]);

  function handleItemClick(item) {
    if (item.disabled) return;
    // A full-screen page (the adhkar tab) owns the screen and the tool modals are
    // mounted by the words screen, so a tool picked while it is open drew
    // nothing. The page steps aside first.
    if (typeof onBeforeOpenTool === "function") onBeforeOpenTool();
    // The menu closes for every item. It used to stay open under a tool that
    // opens as a modal, on the idea that a second tool was one tap away — but
    // the menu drew over the screen it had just opened, so the person saw the
    // menu again and had to dismiss it to see what they picked.
    if (typeof item.onClick === "function") item.onClick();
    closeMenu();
  }

  // Always a full modal (all devices) so the whole list is reachable + scrollable
  // Compact (phone): bottom sheet above the nav (X/Y placement).
  // Desktop: centered modal. This is spatial layout, not z-index stacking.
  const menuPanel = (
    <div
      ref={menuRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr(isAr, "More actions", "المزيد")}
      className="tools-menu-backdrop"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 5000, /* below tools/modals; do NOT use .modal-backdrop (forces 8000 !important) */
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: isCompact ? "flex-end" : "center",
        justifyContent: "center",
        padding: isCompact
          ? "max(12px, env(safe-area-inset-top)) 0 0"
          : "max(12px, env(safe-area-inset-top)) 16px max(12px, env(safe-area-inset-bottom))",
      }}
      onClick={() => { /* Menu stays open unless user presses the X */ }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-card"
        style={{
          background: "var(--card)",
          borderRadius: isCompact ? "18px 18px 0 0" : 16,
          border: "1px solid rgba(var(--border-rgb),0.15)",
          boxShadow: "0 24px 60px -12px rgba(0,0,0,0.4)",
          width: "100%",
          maxWidth: isCompact ? "100%" : 420,
          maxHeight: isCompact ? "min(78dvh, 78vh)" : "min(92dvh, 92vh)",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          padding: 0,
          margin: 0,
        }}
      >
        {/* Header outside scroll area — prevents items showing above MORE */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 14px 12px",
            borderBottom: "1px solid rgba(var(--border-rgb),0.12)",
            background: "var(--card)",
            flexShrink: 0,
            borderRadius: "16px 16px 0 0",
          }}
        >
          <span
            style={{
              fontSize: 13,
              fontWeight: 800,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: "var(--muted-strong)",
            }}
          >
            {tr(isAr, "More", "المزيد")}
          </span>
          <button
            type="button"
            onClick={closeMenu}
            aria-label={tr(isAr, "Close", "إغلاق")}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 36,
              height: 36,
              borderRadius: "50%",
              border: "none",
              background: "var(--input-bg)",
              color: "var(--icon-muted)",
              cursor: "pointer",
            }}
          >
            <XIcon size={14} />
          </button>
        </div>

        <div style={{ padding: "10px 14px 4px", flexShrink: 0 }}>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <span
              aria-hidden="true"
              style={{ position: "absolute", insetInlineStart: 12, display: "inline-flex", color: "var(--icon-muted)" }}
            >
              <SearchIcon size={16} />
            </span>
            <input
              type="text"
              value={menuQuery}
              onChange={(e) => setMenuQuery(e.target.value)}
              placeholder={tr(isAr, "Search the menu…", "ابحث في القائمة…")}
              aria-label={tr(isAr, "Search the menu", "ابحث في القائمة")}
              autoComplete="off"
              style={{
                width: "100%",
                minHeight: 44,
                padding: "10px 40px",
                borderRadius: 12,
                border: "1px solid rgba(var(--border-rgb),0.25)",
                background: "var(--input-bg)",
                color: "var(--ink)",
                fontSize: 15,
                fontFamily: "inherit",
                outline: "none",
              }}
            />
            {menuQuery && (
              <button
                type="button"
                onClick={() => setMenuQuery("")}
                aria-label={tr(isAr, "Clear search", "مسح البحث")}
                style={{
                  position: "absolute",
                  insetInlineEnd: 6,
                  width: 32,
                  height: 32,
                  borderRadius: "50%",
                  border: "none",
                  background: "transparent",
                  color: "var(--icon-muted)",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <XIcon size={14} />
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            flex: "1 1 auto",
            minHeight: 0,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain",
            padding: "8px 12px 20px",
          }}
        >
          {noMatches && (
            <div
              style={{
                padding: "28px 16px 32px",
                textAlign: "center",
                color: "var(--muted-strong)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 10, opacity: 0.7 }}>
                <SearchIcon size={22} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: "var(--ink)", marginBottom: 4 }}>
                {tr(isAr, "Nothing here matches that", "مفيش حاجة بالاسم ده")}
              </div>
              <div style={{ fontSize: 13 }}>
                {tr(isAr, "Try a shorter word, or clear the search.", "جرّب كلمة أقصر، أو امسح البحث.")}
              </div>
            </div>
          )}

          {visibleCategories.map((cat, catIdx) => (
            <div key={cat.id} style={{ marginBottom: catIdx < visibleCategories.length - 1 ? 4 : 0 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: "var(--muted-strong)",
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  padding: "10px 12px 2px",
                  opacity: 0.9,
                }}
              >
                {cat.title}
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  padding: "0 4px",
                }}
              >
                {cat.items.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    role="menuitem"
                    disabled={!!it.disabled}
                    onClick={() => handleItemClick(it)}
                    onMouseEnter={() => preloadToolByKey(it.key)}
                    onFocus={() => preloadToolByKey(it.key)}
                    onTouchStart={() => preloadToolByKey(it.key)}
                    className="tools-menu-item"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      width: "100%",
                      padding: "9px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "transparent",
                      color: "var(--ink)",
                      fontSize: 13.5,
                      fontWeight: 600,
                      fontFamily: "inherit",
                      cursor: it.disabled ? "not-allowed" : "pointer",
                      opacity: it.disabled ? 0.5 : 1,
                      textAlign: "start",
                      transition: "background 0.12s ease",
                      minHeight: 42,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 32,
                        height: 32,
                        borderRadius: 9,
                        background: `${it.tint}18`,
                        color: it.tint,
                        flexShrink: 0,
                      }}
                    >
                      {it.icon}
                    </span>
                    <span style={{ flex: 1, lineHeight: 1.3 }}>{it.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div
      ref={wrapRef}
      className="toolbar-anim"
      style={{
        position: "relative",
        animationDelay: "0.06s",
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        gap: 8, // مسافة مريحة بين زر المزيد وزر الإغلاق
      }}
    >
      {/* زر المزيد — شكل حديث (pill + أيقونة نقاط) */}
      <button
        ref={btnRef}
        onClick={toggleOpen}
        title={tr(isAr, "Tools & more", "أدوات والمزيد")}
        aria-label={tr(isAr, "More actions", "المزيد")}
        aria-expanded={open}
        aria-haspopup="menu"
        className="lift-hover tools-more-btn"
        data-tools-menu-trigger="true"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          minWidth: 44,
          height: 40,
          padding: "0 14px",
          borderRadius: 999,
          color: open ? "var(--on-accent, #fff)" : "var(--ink)",
          background: open
            ? `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 70%, #7c3aed))`
            : "color-mix(in srgb, var(--card) 88%, transparent)",
          border: open
            ? "1px solid transparent"
            : "1px solid rgba(var(--border-rgb),0.22)",
          boxShadow: open
            ? `0 8px 22px -10px color-mix(in srgb, ${accent} 70%, transparent)`
            : "0 1px 2px rgba(0,0,0,0.06)",
          backdropFilter: "blur(10px)",
          WebkitBackdropFilter: "blur(10px)",
          cursor: "pointer",
          transition: "transform 0.18s ease, background 0.2s ease, box-shadow 0.2s ease, color 0.2s ease",
          fontWeight: 700,
          fontSize: 13,
          fontFamily: "inherit",
          letterSpacing: "0.01em",
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 22,
            height: 22,
            borderRadius: 8,
            background: open ? "rgba(255,255,255,0.18)" : `color-mix(in srgb, ${accent} 16%, transparent)`,
            color: open ? "var(--on-accent, #fff)" : accent,
            transition: "background 0.2s ease, color 0.2s ease",
          }}
        >
          <MoreIcon size={16} />
        </span>
        <span className="tools-more-label" style={{ lineHeight: 1 }}>
          {tr(isAr, "More", "المزيد")}
        </span>
      </button>

      {open && typeof document !== "undefined" ? createPortal(menuPanel, document.body) : null}
    </div>
  );
}
