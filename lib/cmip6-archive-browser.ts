import type { Cmip6ArchiveJob, Cmip6ArchiveMessage, Cmip6ArchiveResult } from "./cmip6-archive.worker.ts";

type ArchiveSlot = { worker?: Worker; queue: Promise<unknown>; pending: number };
const slots: ArchiveSlot[] = Array.from({ length: 2 }, () => ({ queue: Promise.resolve(), pending: 0 }));

export function processCmip6ArchiveInBrowser(
  job: Cmip6ArchiveJob,
  onProgress?: (message: string) => void,
  signal?: AbortSignal,
) {
  // A full annual archive can exceed 200 MB. Allow a second transfer on devices
  // with enough reported memory while keeping one on lower-memory browsers.
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;
  const slot = memory >= 4 && slots[1].pending < slots[0].pending ? slots[1] : slots[0];
  slot.pending += 1;
  const result = slot.queue.then(() => {
    signal?.throwIfAborted();
    const worker = slot.worker ??= new Worker(new URL("./cmip6-archive.worker.ts", import.meta.url), {type: "module"});
    return new Promise<Cmip6ArchiveResult>((resolve, reject) => {
      function cleanup() {
        signal?.removeEventListener("abort", abort);
        worker.onmessage = null;
        worker.onerror = null;
      }
      function abort() {
        cleanup();
        worker.terminate();
        slot.worker = undefined;
        reject(signal?.reason ?? new DOMException("Retrieval cancelled", "AbortError"));
      }
      signal?.addEventListener("abort", abort, {once: true});
      worker.onmessage = ({data}: MessageEvent<Cmip6ArchiveMessage>) => {
        if (data.type === "progress") {
          onProgress?.(data.message);
          return;
        }
        cleanup();
        if (data.type === "error") reject(new Error(`NASA archive ${job.year}: ${data.message}`));
        else resolve(data.result);
      };
      worker.onerror = () => {
        cleanup();
        worker.terminate();
        slot.worker = undefined;
        reject(new Error(`The browser could not process NASA archive ${job.year}.`));
      };
      worker.postMessage(job);
    });
  }).finally(() => { slot.pending -= 1; });
  slot.queue = result.catch(() => undefined);
  return result;
}
