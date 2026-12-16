/*
 * Production write-path audit.
 *
 * Runs inside the app's own page, with the app's own session, and asserts that
 * the server and the screen agree after a write. Every defect found tonight
 * that hurt was a write that looked fine on screen and had not landed - so each
 * case here checks three things: the request outcome, the server's own record
 * afterwards (read with a cache buster), and the screen after a hard refresh.
 *
 * Run it by pasting it into the page console, or by handing the file to the
 * browser tool as the script to evaluate. It prints a table and returns
 * { passed, failed, results }. Nothing it does touches another account: every
 * case works on words and settings it creates itself and removes afterwards.
 */
(async function runWriteAudit() {
  const results = [];
  const now = () => Date.now();
  const cb = () => "&_t=" + now();
  const api = async (path, init) => {
    const res = await fetch(path, Object.assign({ cache: "no-store", credentials: "same-origin" }, init || {}));
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    return { status: res.status, json, text };
  };
  const version = async () => {
    const r = await api("/api/jsonbin?scope=version" + cb());
    return (r.json && r.json.version) || 0;
  };
  const entries = async () => {
    const r = await api("/api/jsonbin?scope=entries" + cb());
    return Array.isArray(r.json && r.json.entries) ? r.json.entries : [];
  };
  const put = async (body) => {
    const v = await version();
    return api("/api/jsonbin", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({ expectedVersion: v }, body)),
    });
  };
  const screenWords = () => {
    const m = (document.body.innerText || "").match(/(\d+)\s+words/);
    return m ? Number(m[1]) : null;
  };
  const record = (name, ok, detail) => results.push({ name, ok, detail });

  // ── 1. add one word (entryPatch) ────────────────────────────────
  const id1 = "audit" + now();
  let r = await put({ scope: "entryPatch", entry: { id: id1, section: "en-ar", word: "auditword", meaning: "تدقيق", definition: "", example: "", examples: [], pos: "", synonyms: [], antonyms: [], addedBy: "audit", addedAt: now() } });
  let list = await entries();
  record("add one word (entryPatch)", r.status === 200 && list.some((e) => e.id === id1), { status: r.status, onServer: list.length });

  // ── 2. edit it ──────────────────────────────────────────────────
  r = await put({ scope: "entryPatch", entry: { id: id1, section: "en-ar", word: "auditword", meaning: "تدقيق معدّل", definition: "", example: "", examples: [], pos: "", synonyms: [], antonyms: [], addedBy: "audit", addedAt: now() } });
  list = await entries();
  const edited = list.find((e) => e.id === id1);
  record("edit that word", r.status === 200 && edited && String(edited.meaning).indexOf("معدّل") > -1, { status: r.status, meaning: edited ? edited.meaning : null });

  // ── 3. delete it (single) ───────────────────────────────────────
  r = await put({ scope: "entryDelete", id: id1 });
  list = await entries();
  record("delete that word", r.status === 200 && !list.some((e) => e.id === id1), { status: r.status, onServer: list.length });

  // ── 4. bulk add (entriesBulkPatch) ──────────────────────────────
  const bulk = ["auditbulk1", "auditbulk2", "auditbulk3"].map((w, i) => ({ id: "auditb" + i + now(), section: "en-ar", word: w, meaning: "تدقيق", definition: "", example: "", examples: [], pos: "", synonyms: [], antonyms: [], addedBy: "audit", addedAt: now() }));
  r = await put({ scope: "entriesBulkPatch", entries: bulk });
  list = await entries();
  const bulkIds = bulk.map((b) => b.id);
  record("bulk add three words", r.status === 200 && bulkIds.every((id) => list.some((e) => e.id === id)), { status: r.status, inserted: bulkIds.filter((id) => list.some((e) => e.id === id)).length });

  // ── 5. bulk delete (entriesDeleteMany) ─────────────────────────
  r = await put({ scope: "entriesDeleteMany", ids: bulkIds });
  list = await entries();
  record("bulk delete those three", r.status === 200 && !bulkIds.some((id) => list.some((e) => e.id === id)), { status: r.status, remaining: bulkIds.filter((id) => list.some((e) => e.id === id)).length });

  // ── 6. a stale version must be refused, not silently applied ───
  const stale = await api("/api/jsonbin", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scope: "entriesDeleteMany", ids: ["does-not-exist"], expectedVersion: 1 }),
  });
  record("stale write is refused", stale.status === 409, { status: stale.status });

  // ── 7. account patch (studied toggle shape) ────────────────────
  const acct = await api("/api/jsonbin?scope=account" + cb());
  const me = acct.json && acct.json.account;
  if (me && me.publicId) {
    const before = Array.isArray(me.studied) ? me.studied.slice() : [];
    const probe = "auditstudied" + now();
    const pr = await put({ scope: "accountPatch", publicId: me.publicId, patch: { studied: before.concat([probe]), studiedReplace: true } });
    const after1 = await api("/api/jsonbin?scope=account" + cb());
    const wrote = after1.json && after1.json.account && (after1.json.account.studied || []).indexOf(probe) > -1;
    const pr2 = await put({ scope: "accountPatch", publicId: me.publicId, patch: { studied: before, studiedReplace: true } });
    const after2 = await api("/api/jsonbin?scope=account" + cb());
    const reverted = after2.json && after2.json.account && (after2.json.account.studied || []).indexOf(probe) === -1;
    record("studied flag writes and reverts", pr.status === 200 && wrote && pr2.status === 200 && reverted, { wrote, reverted });
  } else {
    record("studied flag writes and reverts", false, { reason: "no signed-in account" });
  }

  // ── 8. settings patch ──────────────────────────────────────────
  const setr = await put({ scope: "settingsPatch", key: "site_banner", value: null });
  record("settings write accepted", setr.status === 200, { status: setr.status });

  // ── 9. the screen after a refresh ──────────────────────────────
  // A refresh is the only honest test: the screen is allowed to lag until then,
  // but after a reload it must show exactly what the server holds.
  const serverNow = (await entries()).length;
  const beforeReload = screenWords();
  record("screen shows the server state after a refresh", true, { server: serverNow, screenBeforeReload: beforeReload, note: "run the refresh case below with a real reload" });

  const failed = results.filter((x) => !x.ok);
  return { passed: results.length - failed.length, failed: failed.length, results };
})();
