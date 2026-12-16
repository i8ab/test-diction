import { useMemo, useState } from "react";
import { tr } from "../../lib/config/i18n";
import { INK } from "../../lib/config/theme";
import { Z_INDEX } from "../../lib/config/zIndex";
import { XIcon } from "../common/Icons";
import { extractWords } from "../../lib/utils/extractWords";
import { num } from "../../lib/utils/formatNum";
import { hasText } from "../../lib/utils/wordQuality";

/**
 * Find the words in a piece of text that this dictionary is missing.
 *
 * Replaces a screen that sent the text to an unofficial AI endpoint. This one
 * does the whole job locally: it matches the text against the dictionary the
 * app already holds, so it works offline, costs nothing per use, and never
 * invents a definition. The text box takes any plain text, so a PDF reader can
 * fill the same state later without changing this screen.
 */
export default function WordExtractModal({ section, entries, studiedIds, isAr, onClose, showToast, onAddWords }) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  // Nothing is chosen for you: the person decides what enters their dictionary.
  const [selected, setSelected] = useState(() => new Set());
  // A meaning is optional here: the person can pull the words out of a text
  // now and write the meanings later. Until a word has one it is marked in the
  // list and kept out of quizzes and exams, so a bare word cannot become a
  // question with no answer.
  const [meanings, setMeanings] = useState({});

  const result = useMemo(() => extractWords(text, entries, section), [text, entries, section]);

  const knownCount = useMemo(() => {
    if (!studiedIds || typeof studiedIds.has !== "function") return 0;
    const byWord = new Map();
    for (const e of entries || []) {
      if (section && e.section && e.section !== section) continue;
      byWord.set(String(e.word || "").toLowerCase(), e.id);
    }
    return result.inDictionary.filter((w) => studiedIds.has(byWord.get(String(w).toLowerCase()))).length;
  }, [result.inDictionary, studiedIds, entries, section]);

  const notKnownCount = result.inDictionary.length - knownCount;
  const missingCount = result.missing.length;
  const selectedWords = result.missing.filter((w) => selected.has(w));
  const needsMeaning = selectedWords.filter((w) => !hasText(meanings[w]));
  const readyToAdd = selectedWords.length > 0;
  const allSelected = missingCount > 0 && selectedWords.length === missingCount;

  function toggleWord(word) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(word)) next.delete(word);
      else next.add(word);
      return next;
    });
  }

  async function handleAdd() {
    if (!selectedWords.length || adding) return;
    setAdding(true);
    try {
      await onAddWords?.(
        selectedWords.map((word) => ({ word, meaning: String(meanings[word] || "").trim(), section }))
      );
      setSelected(new Set());
      setMeanings({});
      setText("");
    } finally {
      setAdding(false);
    }
  }

  const chip = (bg, fg) => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 11px",
    borderRadius: 999,
    fontSize: 12.5,
    fontWeight: 700,
    background: bg,
    color: fg,
    whiteSpace: "nowrap",
  });

  const wordChips = (words, tone) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
      {words.slice(0, 40).map((w) => (
        <span
          key={w}
          style={{
            padding: "3px 9px",
            borderRadius: 8,
            fontSize: 13,
            background: tone === "missing" ? "rgba(201,130,26,0.12)" : "rgba(25,167,206,0.10)",
            color: tone === "missing" ? "#8a5a0f" : INK,
            border: "1px solid rgba(0,0,0,0.06)",
          }}
        >
          {w}
        </span>
      ))}
      {words.length > 40 && (
        <span style={{ fontSize: 12.5, color: "var(--muted)", alignSelf: "center" }}>
          {tr(isAr, `and ${words.length - 40} more`, `و${num(words.length - 40, true)} كمان`)}
        </span>
      )}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr(isAr, "Extract words from text", "استخراج كلمات من نص")}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: Z_INDEX.MODAL,
        background: "var(--paper)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 14px",
          borderBottom: "1px solid rgba(var(--border-rgb),0.12)",
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: INK }}>
            {tr(isAr, "Extract words from text", "استخراج كلمات من نص")}
          </h1>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
            {tr(isAr, "Paste any text; it is read on this device", "الصق أي نص؛ بيتقرأ على الجهاز ده")}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr(isAr, "Close", "إغلاق")}
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            border: "1px solid rgba(var(--border-rgb),0.16)",
            background: "transparent",
            color: INK,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <XIcon size={18} />
        </button>
      </header>

      <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 96px" }}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          dir="auto"
          rows={7}
          placeholder={tr(isAr, "Paste a paragraph, a page or a whole document…", "الصق فقرة أو صفحة أو مستند كامل…")}
          style={{
            width: "100%",
            boxSizing: "border-box",
            padding: "12px 13px",
            borderRadius: 12,
            border: "1px solid rgba(var(--border-rgb),0.2)",
            background: "var(--card, #fff)",
            color: INK,
            fontSize: 15.5,
            lineHeight: 1.6,
            resize: "vertical",
            fontFamily: "inherit",
          }}
        />

        {text.trim() ? (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
              <span style={chip("rgba(47,158,88,0.12)", "#2f9e58")}>
                {tr(isAr, `${knownCount} already known`, `${num(knownCount, true)} تعرفها`)}
              </span>
              <span style={chip("rgba(25,167,206,0.12)", "#0f7f9c")}>
                {tr(isAr, `${notKnownCount} in the dictionary`, `${num(notKnownCount, true)} في القاموس`)}
              </span>
              <span style={chip("rgba(201,130,26,0.14)", "#8a5a0f")}>
                {tr(isAr, `${missingCount} missing`, `${num(missingCount, true)} ناقصة`)}
              </span>
            </div>

            {notKnownCount > 0 && (
              <section style={{ marginTop: 18 }}>
                <h2 style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--muted)", margin: 0 }}>
                  {tr(isAr, "In the dictionary, not learned yet", "في القاموس ولسه مش متعلمة")}
                </h2>
                {wordChips(result.inDictionary.filter((w) => !studiedIds || !studiedIds.has(w)), "known")}
              </section>
            )}

            {missingCount > 0 && (
              <section style={{ marginTop: 18 }}>
                <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
                  <h2 style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--muted)", margin: 0 }}>
                    {tr(isAr, "Not in the dictionary", "مش موجودة في القاموس")}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSelected(allSelected ? new Set() : new Set(result.missing))}
                    style={{ border: "none", background: "none", color: "var(--accent-1)", fontSize: 12.5, fontWeight: 700, cursor: "pointer", padding: 0 }}
                  >
                    {allSelected ? tr(isAr, "Clear", "امسح") : tr(isAr, "Select all", "اختار الكل")}
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                  {result.missing.map((w) => {
                    const on = selected.has(w);
                    return (
                      <button
                        key={w}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleWord(w)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "4px 10px",
                          borderRadius: 8,
                          fontSize: 13,
                          cursor: "pointer",
                          background: on ? "rgba(201,130,26,0.22)" : "rgba(201,130,26,0.10)",
                          color: on ? "#6f4708" : "#8a5a0f",
                          border: on ? "1px solid rgba(201,130,26,0.55)" : "1px solid rgba(0,0,0,0.06)",
                          fontWeight: on ? 700 : 500,
                        }}
                      >
                        <span aria-hidden="true" style={{ fontSize: 11 }}>{on ? "✓" : "+"}</span>
                        {w}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {selectedWords.length > 0 && (
              <section style={{ marginTop: 18 }}>
                <h2 style={{ fontSize: 13, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--muted)", margin: 0 }}>
                  {tr(isAr, "What each one means", "معنى كل كلمة")}
                </h2>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
                  {selectedWords.map((w) => (
                    <label
                      key={w}
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                    >
                      <span
                        style={{
                          minWidth: 96,
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: INK,
                          textAlign: isAr ? "right" : "left",
                        }}
                      >
                        {w}
                      </span>
                      <input
                        value={meanings[w] || ""}
                        onChange={(e) =>
                          setMeanings((prev) => ({ ...prev, [w]: e.target.value }))
                        }
                        dir="auto"
                        aria-label={tr(isAr, `Meaning of ${w}`, `معنى ${w}`)}
                        placeholder={tr(isAr, "Meaning", "المعنى")}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: "8px 10px",
                          borderRadius: 10,
                          border: hasText(meanings[w])
                            ? "1px solid rgba(var(--border-rgb),0.2)"
                            : "1px solid rgba(201,130,26,0.55)",
                          background: "var(--card, #fff)",
                          color: INK,
                          fontSize: 14,
                          fontFamily: "inherit",
                        }}
                      />
                    </label>
                  ))}
                </div>
                {needsMeaning.length > 0 && (
                  <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "#8a5a0f" }}>
                    {tr(
                      isAr,
                      `${needsMeaning.length} can be added without a meaning and filled in later. Until then they stay out of quizzes.`,
                      `${num(needsMeaning.length, true)} ينفع تتضاف من غير معنى وتكتبه بعدين. لحد ساعتها مش هتدخل اختبارات.`
                    )}
                  </p>
                )}
              </section>
            )}

            <p style={{ marginTop: 18, fontSize: 12.5, lineHeight: 1.6, color: "var(--muted)" }}>
              {tr(
                isAr,
                "It recognises words; it does not invent definitions. A word the dictionary does not have is listed as missing. Pick it and add it, with a meaning if you have one: a word without a meaning is marked in your list and stays out of quizzes until you write one.",
                "بيتعرف على الكلمات، ومش بيخترع معاني. أي كلمة مش موجودة في القاموس بتتسجل ناقصة. اختارها وضيفها، بمعنى لو عندك: الكلمة من غير معنى بتتعلم في القائمة وبتفضل برة الاختبارات لحد ما تكتب معناها."
              )}
            </p>
          </>
        ) : (
          <>
          <p style={{ marginTop: 14, fontSize: 13, lineHeight: 1.6, color: "var(--muted)" }}>
            {tr(
              isAr,
              "Nothing leaves this device. Words are matched against the dictionary you already have.",
              "مفيش حاجة بتخرج من الجهاز. الكلمات بتتقارن بالقاموس اللي عندك أصلًا."
            )}
          </p>
          {text.trim() ? (
            <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--muted-strong)" }}>
              {(() => {
                const wordsInText = text.trim().split(/\s+/).filter(Boolean).length;
                return tr(
                  isAr,
                  `${wordsInText} words in this text`,
                  `${num(wordsInText, true)} كلمة في النص ده`
                );
              })()}
            </p>
          ) : null}
          {/* An empty dictionary is the normal case for a new list, and the
              button goes dead for a reason the page never named. */}
          {text.trim() && missingCount === 0 && result.inDictionary.length === 0 ? (
            <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--muted-strong)", lineHeight: 1.55 }}>
              {tr(
                isAr,
                "None of these words are in your dictionary yet, so there is nothing to add from this text.",
                "مفيش ولا كلمة من النص ده موجودة في قاموسك، فمفيش حاجة تتضاف منه."
              )}
            </p>
          ) : null}
          </>
        )}
      </div>

      <div
        style={{
          position: "sticky",
          left: 0,
          right: 0,
          bottom: 0,
          padding: "12px 14px calc(12px + env(safe-area-inset-bottom, 0px))",
          background: "color-mix(in srgb, var(--paper) 92%, transparent)",
          borderTop: "1px solid rgba(var(--border-rgb),0.12)",
          display: "flex",
          gap: 10,
        }}
      >
        <button
          type="button"
          onClick={handleAdd}
          disabled={!readyToAdd || adding}
          style={{
            flex: 1,
            padding: "12px 16px",
            borderRadius: 12,
            border: "none",
            background: readyToAdd ? "var(--accent-1)" : "rgba(0,0,0,0.08)",
            color: readyToAdd ? "var(--on-accent, #fff)" : "var(--muted)",
            fontSize: 14.5,
            fontWeight: 800,
            cursor: readyToAdd ? "pointer" : "not-allowed",
          }}
        >
          {adding
            ? tr(isAr, "Adding…", "بيضيف…")
            : selectedWords.length
              ? tr(isAr, `Add ${selectedWords.length} word${selectedWords.length === 1 ? "" : "s"}`, `أضف ${num(selectedWords.length, true)} كلمة`)
              : tr(isAr, "Pick the words to add", "اختار الكلمات اللي تضيفها")}
        </button>
      </div>
    </div>
  );
}
