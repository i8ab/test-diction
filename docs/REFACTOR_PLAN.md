# Refactor Plan — Large Files & Architectural Debt

## API Phase D — Done (this pass)

`api/jsonbin.js` split without changing the public `/api/jsonbin` contract:

| Module | Role |
|--------|------|
| `api/jsonbin.js` | HTTP handler only (~950 lines) — GET/PUT router |
| `lib/jsonbinMappers.js` | Pure mappers (banner, exam, light entry/account, logs) |
| `lib/jsonbinDb.js` | Supabase I/O, version, upsert, save full/entries |
| `lib/jsonbinAuthz.js` | Ownership rules (`actorCode`, staff vs public) |

## Done in this pass

| Item | What changed |
|------|--------------|
| Structure guard | `scripts/check-large-files.mjs` backs the "don't grow the big files" rule with a measurement: every source file over 400 lines is listed against `scripts/large-files.baseline.json`, and growth past 50 net lines is flagged. Advisory by default (`--strict` to gate). |
| CI | `.github/workflows/ci.yml` runs `npm ci`, `npm test` and `npm run build` on every push and pull request. |
| Speech model consent | The on-device Whisper download (~43 MB) now asks first and shows real progress, in `src/components/common/SpeechModelPrompt.jsx`. Declining keeps practice on the device speech engine for the session. |
| Locale on the document | `<html lang>` and `dir` follow the active UI language. Before, an English user inherited `lang="ar"`, and switching Arabic → English left `dir="rtl"` applied to every `html[dir="rtl"]` rule until a reload. |
| Tests | `tests/speechModel.test.js` covers the download-progress aggregation and the session decline flag. |

## Still remaining (client)

### Phase A (finish)
1. Extract remaining auth-stage transitions still inline in App.
2. Target App.jsx < 800 lines over multiple PRs.

### Phase B — MainView.jsx
Finish moving render branches into panel/overlay components.

### Phase C — index.css
Split tokens / layout / components.

## Rules
- No new feature may increase App.jsx or MainView.jsx by more than ~50 net lines without extraction.
- Mobile ≤768px before merge.
- Do not reintroduce JWT/session scaffolding.
