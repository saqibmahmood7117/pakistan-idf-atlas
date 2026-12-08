import { validIsoDate } from "./online-precipitation.ts";

const CONCURRENT_YEARS = 5;
const ANNUAL_CACHE = "pakistan-idf-nasa-annual-v1";
const SAVED_YEAR_LIMIT = 640;
const CACHE_AGE_MS = 30 * 86_400_000;

type AnnualSeries = { year: number; records: { date: string }[] };
const tabCache = new Map<string, AnnualSeries>();
let writesSinceCleanup = 0;
let lastNcssFailure = -Infinity;
let preferArchiveUntil = 0;

export function recordCmip6SubsetServiceFailure(now = Date.now()) {
  if (now - lastNcssFailure < 60_000) preferArchiveUntil = now + 90_000;
  lastNcssFailure = now;
}

export function preferCmip6CompactArchive(now = Date.now()) {
  return preferArchiveUntil > now;
}

export async function retrieveCmip6Years<File, Result>(
  files: readonly File[],
  retrieve: (file: File) => Promise<Result>,
  onCompleted: (years: number) => void,
  signal: AbortSignal,
): Promise<Result[]> {
  const results = new Array<Result>(files.length);
  let next = 0;
  let completed = 0;
  let failure: { cause: unknown } | undefined;

  async function retrieveNext() {
    while (!failure && next < files.length) {
      const index = next++;
      try {
        signal.throwIfAborted();
        results[index] = await retrieve(files[index]);
        signal.throwIfAborted();
        onCompleted(++completed);
      } catch (cause) {
        failure ??= { cause };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENT_YEARS, files.length) }, retrieveNext));
  signal.throwIfAborted();
  if (failure) throw failure.cause;
  return results;
}

function remember(key: string, data: AnnualSeries) {
  tabCache.set(key, data);
  if (tabCache.size > 80) tabCache.delete(tabCache.keys().next().value!);
}

async function cacheRequest(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return new Request(new URL(`/cmip6-cache/${hash}`, location.origin));
}

function isFullYear(data: AnnualSeries | null, year: unknown) {
  return data?.year === year && Array.isArray(data?.records) && data.records.length >= 360 &&
    data.records.every(record => validIsoDate(record?.date) && record.date.startsWith(`${year}-`));
}

export async function readCmip6Year<T extends AnnualSeries>(key: string, year: unknown) {
  const local = tabCache.get(key);
  if (local && local.year === year) return local as T;
  try {
    const cache = await caches.open(ANNUAL_CACHE);
    const request = await cacheRequest(key);
    const response = await cache.match(request);
    if (!response) return;
    const savedAt = Number(response.headers.get("x-atlas-cached-at"));
    const data: T | null = Date.now() - savedAt < CACHE_AGE_MS ? await response.json() : null;
    if (data && isFullYear(data, year)) {
      remember(key, data);
      return data;
    }
    await cache.delete(request);
  } catch {
    // The in-memory cache remains available if browser storage is disabled.
  }
}

export async function saveCmip6Year(key: string, data: AnnualSeries) {
  if (!isFullYear(data, data.year)) return;
  remember(key, data);
  try {
    const cache = await caches.open(ANNUAL_CACHE);
    await cache.put(await cacheRequest(key), new Response(JSON.stringify(data), {
      headers: { "content-type": "application/json", "x-atlas-cached-at": String(Date.now()) },
    }));
    if (++writesSinceCleanup >= 16) {
      writesSinceCleanup = 0;
      const entries = await cache.keys();
      await Promise.all(entries.slice(0, Math.max(0, entries.length - SAVED_YEAR_LIMIT)).map(entry => cache.delete(entry)));
    }
  } catch {
    // A full browser cache does not affect the retrieved daily series.
  }
}
