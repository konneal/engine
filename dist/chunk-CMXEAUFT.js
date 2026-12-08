// workers/worker_public/src/unitPayloads.ts
var COLS = "unit_id, doc_id, type, docidentifier, edition, payload";
function belongs(row, key) {
  if (!key.doc_id && !key.docidentifier) return true;
  if (key.doc_id) return row.doc_id === key.doc_id;
  return row.docidentifier === key.docidentifier;
}
async function byIds(db, table, ids) {
  const ph = ids.map((_, i) => `?${i + 1}`).join(",");
  try {
    const res = await db.prepare(`SELECT ${COLS} FROM ${table} WHERE unit_id IN (${ph})`).bind(...ids).all();
    return res.results ?? [];
  } catch {
    return null;
  }
}
async function unitPayloadRows(db, keys) {
  const out = new Array(keys.length).fill(null);
  if (!keys.length) return out;
  const ids = [...new Set(keys.map((k) => k.unit_id))];
  const scoped = keys.some((k) => k.doc_id) ? await byIds(db, "unit_payloads_doc", ids) : null;
  const byDoc = /* @__PURE__ */ new Map();
  for (const r of scoped ?? []) byDoc.set(`${r.unit_id}|${r.doc_id}`, r);
  const legacy = /* @__PURE__ */ new Map();
  for (const r of await byIds(db, "unit_payloads", ids) ?? []) if (!legacy.has(r.unit_id)) legacy.set(r.unit_id, r);
  keys.forEach((key, i) => {
    let row = key.doc_id ? byDoc.get(`${key.unit_id}|${key.doc_id}`) ?? null : null;
    const l = legacy.get(key.unit_id);
    if (!row && l && belongs(l, key)) row = l;
    out[i] = row;
  });
  return out;
}
async function unitRowsById(db, unitId) {
  const scoped = await byIds(db, "unit_payloads_doc", [unitId]);
  if (scoped?.length) return scoped;
  return await byIds(db, "unit_payloads", [unitId]) ?? [];
}
async function publicationUnitRows(db, type, docidentifierLike, limit) {
  for (const table of ["unit_payloads_doc", "unit_payloads"]) {
    try {
      const res = await db.prepare(`SELECT ${COLS} FROM ${table} WHERE type = ?1 AND docidentifier LIKE ?2 LIMIT ${limit}`).bind(type, docidentifierLike).all();
      return res.results ?? [];
    } catch {
    }
  }
  return [];
}
async function writeUnitDescription(db, unitId, description, docId) {
  if (docId) {
    try {
      await db.prepare("UPDATE unit_payloads_doc SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND doc_id = ?3").bind(description, unitId, docId).run();
    } catch {
    }
  }
  await db.prepare("UPDATE unit_payloads SET payload = json_set(payload, '$.description', ?1) WHERE unit_id = ?2 AND (?3 IS NULL OR doc_id = ?3)").bind(description, unitId, docId ?? null).run();
}

export {
  unitPayloadRows,
  unitRowsById,
  publicationUnitRows,
  writeUnitDescription
};
