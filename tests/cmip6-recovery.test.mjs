import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { completeCmip6CalendarYear } from "../lib/cmip6-annual.ts";
import { findCmip6ArchiveCatalogue } from "../lib/cmip6-archive-catalogue.ts";
import { recoverCmip6Years } from "../lib/cmip6-recovery.ts";
import { cmip6NetcdfTimeDates } from "../lib/cmip6-netcdf.ts";
import { resumeCmip6Series } from "../lib/cmip6-year-retrieval.ts";

const signal = new AbortController().signal;
const point = { model: "ACCESS-CM2", scenario: "ssp245", member: "r1i1p1f1", mode: "point", latitude: 34, longitude: 71.5 };
const file = { year: 2044, fileName: "pr_day_ACCESS-CM2_ssp245_r1i1p1f1_gn_2044_v2.0.nc" };

function annual(calendar, count) {
  const { dates } = cmip6NetcdfTimeDates(Array.from({ length: count }, (_, i) => i), "days since 2044-01-01", calendar);
  return { status: "complete", year: 2044, sourceCalendar: calendar, extractedGridCells: 1,
    records: dates.map((date, i) => ({ date, precipitationMm: i % 11, qc: "provider" })) };
}

test("the production route resumes 18 of 20 district years across sessions and extracts only the missing two", async () => {
  const { default: worker } = await import("../dist/server/index.js");
  const stored = new Map();
  const env = { BUCKET: {
    get: async key => stored.has(key) ? { json: async () => JSON.parse(stored.get(key)) } : null,
    put: async (key, value) => stored.set(key, value),
  }, ASSETS: { fetch: async () => new Response("Not found", {status: 404}) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const features = JSON.parse(readFileSync(new URL("../public/data/uploaded-districts.geojson", import.meta.url))).features;
  const geometry = features.find(f => f.properties.adm2_name === "Peshawar").geometry;
  const selection = { ...point, mode: "district", geometry };
  const { files } = findCmip6ArchiveCatalogue({ ...selection, startYear: 2041, endYear: 2060 });
  async function call(body) {
    const r = await worker.fetch(new Request("http://localhost/api/cmip6-precipitation", {
      method: "POST", body: JSON.stringify({ ...selection, ...body }), headers: { "content-type": "application/json" },
    }), env, ctx);
    const result = await r.json();
    assert.equal(r.status, 200, result.error);
    return result;
  }
  // The first session finishes 18 actual NASA files from the Atlas's verified source subset.
  for (const item of files.slice(0, 18)) {
    const result = await call({ action: "year", ...item, subsetArchive: true });
    assert.equal(result.serverCheckpoint, "saved");
  }
  assert.equal(stored.size, 18);
  const requested = [], updates = [];
  const restored = await resumeCmip6Series(files, {
    cacheKey: f => "independent-test-browser-" + f.fileName,
    restore: async missing => (await call({ action: "restore", files: missing })).years,
    retrieve: async f => { requested.push(f.year); return call({ action: "year", ...f, subsetArchive: true }); },
    progress: (n, counts) => updates.push({ n, ...counts }),
  }, signal);
  assert.deepEqual(requested, [2059, 2060]);
  assert.ok(updates.some(row => row.n === 18 && row.server === 18 && row.browser === 0));
  assert.equal(updates.at(-1).n, 20);
  assert.deepEqual(restored.map(row => row.year), files.map(f => f.year));
  assert.ok(restored.every(row => completeCmip6CalendarYear(row, row.year)));
  assert.equal(stored.size, 20);
  assert.deepEqual((await call({ action: "restore", files })).years.map(v => v.records), restored.map(v => v.records));
  const otherGeometry = features.find(f => f.properties.adm2_name === "Swat").geometry;
  assert.deepEqual((await call({ action: "restore", files, geometry: otherGeometry })).years, []);
});

test("checkpoint identity separates the model/grid, member, scenario, annual revision and extraction location", async () => {
  const data = annual("360_day", 360);
  const entries = new Map();
  const store = { get: async key => entries.get(key), put: async (key, value) => entries.set(key, value) };
  const first = await recoverCmip6Years(point, [file], store, signal, async () => ({...data, ncssUnavailable: true}));
  assert.equal(first.fresh.serverCheckpoint, "saved");
  const { restored } = await recoverCmip6Years(point, [file], store, signal);
  assert.equal(restored[0].serverCheckpoint, "restored");
  assert.equal(restored[0].ncssUnavailable, undefined);
  for (const change of [{model: "GFDL-CM4 (gr2)"}, {member: "r2i1p1f1"}, {scenario: "ssp585"}, {longitude: 71.50001},
    {mode: "district", geometry: {type: "Polygon", coordinates: [[[71,34],[72,34],[72,35],[71,34]]]}}]) {
    assert.deepEqual((await recoverCmip6Years({ ...point, ...change }, [file], store, signal)).restored, []);
  }
  const revision = { ...file, fileName: file.fileName.replace("v2.0", "v2.1") };
  assert.deepEqual((await recoverCmip6Years(point, [revision], store, signal)).restored, []);
});

test("only whole source-calendar years become checkpoints, and a storage outage preserves live results", async () => {
  const full = annual("standard", 366);
  const noLeap = annual("365_day", 365);
  const short = annual("360_day", 360);
  assert.ok([full, noLeap, short].every(v => completeCmip6CalendarYear(v, 2044)));
  const invalid = [
    { ...full, records: full.records.slice(0, 360) },
    { ...full, records: [full.records[0], ...full.records.slice(0, -1)] },
    { ...short, records: full.records.slice(0, 360) },
    { ...noLeap, records: full.records.slice(0, 365) },
    { ...full, records: [{ ...full.records[0], precipitationMm: -1 }, ...full.records.slice(1)] },
  ];
  let writes = 0;
  const store = { get: async () => undefined, put: async () => { writes++; } };
  for (const item of invalid) {
    const result = await recoverCmip6Years(point, [file], store, signal, async () => item);
    assert.equal(result.fresh.serverCheckpoint, "incomplete");
  }
  const offer = { status: "archive", year: file.year, sourceFileUrl: "NASA original", retrievalService: "NASA" };
  assert.deepEqual((await recoverCmip6Years(point, [file], store, signal, async () => offer)).fresh, offer);
  await assert.rejects(recoverCmip6Years(point, [file], store, signal, async () => { throw Error("provider failed"); }), /provider failed/);
  assert.equal(writes, 0);
  const offline = async () => { throw Error("storage offline"); };
  const result = await recoverCmip6Years(point, [file], { get: offline, put: offline }, signal, async () => full);
  assert.deepEqual(result.fresh.records, full.records);
  assert.equal(result.fresh.serverCheckpoint, "unavailable");
});
