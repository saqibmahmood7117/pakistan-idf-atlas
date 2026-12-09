import { completeCmip6CalendarYear } from "./cmip6-annual.ts";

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
    if (data && completeCmip6CalendarYear(data, year)) {
      remember(key, data);
      return data;
    }
    await cache.delete(request);
  } catch {
    // The in-memory cache remains available if browser storage is disabled.
  }
}

export async function saveCmip6Year(key: string, data: AnnualSeries) {
  if (!completeCmip6CalendarYear(data, data.year)) return;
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

export type Cmip6RecoveryCounts = { browser: number; server: number; unavailable: number; incomplete: number };

export function describeCmip6Recovery(counts: Cmip6RecoveryCounts) {
  const parts: string[] = [];
  if (counts.server) parts.push(`${counts.server} restored from the server`);
  if (counts.browser) parts.push(`${counts.browser} reused from this browser`);
  if (counts.unavailable) parts.push(`server storage unavailable for ${counts.unavailable}`);
  if (counts.incomplete) parts.push(`${counts.incomplete} incomplete source years excluded from checkpoints`);
  return parts.length ? ` · ${parts.join(" · ")}` : "";
}

type YearFile = { year: number; fileName: string };
type RestorableYear = AnnualSeries & { serverCheckpoint?: string };

export async function resumeCmip6Series<T extends RestorableYear>(
  files: YearFile[],
  callbacks: {
    cacheKey: (file: YearFile) => string;
    restore: (missing: YearFile[]) => Promise<T[]>;
    retrieve: (file: YearFile) => Promise<T>;
    progress: (completed: number, counts: Cmip6RecoveryCounts) => void;
  },
  signal: AbortSignal,
) {
  const results = new Map<number, T>();
  const counts: Cmip6RecoveryCounts = { browser: 0, server: 0, unavailable: 0, incomplete: 0 };
  function report() {
    signal.throwIfAborted();
    callbacks.progress(results.size, { ...counts });
  }
  signal.throwIfAborted();
  await Promise.all(files.map(async file => {
    const local = await readCmip6Year<T>(callbacks.cacheKey(file), file.year);
    if (local) { results.set(file.year, local); counts.browser++; }
  }));
  report();
  const missing = files.filter(file => !results.has(file.year));
  if (missing.length) {
    // A missing cache service (or an older server) must not prevent live retrieval.
    const restored = await callbacks.restore(missing).catch(() => []);
    signal.throwIfAborted();
    const candidates = new Map(missing.map(file => [file.year, file]));
    await Promise.all(restored.map(async value => {
      const file = candidates.get(value?.year);
      if (!file || results.has(file.year) || !completeCmip6CalendarYear(value, file.year)) return;
      results.set(file.year, value);
      counts.server++;
      await saveCmip6Year(callbacks.cacheKey(file), value);
    }));
    report();
    await retrieveCmip6Years(missing.filter(file => !results.has(file.year)), async file => {
      const value = await callbacks.retrieve(file);
      results.set(file.year, value);
      if (value.serverCheckpoint === "restored") counts.server++;
      if (value.serverCheckpoint === "unavailable") counts.unavailable++;
      if (value.serverCheckpoint === "incomplete") counts.incomplete++;
    }, report, signal);
  }
  return files.map(file => results.get(file.year)!);
}
