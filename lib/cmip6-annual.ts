import type { DailyRecord } from "./observed-idf.ts";
import type { Cmip6GridSelection } from "./cmip6-online.ts";
import type { SpatialRainSnapshot } from "./spatial-precipitation.ts";

export type Cmip6AnnualResponse = {
  year: number;
  records: DailyRecord[];
  extractedGridCells: number;
  returnedLatitude?: number;
  returnedLongitude?: number;
  nearestCellFallback?: boolean;
  gridSelection?: Cmip6GridSelection;
  sourceTimeUnits?: string;
  sourceCalendar?: string;
  calendarConversion?: string;
  retrievalService?: string;
  providerSubsetUrl?: string;
  spatialCells?: SpatialRainSnapshot["cells"];
  serverCheckpoint?: "restored" | "saved" | "unavailable" | "incomplete";
};

export type Cmip6CompleteResponse = Cmip6AnnualResponse & { status: "complete"; ncssUnavailable?: boolean };
export type Cmip6ArchiveOffer = { status: "archive"; year: number; sourceFileUrl: string; retrievalService: string };

const DAY_MS = 86_400_000;

// CF 360-day dates keep their relative position within the Gregorian year.
export function aligned360DayIndex(dayOfYear: number, targetDays: number) {
  const position = (dayOfYear + 1) * targetDays / 360;
  const lower = Math.floor(position);
  return (position - lower === .5 && lower % 2 === 0 ? lower : Math.round(position)) - 1;
}

export function completeCmip6CalendarYear(value: unknown, year: unknown): boolean {
  if (!value || typeof value !== "object" || typeof year !== "number" || !Number.isInteger(year)) return false;
  const annual = value as Partial<Cmip6AnnualResponse>;
  if (annual.year !== year || !Array.isArray(annual.records)) return false;
  const calendar = annual.sourceCalendar === "NCSS CSV ISO dates" ? "standard" : annual.sourceCalendar ?? "standard";
  const noLeap = calendar === "noleap" || calendar === "365_day";
  const shortYear = calendar === "360_day";
  if (!noLeap && !shortYear && !["standard", "gregorian", "proleptic_gregorian", "julian"].includes(calendar)) return false;
  const start = Date.UTC(year, 0, 1);
  const gregorianDays = (Date.UTC(year + 1, 0, 1) - start) / DAY_MS;
  const days = shortYear ? 360 : noLeap ? 365 : gregorianDays;
  if (annual.records.length !== days) return false;
  return annual.records.every((row, index) => {
    const offset = shortYear ? aligned360DayIndex(index, gregorianDays)
      : noLeap && gregorianDays === 366 && index >= 59 ? index + 1 : index;
    const date = new Date(start + offset * DAY_MS).toISOString().slice(0, 10);
    return row?.date === date && Number.isFinite(row.precipitationMm) && row.precipitationMm >= 0;
  });
}
