# El-Moasser book content

The questions that come from the book live here, in the app itself. Everyone who
opens the tool sees them, signed in or not, with no import step.

`book.json` is empty until the extracted unit data arrives. To fill it, add one
object per lesson to `lessons`:

```json
{
  "branch": "vocabulary",
  "unit": 1,
  "slot": 1,
  "title": "Lesson 1 — Social Media and Self-Image",
  "words": [
    {
      "word": "resilience",
      "pos": "noun",
      "meaning": "مرونة",
      "family": [{ "word": "resilient", "pos": "adjective", "meaning": "مرن" }]
    }
  ],
  "questions": [
    {
      "stem": "His ____ impressed everyone in the interview.",
      "options": ["resilient", "resilience", "resiliently", "resiling"],
      "correct": "resilience",
      "type": "mcq",
      "passage": "",
      "explanation": "…",
      "source": "p.12 q3"
    }
  ]
}
```

Rules the loader enforces, so a bad row is reported rather than half-loaded:

- `branch` is `vocabulary` or `grammar`.
- `unit` is 1–5. `slot` is 1–4, the lesson's place in the unit.
- `title` is the book's own name for the lesson. Vocabulary reads
  `Lesson 1 — Social Media and Self-Image`; grammar reads
  `Grammar Lesson 1 — <its name>`.
- Every question has a `stem`, exactly four filled `options`, and a `correct`
  that is one of them (or `correctIndex` 0–3).
- `type` is `mcq`, `complete` or `passage`. A `passage` question carries the
  passage in `passage`.
- A lesson may carry `words` instead of, or as well as, `questions`.

Personal imports are separate: they stay on the account and sync between his
devices. The picker shows both together, and a lesson that exists in both keeps
the book's title and holds both sets of questions.
