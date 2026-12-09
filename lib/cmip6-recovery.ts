import { Annotation, END, START, StateGraph } from "@langchain/langgraph/web";
import { completeCmip6CalendarYear, type Cmip6ArchiveOffer, type Cmip6CompleteResponse } from "./cmip6-annual.ts";
import type { Cmip6CheckpointStore } from "./cmip6-checkpoint-store.ts";
import type { OnlineGeometry } from "./online-precipitation.ts";

export type Cmip6File = { year: number; fileName: string };
type Subset = Cmip6CompleteResponse | Cmip6ArchiveOffer;
type Selection = {
  model: string; scenario: string; member: string; mode: "point" | "district";
  latitude: number; longitude: number; geometry?: OnlineGeometry;
};

const State = Annotation.Root({
  files: Annotation<Array<{ year: number; key: string }>>(),
  lookupOnly: Annotation<boolean>(),
  restored: Annotation<Cmip6CompleteResponse[]>(),
  fresh: Annotation<Subset | undefined>(),
});
const Context = Annotation.Root({
  store: Annotation<Cmip6CheckpointStore | undefined>(),
  retrieve: Annotation<(() => Promise<Subset>) | undefined>(),
});

function verifiedSubset(value: unknown, year: number): Cmip6CompleteResponse | undefined {
  const result = value as Partial<Cmip6CompleteResponse> | null;
  if (result?.status === "complete" && Number.isInteger(result.extractedGridCells) &&
      (result.extractedGridCells ?? 0) > 0 && completeCmip6CalendarYear(result, year)) return result as Cmip6CompleteResponse;
}

// Each verified annual result is its own atomic checkpoint. Overlapping runs can
// share years without updating a mutable list of dates or holding a server job open.
const workflow = new StateGraph(State, Context)
  .addNode("restore_years", async ({ files }, { context }) => {
    const store = context?.store;
    if (!store) return { restored: [] };
    const results = await Promise.all(files.map(async file => {
      try {
        const saved = verifiedSubset(await store.get(file.key), file.year);
        if (saved) return { ...saved, serverCheckpoint: "restored" as const };
      } catch {
        // A temporarily unavailable cache can be rebuilt from the original file.
      }
    }));
    return { restored: results.filter(item => item !== undefined) };
  })
  .addNode("retrieve_year", async (_state, { context }) => {
    if (!context?.retrieve) throw new Error("Missing annual extraction step.");
    return { fresh: await context.retrieve() };
  })
  .addNode("save_year", async ({ files, fresh }, { context }) => {
    if (fresh?.status !== "complete") return {};
    if (!verifiedSubset(fresh, files[0].year)) return { fresh: { ...fresh, serverCheckpoint: "incomplete" as const } };
    if (context?.store) {
      // Outage and cache flags describe this request only. Keep the source and calendar.
      const value = { ...fresh };
      delete value.ncssUnavailable;
      delete value.serverCheckpoint;
      try {
        await context.store.put(files[0].key, value);
        return { fresh: { ...fresh, serverCheckpoint: "saved" as const } };
      } catch {
        // Keep the rainfall available to the analysis and its browser cache.
      }
    }
    return { fresh: { ...fresh, serverCheckpoint: "unavailable" as const } };
  })
  .addEdge(START, "restore_years")
  .addConditionalEdges("restore_years", state => state.lookupOnly || state.restored.length > 0 ? END : "retrieve_year")
  .addEdge("retrieve_year", "save_year")
  .addEdge("save_year", END)
  .compile();

export async function recoverCmip6Years(
  selection: Selection, files: Cmip6File[], store: Cmip6CheckpointStore | undefined,
  signal: AbortSignal, retrieve?: () => Promise<Subset>,
) {
  if (retrieve && files.length !== 1) throw new Error("An extraction step requires exactly one annual file.");
  signal.throwIfAborted();
  const location = selection.mode === "district" ? [selection.geometry!.type, selection.geometry!.coordinates]
    : [selection.latitude, selection.longitude];
  const identity = [selection.model, selection.scenario, selection.member, selection.mode, location];
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(identity)));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const keys = files.map(file => ({ year: file.year, key: `nex-pr/native-v1/${hash}/${file.fileName}` }));
  return workflow.invoke({ files: keys, lookupOnly: !retrieve }, { context: { store, retrieve }, signal });
}
