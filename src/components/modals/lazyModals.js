/**
 * Lazily loaded feature modals / pages.
 * Kept out of the main bundle until the user opens them.
 *
 * After a deploy, old cached shells may request a hashed chunk that no longer
 * exists. We reload once automatically instead of stranding the user on an
 * error screen.
 */
import { lazy } from "react";

const CHUNK_RELOAD_KEY = "twoTongues.chunkReloadOnce";

function reloadOnceForStaleChunk() {
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === "1") return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
  } catch (_) {}
  window.location.reload();
}

const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|error loading dynamically imported module/i;

function safeLazy(importer) {
  return lazy(() =>
    importer().catch(async (err) => {
      const msg = String((err && err.message) || err || "");
      if (!CHUNK_ERROR.test(msg)) throw err;
      // A dropped connection and a chunk that no longer exists look the same
      // from here, and the first is far more common on a phone. Try the same
      // import once more before reaching for a page reload.
      try {
        return await importer();
      } catch (second) {
        const msg2 = String((second && second.message) || second || "");
        if (!CHUNK_ERROR.test(msg2)) throw second;
        reloadOnceForStaleChunk();
        return new Promise(() => {});
      }
    })
  );
}

export const QuizModal = safeLazy(() => import("./QuizModal"));
export const ExamModeModal = safeLazy(() => import("./ExamModeModal"));
export const ExamSettingsModal = safeLazy(() => import("./ExamSettingsModal"));
export const StatsModal = safeLazy(() => import("./StatsModal"));
export const LeaderboardModal = safeLazy(() => import("./LeaderboardModal"));
export const FlashcardsModal = safeLazy(() => import("./FlashcardsModal"));
export const AddModal = safeLazy(() => import("./AddModal"));
export const AccountModal = safeLazy(() => import("./AccountModal"));
export const AdminModal = safeLazy(() => import("./AdminModal"));
export const WordZoomModal = safeLazy(() => import("./WordZoomModal"));
export const TimerPage = safeLazy(() => import("../timer/TimerPage"));
export const CalendarPage = safeLazy(() => import("../calendar/CalendarPage"));
export const TodoPage = safeLazy(() => import("../todo/TodoPage"));
export const DayAchievementsModal = safeLazy(() => import("./DayAchievementsModal"));
export const QuickReviewModal = safeLazy(() => import("./QuickReviewModal"));
export const GoalsPage = safeLazy(() => import("../goals/GoalsPage"));
export const SchedulePage = safeLazy(() => import("../schedule/SchedulePage"));
export const LanguageNotesPage = safeLazy(() => import("../notes/LanguageNotesPage"));
export const AdhkarPage = safeLazy(() => import("../adhkar/AdhkarPage"));
export const InfoGuideModal = safeLazy(() => import("./InfoGuideModal"));
export const DictationModal = safeLazy(() => import("./DictationModal"));
export const AchievementsModal = safeLazy(() => import("./AchievementsModal"));
export const RandomWordModal = safeLazy(() => import("./RandomWordModal"));
export const DashboardPage = safeLazy(() => import("../dashboard/DashboardPage"));
export const WordListsModal = safeLazy(() => import("./WordListsModal"));
export const WordExportPdfModal = safeLazy(() => import("./WordExportPdfModal"));
export const ChallengeModal = safeLazy(() => import("./ChallengeModal"));
export const SmartCardsModal = safeLazy(() => import("./SmartCardsModal"));
export const ConversationModal = safeLazy(() => import("./ConversationModal"));
export const LevelsModal = safeLazy(() => import("./LevelsModal"));
export const LevelUpModal = safeLazy(() => import("./LevelUpModal"));
export const ProgressCompareModal = safeLazy(() => import("./ProgressCompareModal"));
export const TextExtractModal = safeLazy(() => import("./TextExtractModal"));
export const AiPdfExtractModal = safeLazy(() => import("./AiPdfExtractModal"));
export const WeaknessReviewModal = safeLazy(() => import("./WeaknessReviewModal"));
export const ListeningLoopModal = safeLazy(() => import("./ListeningLoopModal"));
export const SentencePracticeModal = safeLazy(() => import("./SentencePracticeModal"));
export const WeeklyReportModal = safeLazy(() => import("./WeeklyReportModal"));
export const TutorChatModal = safeLazy(() => import("./TutorChatModal"));
export const MotivationalQuoteModal = safeLazy(() => import("./MotivationalQuoteModal"));
export const StudyDuaModal = safeLazy(() => import("./StudyDuaModal"));
export const MotivationDuaModal = safeLazy(() => import("./MotivationDuaModal"));

/**
 * Header panels (gear menu): settings, appearance, notifications, admin banner.
 * These live behind the header gear, so they are split out of the MainView
 * chunk that every signed-in load downloads — a first-time visitor never opens
 * them, and each one is only fetched when the panel is actually opened.
 */
export const SettingsModal = safeLazy(() => import("../layout/SettingsModal"));
export const AppearanceModal = safeLazy(() => import("../layout/AppearanceModal"));
export const NotificationsModal = safeLazy(() => import("../layout/NotificationsModal"));
export const SiteBannerAdminModal = safeLazy(() => import("../layout/SiteBannerAdminModal"));

/** Fire-and-forget chunk preloads so the next open feels instant. */
const _preloaded = new Set();

function preload(key, importer) {
  if (_preloaded.has(key)) return;
  _preloaded.add(key);
  try {
    importer().catch(() => {
      // Allow a later retry if the first attempt failed (offline / stale chunk)
      _preloaded.delete(key);
    });
  } catch (_) {
    _preloaded.delete(key);
  }
}

export function preloadAdminModal() {
  preload("admin", () => import("./AdminModal"));
}
export function preloadAccountModal() {
  preload("account", () => import("./AccountModal"));
}
export function preloadInfoGuideModal() {
  preload("info", () => import("./InfoGuideModal"));
}
export function preloadExamSettingsModal() {
  preload("examSettings", () => import("./ExamSettingsModal"));
}
export function preloadMotivationDuaModal() {
  preload("motivationDua", () => import("./MotivationDuaModal"));
}
export function preloadSettingsHeavy() {
  preloadAdminModal();
  preloadAccountModal();
  preloadInfoGuideModal();
  preloadExamSettingsModal();
  preloadSettingsModal();
  preload("appearance", () => import("../layout/AppearanceModal"));
  preload("notifications", () => import("../layout/NotificationsModal"));
}
/** Warm only the panel the gear opens (hover/focus intent, before the click). */
export function preloadSettingsModal() {
  preload("settings", () => import("../layout/SettingsModal"));
}
export function preloadSiteBannerAdminModal() {
  preload("siteBannerAdmin", () => import("../layout/SiteBannerAdminModal"));
}

/** Most-used study tools — preload so first click opens immediately. */
export function preloadStudyCore() {
  preload("quiz", () => import("./QuizModal"));
  preload("exam", () => import("./ExamModeModal"));
  preload("flashcards", () => import("./FlashcardsModal"));
  preload("dictation", () => import("./DictationModal"));
  preload("wordZoom", () => import("./WordZoomModal"));
  preload("add", () => import("./AddModal"));
  preload("quickReview", () => import("./QuickReviewModal"));
  preload("smartCards", () => import("./SmartCardsModal"));
}

/** Everything reachable from the tools menu. */
export function preloadAllTools() {
  preloadStudyCore();
  preload("stats", () => import("./StatsModal"));
  preload("leaderboard", () => import("./LeaderboardModal"));
  preload("timer", () => import("../timer/TimerPage"));
  preload("calendar", () => import("../calendar/CalendarPage"));
  preload("todo", () => import("../todo/TodoPage"));
  preload("goals", () => import("../goals/GoalsPage"));
  preload("adhkar", () => import("../adhkar/AdhkarPage"));
  preload("achievements", () => import("./AchievementsModal"));
  preload("dashboard", () => import("../dashboard/DashboardPage"));
  preload("wordLists", () => import("./WordListsModal"));
  preload("wordExportPdf", () => import("./WordExportPdfModal"));
  preload("challenge", () => import("./ChallengeModal"));
  preload("conversation", () => import("./ConversationModal"));
  preload("levels", () => import("./LevelsModal"));
  preload("levelUp", () => import("./LevelUpModal"));
  preload("progressCompare", () => import("./ProgressCompareModal"));
  preload("textExtract", () => import("./TextExtractModal"));
  preload("aiPdf", () => import("./AiPdfExtractModal"));
  preload("weakness", () => import("./WeaknessReviewModal"));
  preload("listening", () => import("./ListeningLoopModal"));
  preload("sentence", () => import("./SentencePracticeModal"));
  preload("weeklyReport", () => import("./WeeklyReportModal"));
  preload("tutor", () => import("./TutorChatModal"));
  preload("randomWord", () => import("./RandomWordModal"));
  preload("studyDua", () => import("./StudyDuaModal"));
  preloadSettingsHeavy();
}

/**
 * Map of ToolsMenu item key -> dynamic importer.
 * Used to preload ONLY the specific tool the user is hovering/focusing,
 * instead of eagerly downloading every tool chunk when the menu opens.
 * This is the main lever for cutting wasted data transfer: most sessions
 * only ever open 1-2 of these ~25 chunks.
 */
const TOOL_IMPORTERS = {
  quick: () => import("./QuickReviewModal"),
  weakness: () => import("./WeaknessReviewModal"),
  smartCards: () => import("./SmartCardsModal"),
  dictation: () => import("./DictationModal"),
  sentence: () => import("./SentencePracticeModal"),
  quiz: () => import("./QuizModal"),
  exam: () => import("./ExamModeModal"),
  random: () => import("./RandomWordModal"),
  motivationDua: () => import("./MotivationDuaModal"),
  dashboard: () => import("../dashboard/DashboardPage"),
  stats: () => import("./StatsModal"),
  weekly: () => import("./WeeklyReportModal"),
  achievements: () => import("./AchievementsModal"),
  goals: () => import("../goals/GoalsPage"),
  leaderboard: () => import("./LeaderboardModal"),
  levels: () => import("./LevelsModal"),
  compare: () => import("./ProgressCompareModal"),
  timer: () => import("../timer/TimerPage"),
  languageNotes: () => import("../notes/LanguageNotesPage"),
  adhkar: () => import("../adhkar/AdhkarPage"),
  calendar: () => import("../calendar/CalendarPage"),
  todo: () => import("../todo/TodoPage"),
  dayAch: () => import("./DayAchievementsModal"),
  lists: () => import("./WordListsModal"),
  exportPdf: () => import("./WordExportPdfModal"),
  challenges: () => import("./ChallengeModal"),
  conversation: () => import("./ConversationModal"),
  tutorChat: () => import("./TutorChatModal"),
  extract: () => import("./TextExtractModal"),
};

/** Preload a single tool chunk by its ToolsMenu item key (hover/focus/touch intent). */
export function preloadToolByKey(key) {
  const importer = TOOL_IMPORTERS[key];
  if (importer) preload(key, importer);
}

/**
 * After the main UI is idle, warm the common chunks in the background
 * so the first real click does not wait on the network.
 */
export function scheduleIdlePreload(fn = preloadStudyCore) {
  if (typeof window === "undefined") return;
  const run = () => {
    try {
      fn();
    } catch (_) {}
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 6000 });
  } else {
    window.setTimeout(run, 3000);
  }
}
