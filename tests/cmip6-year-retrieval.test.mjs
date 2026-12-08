import assert from "node:assert/strict";
import test from "node:test";
import {
  preferCmip6CompactArchive, readCmip6Year, recordCmip6SubsetServiceFailure, retrieveCmip6Years, saveCmip6Year,
} from "../lib/cmip6-year-retrieval.ts";

test("repeated subset service outages temporarily prefer compact archive extraction across model selections", () => {
  recordCmip6SubsetServiceFailure(1_000);
  assert.equal(preferCmip6CompactArchive(1_001), false);
  recordCmip6SubsetServiceFailure(2_000);
  assert.equal(preferCmip6CompactArchive(2_001), true);
  assert.equal(preferCmip6CompactArchive(92_000), false);
});

test("GCM year retrieval starts the next year as soon as a slot opens and preserves year order", async () => {
  const years = [2041, 2042, 2043, 2044, 2045, 2046, 2047];
  const started = [];
  const completed = [];
  const pending = new Map();
  const signal = new AbortController().signal;
  const retrieving = retrieveCmip6Years(years, year => new Promise(resolve => {
    started.push(year);
    pending.set(year, () => resolve(year));
  }), count => completed.push(count), signal);

  assert.deepEqual(started, years.slice(0, 5));
  pending.get(2042)();
  await new Promise(setImmediate);
  assert.deepEqual(started, years.slice(0, 6));
  assert.deepEqual(completed, [1]);
  pending.get(2044)();
  await new Promise(setImmediate);
  assert.deepEqual(started, years);
  for (const resolve of pending.values()) resolve();
  assert.deepEqual(await retrieving, years);
  assert.deepEqual(completed, [1, 2, 3, 4, 5, 6, 7]);
});

test("cancelling GCM retrieval stops new year requests and completion messages", async () => {
  const controller = new AbortController();
  const pending = [];
  const retrieving = retrieveCmip6Years([1, 2, 3, 4, 5, 6], year => new Promise(resolve => {
    pending.push(() => resolve(year));
  }), () => { assert.fail("An aborted year must not advance progress."); }, controller.signal);
  const rejected = assert.rejects(retrieving, { name: "AbortError" });
  controller.abort();
  assert.equal(pending.length, 5);
  for (const resolve of pending) resolve();
  await rejected;
  assert.equal(pending.length, 5);
});

test("the browser reuses complete same-selection GCM years after a reload", async () => {
  const entries = new Map();
  const previousCaches = Object.getOwnPropertyDescriptor(globalThis, "caches");
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", { value: new URL("https://atlas.test"), configurable: true });
  Object.defineProperty(globalThis, "caches", {
    configurable: true,
    value: {
      open: async () => ({
        put: async (request, response) => entries.set(request.url, response.clone()),
        match: async request => entries.get(request.url)?.clone(),
        delete: async request => entries.delete(request.url),
      }),
    },
  });
  const year = 2041;
  const fileName = "pr_day_ACCESS-CM2_ssp245_r1i1p1f1_gn_2041_v2.0.nc";
  const key = JSON.stringify({ year, fileName, mode: "point", latitude: 34, longitude: 71.5 });
  const complete = {
    year, retrievalService: "NASA test data", records: Array.from({ length: 365 }, (_, day) => ({
      date: new Date(Date.UTC(year, 0, day + 1)).toISOString().slice(0, 10),
      precipitationMm: day % 5,
    })),
  };
  try {
    await saveCmip6Year(key, complete);
    assert.equal(entries.size, 1);
    assert.deepEqual(await readCmip6Year(key, year), complete);
    const { readCmip6Year: afterReload } = await import("../lib/cmip6-year-retrieval.ts?reload");
    assert.deepEqual(await afterReload(key, year), complete);
    assert.equal(await afterReload(key.replace("71.5", "73.0"), year), undefined);
    assert.equal(await afterReload(key.replace("v2.0", "v2.1"), year), undefined);
    const partialKey = key.replace("71.5", "71.75");
    await saveCmip6Year(partialKey, { ...complete, records: complete.records.slice(0, 200) });
    assert.equal(await afterReload(partialKey, year), undefined);
    assert.equal(entries.size, 1);
  } finally {
    if (previousCaches) Object.defineProperty(globalThis, "caches", previousCaches);
    else delete globalThis.caches;
    if (previousLocation) Object.defineProperty(globalThis, "location", previousLocation);
    else delete globalThis.location;
  }
});
