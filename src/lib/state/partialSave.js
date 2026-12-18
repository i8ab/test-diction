/**
 * =============================================================================
 * PARTIAL SAVE RULES — apply to every future cloud write
 * =============================================================================
 *
 * Principle: only touch what changed. Never rewrite the whole site for a
 * small edit.
 *
 * Scopes (PUT /api/jsonbin with `scope` + expectedVersion):
 *
 *   accountPatch   { code, patch: { field: value, ... } }
 *                  → one account, only listed fields
 *
 *   accounts       { accounts, removeAccountCodes?, approveAccountCodes? }
 *                  → accounts table only (approve / bulk / delete)
 *
 *   entryPatch     { entry: { id, ... } }
 *                  → one dictionary word (add or edit)
 *
 *   entryDelete    { id }
 *                  → remove one word
 *
 *   settingsPatch  { key, value }
 *                  → one settings key:
 *                    site_banner | exam_config | academic_units | …
 *
 *   logsReplace    { logs: [...] }
 *                  → activity logs only (sign-in/out). Does not touch the
 *                    dictionary or accounts.
 *
 *   (no scope)     full record — ONLY for rare bulk ops (CSV import of
 *                  many rows, disaster recovery). Prefer granular scopes.
 *
 * Client helpers (cloudApi.js):
 *   patchAccountFields, saveAccountsOnly, patchEntry, deleteEntryRemote,
 *   patchSettings, saveLogsOnly, saveRecord (full, last resort)
 *   fetchAccountsBundle (accounts+version — prefer over fetchRecord for auth)
 *
 * When adding a new feature that writes to the cloud:
 *   1. Identify the smallest unit (one field / one row / one settings key).
 *   2. Use the matching scope above.
 *   3. Do optimistic UI locally, then one scoped PUT.
 *   4. Do NOT call saveRecord with the full dictionary just because many
 *      entries changed at once — use entriesBulkPatch (paged, 100/request)
 *      instead (see GRANULAR_ENTRY_LIMIT and BULK_PAGE_SIZE in cloudFlush.js).
 *      saveRecord should stay reserved for truly full-record scopes (CSV
 *      import that also touches accounts/settings/logs in the same write,
 *      disaster recovery).
 * =============================================================================
 */

/**
 * The book's rows are fixed content that ships with the app: they are never
 * written to an account. But a row of the book that an older build put on the
 * server has to be deleted there, or it comes back on every load and the shared
 * entries table keeps carrying it. So book rows are filtered out of what is
 * sent and kept in what is removed.
 */
export function planEntriesDiff({ base, next } = {}) {
  const diffed = diffEntries(base, next);
  const notBook = (e) => !e || e.addedBy !== "book";
  return {
    added: (diffed.added || []).filter(notBook),
    updated: (diffed.updated || []).filter(notBook),
    removed: diffed.removed || [],
  };
}

/** A word id that belongs to the book rather than to a person. */
export function isBookRowId(id) {
  return String(id == null ? "" : id).startsWith("book:");
}

/** Prefer per-entry patches when fewer than this many rows change. */
export const GRANULAR_ENTRY_LIMIT = 30;

/**
 * Diff two entry lists by id.
 * @returns {{ added: object[], updated: object[], removed: string[] }}
 */
export function diffEntries(before, after) {
  const beforeMap = new Map();
  for (const e of before || []) {
    if (e && e.id != null) beforeMap.set(String(e.id), e);
  }
  const afterMap = new Map();
  for (const e of after || []) {
    if (e && e.id != null) afterMap.set(String(e.id), e);
  }
  const added = [];
  const updated = [];
  const removed = [];
  for (const [id, e] of afterMap) {
    if (!beforeMap.has(id)) added.push(e);
    else {
      // Cheap structural compare
      try {
        if (JSON.stringify(beforeMap.get(id)) !== JSON.stringify(e)) updated.push(e);
      } catch (_) {
        updated.push(e);
      }
    }
  }
  for (const id of beforeMap.keys()) {
    if (!afterMap.has(id)) removed.push(id);
  }
  return { added, updated, removed };
}
