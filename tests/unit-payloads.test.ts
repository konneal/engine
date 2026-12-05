// Typed-unit payloads are per DOCUMENT (engine 0.2.193). The legacy
// unit_payloads table is keyed by unit_id alone and a unit id is unique
// only within its publication — eleven carry a u:table-1 — so every MKO
// load overwrote the earlier documents' payloads. Observed live
// 2026-12-05: an answer citing OIML R 60-1 §5.1.2 Table 1 (the n_LC
// limits) rendered OIML R 91-2's influence-factors table under it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { unitPayloadRows, unitRowsById, publicationUnitRows, writeUnitDescription } from "../workers/worker_public/src/unitPayloads.ts";
import { contractV2, resolveBlocks } from "../workers/worker_public/src/refs.ts";
import { runTool } from "../workers/worker_public/src/tools.ts";
import type { StoreQuery } from "../workers/worker_public/src/ports/store.ts";

type Row = { unit_id: string; doc_id: string | null; type: string; docidentifier: string | null; edition: string | null; payload: string };

const LIMITS =
  '{"caption": "Maximum number of load cell verification intervals according to accuracy class", "columns": [{"label": "Class B"}], "rows": ["Lower limit | 5000"]}';
const FACTORS = '{"caption": "Climatic and mechanical influence factors and disturbances", "columns": [{"label": "#"}], "rows": ["1 | Dry heat"]}';

const R60 = { doc_id: "mko:oiml-r-60-1", docidentifier: "OIML R 60-1", edition: "2021" };
const R91 = { doc_id: "mko:oiml-r-91-2", docidentifier: "OIML R 91-2", edition: "2022" };

const docRows: Row[] = [
  { unit_id: "u:table-1", ...R60, type: "table", payload: LIMITS },
  { unit_id: "u:table-1", ...R91, type: "table", payload: FACTORS },
  { unit_id: "u:table-2", ...R60, type: "table", payload: '{"caption": "Examples of load cell classification"}' },
];
// the legacy survivor: whichever document loaded LAST kept the id
const legacyRows: Row[] = [
  { unit_id: "u:table-1", ...R91, type: "table", payload: FACTORS },
  { unit_id: "u:fig-1", ...R60, type: "figure", payload: '{"uri": "images/figure-1.svg", "description": "a load cell"}' },
];

function fakeDb(opts: { doc?: Row[]; legacy?: Row[] } = {}): StoreQuery & { queries: string[] } {
  const queries: string[] = [];
  const db: any = {
    queries,
    prepare(sql: string) {
      queries.push(sql);
      const table = sql.includes("unit_payloads_doc") ? "doc" : "legacy";
      return {
        bind(...values: unknown[]) {
          return {
            async all() {
              if (table === "doc" && opts.doc === undefined) throw new Error("no such table: unit_payloads_doc");
              const source = table === "doc" ? opts.doc ?? [] : opts.legacy ?? [];
              if (/unit_id IN \(/.test(sql)) {
                const ids = new Set(values.map(String));
                return { results: source.filter((r) => ids.has(r.unit_id)).map((r) => ({ ...r })) };
              }
              const [type, pattern] = values.map(String);
              const re = new RegExp("^" + pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$");
              return { results: source.filter((r) => r.type === type && re.test(String(r.docidentifier ?? ""))).map((r) => ({ ...r })) };
            },
            async first() {
              return (await this.all()).results[0] ?? null;
            },
            async run() {
              return {};
            },
          };
        },
        async all() {
          return this.bind().all();
        },
        async first() {
          return this.bind().first();
        },
        async run() {
          return {};
        },
      };
    },
    async batch() {
      return [];
    },
  };
  return db;
}

test("a ref resolves within the citing document, not to the id's last writer", async () => {
  const [row] = await unitPayloadRows(fakeDb({ doc: docRows, legacy: legacyRows }), [{ unit_id: "u:table-1", ...R60 }]);
  assert.ok(row);
  assert.equal(row.doc_id, R60.doc_id);
  assert.match(row.payload, /verification intervals/);
});

test("without the document-scoped table, a legacy row stands only for its own document", async () => {
  const db = fakeDb({ legacy: legacyRows });
  const [own, other] = await unitPayloadRows(db, [{ unit_id: "u:table-1", ...R91 }, { unit_id: "u:table-1", ...R60 }]);
  assert.equal(own?.doc_id, R91.doc_id);
  assert.equal(other, null); // never another publication's payload
});

test("a key that names no document keeps the by-id reading", async () => {
  const [row] = await unitPayloadRows(fakeDb({ doc: docRows, legacy: legacyRows }), [{ unit_id: "u:fig-1" }]);
  assert.equal(row?.doc_id, R60.doc_id);
  const [byName] = await unitPayloadRows(fakeDb({ legacy: legacyRows }), [{ unit_id: "u:table-1", docidentifier: "OIML R 91-2" }]);
  assert.equal(byName?.doc_id, R91.doc_id);
  const [wrongName] = await unitPayloadRows(fakeDb({ legacy: legacyRows }), [{ unit_id: "u:table-1", docidentifier: "OIML R 60-1" }]);
  assert.equal(wrongName, null);
});

// units.get by a bare id — every publication's row, each labelled (the
// 0.2.193 identity defect was still live on the tool: the legacy table
// answered with whichever publication loaded last)
test("unitRowsById: every document's row for one id; the legacy table only where the scoped one is absent", async () => {
  const rows = await unitRowsById(fakeDb({ doc: docRows, legacy: legacyRows }), "u:table-1");
  assert.deepEqual(rows.map((r) => r.doc_id).sort(), [R60.doc_id, R91.doc_id].sort());
  assert.match(rows.find((r) => r.doc_id === R60.doc_id)!.payload, /verification intervals/);
  assert.match(rows.find((r) => r.doc_id === R91.doc_id)!.payload, /influence factors/);
  const legacy = await unitRowsById(fakeDb({ legacy: legacyRows }), "u:table-1");
  assert.deepEqual(legacy.map((r) => r.doc_id), [R91.doc_id]);
});

test("units.get answers a bare id with every publication's unit, each labelled with its document", async () => {
  const r = await runTool({ DB: fakeDb({ doc: docRows, legacy: legacyRows }) } as any, { name: "units.get", args: { unit_id: "u:table-1" } }, "mcp");
  const out = JSON.parse(String((r as any).output));
  assert.deepEqual(out.map((b: any) => b.docidentifier).sort(), ["OIML R 60-1", "OIML R 91-2"]);
  assert.equal(out.find((b: any) => b.docidentifier === "OIML R 60-1").unit_id, "u:table-1");
  assert.match(JSON.stringify(out.find((b: any) => b.docidentifier === "OIML R 60-1").payload), /verification intervals/);
});

test("units.get with doc selects that publication's unit; a wrong doc is told where the id lives", async () => {
  const env = { DB: fakeDb({ doc: docRows, legacy: legacyRows }) } as any;
  const one = await runTool(env, { name: "units.get", args: { unit_id: "u:table-1", doc: "R 60-1" } }, "mcp");
  const out = JSON.parse(String((one as any).output));
  assert.equal(out.length, 1);
  assert.equal(out[0].docidentifier, "OIML R 60-1");
  const byYear = await runTool(env, { name: "units.get", args: { unit_id: "u:table-1", doc: "R 60-1:2021" } }, "mcp");
  assert.equal(JSON.parse(String((byYear as any).output))[0].docidentifier, "OIML R 60-1");
  const wrongYear = await runTool(env, { name: "units.get", args: { unit_id: "u:table-1", doc: "R 60-1:2006" } }, "mcp");
  assert.match(String((wrongYear as any).output), /No typed unit "u:table-1" exists for "R 60-1:2006"/);
  const wrong = await runTool(env, { name: "units.get", args: { unit_id: "u:table-1", doc: "R 76" } }, "mcp");
  assert.match(String((wrong as any).output), /The id exists in: OIML R 60-1; OIML R 91-2\. Ask again/);
});

test("units.get: an unknown id and a deployment without the document-scoped table", async () => {
  const env = { DB: fakeDb({ doc: docRows, legacy: legacyRows }) } as any;
  const none = await runTool(env, { name: "units.get", args: { unit_id: "u:table-9" } }, "mcp");
  assert.match(String((none as any).output), /No typed unit "u:table-9" exists in the indexed payloads/);
  const legacy = await runTool({ DB: fakeDb({ legacy: legacyRows }) } as any, { name: "units.get", args: { unit_id: "u:table-1" } }, "mcp");
  assert.deepEqual(JSON.parse(String((legacy as any).output)).map((b: any) => b.docidentifier), ["OIML R 91-2"]);
});

test("contract v2: the block under [[u:table-1]] is the citing passage's own table", async () => {
  const db = fakeDb({ doc: docRows, legacy: legacyRows });
  const used = [{ metadata: { unit_id: "u:table-1", ...R60 } }];
  const out = await contractV2(db, "The lower limit is 5 000. [[u:table-1]]", used);
  assert.equal(out.blocks.length, 1);
  assert.equal(out.blocks[0].docidentifier, "OIML R 60-1");
  assert.match(JSON.stringify(out.blocks[0].payload), /verification intervals/);
  // a deployment without the document-scoped table renders no block
  // rather than the other publication's payload
  const bare = await contractV2(fakeDb({ legacy: legacyRows }), "The lower limit is 5 000. [[u:table-1]]", used);
  assert.equal(bare.blocks.length, 0);
});

test("resolveBlocks without documents keeps its contract; with documents it is exact", async () => {
  const db = fakeDb({ doc: docRows, legacy: legacyRows });
  assert.equal((await resolveBlocks(db, ["u:table-1"]))[0]?.docidentifier, "OIML R 91-2");
  const docs = new Map([["u:table-1", { unit_id: "u:table-1", ...R60 }]]);
  assert.equal((await resolveBlocks(db, ["u:table-1"], docs))[0]?.docidentifier, "OIML R 60-1");
});

test("a publication's units come from the document-scoped table, every document included", async () => {
  const rows = await publicationUnitRows(fakeDb({ doc: docRows, legacy: legacyRows }), "table", "%R 60-1%", 8);
  assert.deepEqual(rows.map((r) => r.unit_id), ["u:table-1", "u:table-2"]);
  const legacyOnly = await publicationUnitRows(fakeDb({ legacy: legacyRows }), "table", "%R 91-2%", 8);
  assert.deepEqual(legacyOnly.map((r) => r.unit_id), ["u:table-1"]);
});

test("an empty key list asks the store for nothing", async () => {
  const db = fakeDb({ doc: docRows, legacy: legacyRows });
  assert.deepEqual(await unitPayloadRows(db, []), []);
  assert.equal(db.queries.length, 0);
});

// ── the caption write (the admin caption and vision-judge routes) ──
function recordingDb(opts: { docTableMissing?: boolean } = {}) {
  const writes: { sql: string; binds: unknown[] }[] = [];
  const db: any = {
    writes,
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            async run() {
              if (opts.docTableMissing && sql.includes("unit_payloads_doc")) throw new Error("no such table: unit_payloads_doc");
              writes.push({ sql, binds: values });
              return {};
            },
            async all() {
              return { results: [] };
            },
            async first() {
              return null;
            },
          };
        },
        async run() {
          return this.bind().run();
        },
        async all() {
          return { results: [] };
        },
        async first() {
          return null;
        },
      };
    },
    async batch() {
      return [];
    },
  };
  return db;
}

test("a caption for a named document lands on that document's row and on the legacy row only if it is the same document's", async () => {
  const db = recordingDb();
  await writeUnitDescription(db as any, "u:fig-1", "A load cell.", R60.doc_id);
  assert.equal(db.writes.length, 2);
  assert.match(db.writes[0].sql, /unit_payloads_doc/);
  assert.deepEqual(db.writes[0].binds, ["A load cell.", "u:fig-1", R60.doc_id]);
  assert.match(db.writes[1].sql, /unit_payloads SET payload/);
  assert.match(db.writes[1].sql, /\(?3 IS NULL OR doc_id = \?3\)/);
  assert.deepEqual(db.writes[1].binds, ["A load cell.", "u:fig-1", R60.doc_id]);
});

test("a caption for a bare unit id keeps the by-id write; a missing document table never blocks the legacy write", async () => {
  const bare = recordingDb();
  await writeUnitDescription(bare as any, "u:fig-1", "A load cell.");
  assert.equal(bare.writes.length, 1);
  assert.deepEqual(bare.writes[0].binds, ["A load cell.", "u:fig-1", null]);
  const noDocTable = recordingDb({ docTableMissing: true });
  await writeUnitDescription(noDocTable as any, "u:fig-1", "A load cell.", R60.doc_id);
  assert.equal(noDocTable.writes.length, 1);
  assert.match(noDocTable.writes[0].sql, /unit_payloads SET payload/);
});
