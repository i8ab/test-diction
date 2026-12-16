/**
 * hook مستقل لهيكل السكاشن/الدروس (Section / Lesson) جوا كل Unit
 * - كاش محلي فوري
 * - جلب من السحابة عند الحاجة فقط
 * (نفس نمط useAcademicUnits.js تمامًا)
 */
import { useState, useEffect, useCallback, useRef } from "react";
import {
  loadUnitStructureCache,
  saveUnitStructureCache,
  normalizeUnitStructure,
  defaultUnitStructure,
  addSection,
  renameSection,
  deleteSection,
  addLesson,
  renameLesson,
  deleteLesson,
} from "../state/unitStructure";
import { fetchSettings, patchSettings } from "../state/cloudApi";

/**
 * What the mount should do, once the boot answer is in.
 *
 * The boot payload already carries unit_structure, so a mount fetch after it is
 * a second read of the same value. The rule is one line, and it is the whole
 * decision: if the boot carried a value, start from it and do not fetch; if it
 * carried nothing (null), or never came back at all, fetch exactly as before,
 * so a device with an empty or stale cache is never left without settings.
 *
 * @param {{ bootValue?: any }} opts
 * @returns {"seed"|"fetch"}
 */
/**
 * Seed from the boot payload, or fetch?
 *
 * The structure carries no version, so a boot answer can be older than what
 * this device already holds (a stale edge copy, or an answer cached from an
 * earlier session). Seeding it blindly overwrote the newer local copy and the
 * app showed sections that had already been renamed or added. The boot value
 * is used when it is all we have or when it carries at least as much as the
 * cache; otherwise the cache stays and the hook fetches.
 */
export function decideMountFetch({ bootValue, cachedValue = null } = {}) {
  if (bootValue == null) return "fetch";
  const bootCount = countLessons(bootValue);
  const cachedCount = countLessons(cachedValue);
  // A value we cannot count (or an empty one) is not evidence of an older
  // structure: the normaliser fills the defaults, so seed as before.
  if (bootCount === 0) return "seed";
  // Only refuse when the boot copy is demonstrably poorer than this device's.
  if (cachedCount > bootCount) return "fetch";
  return "seed";
}

/** Sections and lessons, so "richer" means the structure that lost nothing. */
export function countLessons(structure) {
  const sections = structure && Array.isArray(structure.sections) ? structure.sections : [];
  let n = 0;
  for (const s of sections) {
    const lessons = s && Array.isArray(s.lessons) ? s.lessons : [];
    n += 1 + lessons.length;
  }
  return n;
}

/**
 * @param {{ autoFetch?: boolean, initialStructure?: any, bootSettled?: boolean }} options
 *   initialStructure: the value the boot payload carried (null when it carried none)
 *   bootSettled: whether the boot answer has arrived; false holds the decision
 */
export function useUnitStructure({
  autoFetch = false,
  initialStructure = null,
  bootSettled = true,
} = {}) {
  const [structure, setStructureState] = useState(() =>
    normalizeUnitStructure(loadUnitStructureCache())
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const versionHintRef = useRef(0);

  const setStructure = useCallback((next) => {
    setStructureState((prev) => {
      const normalized = normalizeUnitStructure(
        typeof next === "function" ? next(prev) : next
      );
      saveUnitStructureCache(normalized);
      return normalized;
    });
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSettings("unit_structure,version");
      if (data && data.unitStructure) {
        const normalized = normalizeUnitStructure(data.unitStructure);
        setStructureState(normalized);
        saveUnitStructureCache(normalized);
      }
      if (typeof data?.version === "number") {
        versionHintRef.current = data.version;
      }
      return data;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const persist = useCallback(async (nextStructure) => {
    const normalized = normalizeUnitStructure(nextStructure);
    setStructureState(normalized);
    saveUnitStructureCache(normalized);
    try {
      const result = await patchSettings(
        "unit_structure",
        normalized,
        versionHintRef.current
      );
      if (typeof result === "number") versionHintRef.current = result;
      return { ok: true, version: result };
    } catch (e) {
      return { ok: false, error: e?.message || "save failed" };
    }
  }, []);

  const addStructureSection = useCallback(
    (customName) => {
      let next;
      setStructure((cur) => {
        next = addSection(cur, customName);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const renameStructureSection = useCallback(
    (sectionId, customName) => {
      let next;
      setStructure((cur) => {
        next = renameSection(cur, sectionId, customName);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const removeStructureSection = useCallback(
    (sectionId) => {
      let next;
      setStructure((cur) => {
        next = deleteSection(cur, sectionId);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const addStructureLesson = useCallback(
    (sectionId, customName) => {
      let next;
      setStructure((cur) => {
        next = addLesson(cur, sectionId, customName);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const renameStructureLesson = useCallback(
    (lessonId, customName) => {
      let next;
      setStructure((cur) => {
        next = renameLesson(cur, lessonId, customName);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const removeStructureLesson = useCallback(
    (sectionId, lessonId) => {
      let next;
      setStructure((cur) => {
        next = deleteLesson(cur, sectionId, lessonId);
        return next;
      });
      return next;
    },
    [setStructure]
  );

  const seededRef = useRef(false);
  useEffect(() => {
    if (!autoFetch) return;
    if (!bootSettled) return;
    if (decideMountFetch({ bootValue: initialStructure, cachedValue: loadUnitStructureCache() }) === "seed") {
      if (seededRef.current) return;
      seededRef.current = true;
      const normalized = normalizeUnitStructure(initialStructure);
      setStructureState(normalized);
      saveUnitStructureCache(normalized);
      return;
    }
    refresh();
  }, [autoFetch, bootSettled, initialStructure, refresh]);

  return {
    structure,
    setStructure,
    loading,
    error,
    refresh,
    persist,
    addSection: addStructureSection,
    renameSection: renameStructureSection,
    removeSection: removeStructureSection,
    addLesson: addStructureLesson,
    renameLesson: renameStructureLesson,
    removeLesson: removeStructureLesson,
    defaults: defaultUnitStructure,
  };
}
