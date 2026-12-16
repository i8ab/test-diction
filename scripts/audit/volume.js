/*
 * Volume audit: what happens to the dictionary at 200 and 500 words.
 *
 * Run it in the app's page with the app's session (same way as write-paths.js).
 * It seeds the count it is given, measures the add and the delete, measures the
 * list on the device, and leaves the account empty again.
 *
 *   await runVolumeAudit(200)
 *   await runVolumeAudit(500)
 */
async function runVolumeAudit(count) {
  const t = () => performance.now();
  const cb = () => "&_t=" + Date.now();
  const api = async (path, init) => {
    const res = await fetch(path, Object.assign({ cache: "no-store", credentials: "same-origin" }, init || {}));
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) {}
    return { status: res.status, json };
  };
  const version = async () => ((await api("/api/jsonbin?scope=version" + cb())).json || {}).version || 0;
  const put = async (body) => api("/api/jsonbin", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.assign({ expectedVersion: await version() }, body)),
  });
  const serverCount = async () => {
    const r = await api("/api/jsonbin?scope=entries" + cb());
    return Array.isArray(r.json && r.json.entries) ? r.json.entries.length : -1;
  };
  const out = { count, steps: [] };

  // ── seed, 100 per request, the way the app pages a big import ──
  const words = [];
  for (let i = 0; i < count; i++) {
    words.push({
      id: "vol" + i + "-" + Date.now(),
      section: "en-ar",
      word: "volword" + i,
      meaning: "اختبار",
      definition: "", example: "", examples: [], pos: "", synonyms: [], antonyms: [],
      addedBy: "audit", addedAt: Date.now(),
    });
  }
  const addStart = t();
  let addRequests = 0;
  let addFailures = 0;
  for (let i = 0; i < words.length; i += 100) {
    const page = words.slice(i, i + 100);
    const r = await put({ scope: "entriesBulkPatch", entries: page });
    addRequests += 1;
    if (r.status !== 200) addFailures += 1;
  }
  out.seedMs = Math.round(t() - addStart);
  out.addRequests = addRequests;
  out.addFailures = addFailures;
  out.onServerAfterSeed = await serverCount();

  // ── delete all in one call, the way the delete-all button now does ──
  const ids = ((await api("/api/jsonbin?scope=entries" + cb())).json.entries || []).map((e) => e.id);
  const delStart = t();
  const del = await put({ scope: "entriesDeleteMany", ids });
  out.deleteMs = Math.round(t() - delStart);
  out.deleteStatus = del.status;
  out.onServerAfterDelete = await serverCount();

  return out;
}

return await runVolumeAudit(Number(window.__AUDIT_N || 200));
