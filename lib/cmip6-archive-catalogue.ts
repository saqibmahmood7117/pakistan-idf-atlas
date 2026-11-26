import inventory from "./data/cmip6-archive-catalogue.json" with { type: "json" };
import { cmip6ModelFolder, type Cmip6Catalogue } from "./cmip6-online.ts";

type AnnualSpan = { firstYear: number; lastYear: number; filenameStem: string };
const publishedFiles: Record<string, Record<string, Record<string, AnnualSpan>>> = inventory;

export type Cmip6CatalogueSelection = Pick<Cmip6Catalogue, "model" | "scenario"> & {
  member?: string;
  startYear: number;
  endYear: number;
};

export function findCmip6ArchiveCatalogue({
  model, scenario, member, startYear, endYear,
}: Cmip6CatalogueSelection): Cmip6Catalogue | null {
  const modelFolder = cmip6ModelFolder(model);
  const members = publishedFiles[modelFolder]?.[scenario];
  if (!members) return null;

  const availableMembers = Object.keys(members).sort();
  const selectedMember = !member || member === "auto" ? availableMembers[0] : member;
  const span = members[selectedMember];
  if (!span) return null;
  const { firstYear, lastYear, filenameStem } = span;
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) ||
      startYear < firstYear || endYear > lastYear || endYear < startYear) return null;

  return {
    model, modelFolder, scenario, availableMembers, selectedMember,
    files: Array.from({ length: endYear - startYear + 1 }, (_, offset) => {
      const year = startYear + offset;
      return { year, fileName: `${filenameStem}_${year}_v2.0.nc` };
    }),
    retrievalService: "NASA Open Data archive · published v2.0 inventory",
  };
}
