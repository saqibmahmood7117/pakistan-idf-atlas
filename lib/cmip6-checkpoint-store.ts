import { AsyncLocalStorage } from "node:async_hooks";
import type { Cmip6CompleteResponse } from "./cmip6-annual.ts";

export type Cmip6CheckpointStore = {
  get: (key: string) => Promise<unknown>;
  put: (key: string, year: Cmip6CompleteResponse) => Promise<void>;
};

// The Sites Worker supplies its request's R2 binding through the normal route pipeline.
export const cmip6StoreContext = new AsyncLocalStorage<Cmip6CheckpointStore>();

export async function cmip6CheckpointStore(): Promise<Cmip6CheckpointStore | undefined> {
  const bucket = cmip6StoreContext.getStore();
  if (bucket) return bucket;
  if (process.env.VERCEL !== "1") return undefined;
  const { getCache } = await import("@vercel/functions");
  const cache = getCache({ namespace: "pakistan-idf-atlas-nex-pr" });
  return {
    get: key => cache.get(key),
    put: (key, year) => cache.set(key, year, { ttl: 30 * 86_400, name: "NASA annual rainfall subset" }),
  };
}
