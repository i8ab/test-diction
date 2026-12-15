import { useState, useEffect, useCallback } from "react";
import {
  loadTimerView,
  saveTimerView,
  loadCalendarView,
  saveCalendarView,
  loadTodoView,
  saveTodoView,
  loadGoalsView,
  saveGoalsView,
  loadLanguageNotesView,
  saveLanguageNotesView,
  loadScheduleView,
  saveScheduleView,
  loadDayAchievementsView,
  saveDayAchievementsView,
  loadAdhkarView,
  saveAdhkarView,
} from "../state/toolViews";

/**
 * Open / bubble state for timer, calendar, todo, goals, language notes — persisted in localStorage.
 */
export function useToolViews() {
  const [showTimer, setShowTimer] = useState(() => {
    try {
      return !!loadTimerView().open;
    } catch (_) {
      return false;
    }
  });
  const [timerBubble, setTimerBubble] = useState(() => {
    try {
      return !!loadTimerView().bubble;
    } catch (_) {
      return false;
    }
  });
  const [showCalendar, setShowCalendar] = useState(() => loadCalendarView().open);
  const [calendarBubble, setCalendarBubble] = useState(() => loadCalendarView().bubble);
  const [showTodo, setShowTodo] = useState(() => loadTodoView().open);
  const [todoBubble, setTodoBubble] = useState(() => loadTodoView().bubble);
  const [showGoals, setShowGoals] = useState(() => loadGoalsView().open);
  const [goalsBubble, setGoalsBubble] = useState(() => loadGoalsView().bubble);
  const [showLanguageNotes, setShowLanguageNotes] = useState(() => {
    try {
      return !!loadLanguageNotesView().open;
    } catch (_) {
      return false;
    }
  });
  const [languageNotesBubble, setLanguageNotesBubble] = useState(() => {
    try {
      return !!loadLanguageNotesView().bubble;
    } catch (_) {
      return false;
    }
  });
  const [showSchedule, setShowSchedule] = useState(() => {
    try {
      return !!loadScheduleView().open;
    } catch (_) {
      return false;
    }
  });
  const [scheduleBubble, setScheduleBubble] = useState(() => {
    try {
      return !!loadScheduleView().bubble;
    } catch (_) {
      return false;
    }
  });
  const [showDayAchievements, setShowDayAchievements] = useState(() => {
    try {
      return !!loadDayAchievementsView().open;
    } catch (_) {
      return false;
    }
  });
  const [dayAchievementsBubble, setDayAchievementsBubble] = useState(() => {
    try {
      return !!loadDayAchievementsView().bubble;
    } catch (_) {
      return false;
    }
  });
  // Adhkar is a plain full-screen tab (no bubble), so only its open flag matters.
  const [showAdhkar, setShowAdhkar] = useState(() => {
    try {
      return !!loadAdhkarView().open;
    } catch (_) {
      return false;
    }
  });

  useEffect(() => {
    saveTimerView(showTimer, timerBubble);
  }, [showTimer, timerBubble]);

  useEffect(() => {
    function flush() {
      try {
        saveTimerView(showTimer, timerBubble);
      } catch (_) {}
    }
    // beforeunload disables bfcache in most browsers; pagehide alone is enough here.
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
    };
  }, [showTimer, timerBubble]);

  useEffect(() => {
    saveCalendarView(showCalendar, calendarBubble);
  }, [showCalendar, calendarBubble]);

  useEffect(() => {
    saveTodoView(showTodo, todoBubble);
  }, [showTodo, todoBubble]);

  useEffect(() => {
    saveGoalsView(showGoals, goalsBubble);
  }, [showGoals, goalsBubble]);

  useEffect(() => {
    saveLanguageNotesView(showLanguageNotes, languageNotesBubble);
  }, [showLanguageNotes, languageNotesBubble]);

  useEffect(() => {
    saveScheduleView(showSchedule, scheduleBubble);
  }, [showSchedule, scheduleBubble]);

  useEffect(() => {
    saveDayAchievementsView(showDayAchievements, dayAchievementsBubble);
  }, [showDayAchievements, dayAchievementsBubble]);

  useEffect(() => {
    saveAdhkarView(showAdhkar, false);
  }, [showAdhkar]);

  const openTimer = useCallback(() => {
    setTimerBubble(false);
    setShowTimer(true);
  }, []);

  const closeTimer = useCallback(() => {
    setShowTimer(false);
    setTimerBubble(false);
  }, []);

  const openCalendar = useCallback(() => {
    setCalendarBubble(false);
    setShowCalendar(true);
  }, []);

  const closeCalendar = useCallback(() => {
    setShowCalendar(false);
    setCalendarBubble(false);
  }, []);

  const openTodo = useCallback(() => {
    setTodoBubble(false);
    setShowTodo(true);
  }, []);

  const closeTodo = useCallback(() => {
    setShowTodo(false);
    setTodoBubble(false);
  }, []);

  const openGoals = useCallback(() => {
    setGoalsBubble(false);
    setShowGoals(true);
  }, []);

  const closeGoals = useCallback(() => {
    setShowGoals(false);
    setGoalsBubble(false);
  }, []);

  const openLanguageNotes = useCallback(() => {
    setLanguageNotesBubble(false);
    setShowLanguageNotes(true);
  }, []);

  const closeLanguageNotes = useCallback(() => {
    setShowLanguageNotes(false);
    setLanguageNotesBubble(false);
  }, []);

  const openSchedule = useCallback(() => {
    setScheduleBubble(false);
    setShowSchedule(true);
  }, []);

  const closeSchedule = useCallback(() => {
    setShowSchedule(false);
    setScheduleBubble(false);
  }, []);

  const openDayAchievements = useCallback(() => {
    setDayAchievementsBubble(false);
    setShowDayAchievements(true);
  }, []);

  const closeDayAchievements = useCallback(() => {
    setShowDayAchievements(false);
    setDayAchievementsBubble(false);
  }, []);

  const openAdhkar = useCallback(() => {
    setShowAdhkar(true);
  }, []);

  const closeAdhkar = useCallback(() => {
    setShowAdhkar(false);
  }, []);

  /** True when a full-screen tool (not bubble) is covering the dictionary. */
  const toolFullscreen =
    (showTimer && !timerBubble) ||
    (showCalendar && !calendarBubble) ||
    (showTodo && !todoBubble) ||
    (showGoals && !goalsBubble) ||
    (showLanguageNotes && !languageNotesBubble) ||
    (showSchedule && !scheduleBubble) ||
    (showDayAchievements && !dayAchievementsBubble) ||
    showAdhkar;

  return {
    showTimer,
    setShowTimer,
    timerBubble,
    setTimerBubble,
    openTimer,
    closeTimer,
    showCalendar,
    setShowCalendar,
    calendarBubble,
    setCalendarBubble,
    openCalendar,
    closeCalendar,
    showTodo,
    setShowTodo,
    todoBubble,
    setTodoBubble,
    openTodo,
    closeTodo,
    showGoals,
    setShowGoals,
    goalsBubble,
    setGoalsBubble,
    openGoals,
    closeGoals,
    showLanguageNotes,
    setShowLanguageNotes,
    languageNotesBubble,
    setLanguageNotesBubble,
    openLanguageNotes,
    closeLanguageNotes,
    showAdhkar,
    setShowAdhkar,
    openAdhkar,
    closeAdhkar,
    showDayAchievements,
    setShowDayAchievements,
    dayAchievementsBubble,
    setDayAchievementsBubble,
    openDayAchievements,
    closeDayAchievements,
    showSchedule,
    setShowSchedule,
    scheduleBubble,
    setScheduleBubble,
    openSchedule,
    closeSchedule,
    toolFullscreen,
  };
}
