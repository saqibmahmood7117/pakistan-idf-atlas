import { LIVE_SOURCE_CONFIG, mergeDailyRecords, validIsoDate, type DailyGridSource } from "./online-precipitation.ts";
import type { DailyRecord } from "./observed-idf.ts";

const MERRA_DAILY = "https://esgf.nccs.nasa.gov/thredds/ncss/grid/bypass/CREATE-IP/reanalysis/MERRA2/day/atmos/pr.ncml";
const CPC_DAILY = "https://psl.noaa.gov/thredds/ncss/grid/Datasets/cpc_global_precip/";
const PERSIANN_DAILY = "https://www.ncei.noaa.gov/erddap/griddap/cdr_persiann_by_time_lon_lat.csv";
const VARIABLES = { merra2: "pr", cpcUnified: "precip", persiannCdr: "precipitation" } as const;

type GridRequest = { source: DailyGridSource; start: string; end: string; latitude: number; longitude: number };

export function parseDailyGridCsv(text: string, request: Pick<GridRequest, "source"> & Partial<Pick<GridRequest, "start" | "end">>) {
  const lines = text.trim().split(/\r?\n/);
  const columns = lines[0].split(",").map(value => value.trim().toLowerCase());
  const timeIndex = columns.indexOf("time");
  const latIndex = columns.findIndex(column => /^latitude(?:$|\[)/.test(column));
  const lonIndex = columns.findIndex(column => /^longitude(?:$|\[)/.test(column));
  const variable = VARIABLES[request.source];
  const valueIndex = columns.findIndex(column => column === variable || column.startsWith(variable + "["));
  if ([timeIndex, latIndex, lonIndex, valueIndex].includes(-1)) {
    throw new Error("The precipitation provider returned an unexpected grid CSV schema.");
  }

  const headerUnit = columns[valueIndex].match(/\[unit="?([^"\]]+)"?\]$/)?.[1];
  const dataOffset = headerUnit ? 1 : 2;
  const unit = (headerUnit ?? lines[1]?.split(",")[valueIndex] ?? "").trim().replace(/\s/g, "");
  const isFlux = request.source === "merra2";
  if (isFlux ? unit !== "kgm-2s-1" : !["mm", "mm/day", "mmd-1", "mmday-1"].includes(unit)) {
    throw new Error("The precipitation provider returned missing or unsupported units.");
  }
  const records: DailyRecord[] = [];
  let cell: { latitude: number; longitude: number } | undefined;
  for (const line of lines.slice(dataOffset)) {
    const fields = line.split(",");
    const date = (fields[timeIndex] ?? "").slice(0, 10);
    const valueText = fields[valueIndex]?.trim();
    if (!validIsoDate(date) || (request.start && date < request.start) ||
        (request.end && date > request.end) || !valueText) continue;
    const precipitationMm = Number(valueText) * (isFlux ? 86_400 : 1);
    const latitude = Number(fields[latIndex]?.trim() || NaN);
    const rawLongitude = Number(fields[lonIndex]?.trim() || NaN);
    const longitude = rawLongitude > 180 ? rawLongitude - 360 : rawLongitude;
    if (!Number.isFinite(precipitationMm) || precipitationMm < 0 || precipitationMm > 5_000 ||
        !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
    if (cell && (cell.latitude !== latitude || cell.longitude !== longitude)) {
      throw new Error("The precipitation provider returned multiple grid points for a point request.");
    }
    cell = { latitude, longitude };
    records.push({ date, precipitationMm, qc: "online provider daily grid value" });
  }
  return { records, cell };
}

function subsetUrl(request: GridRequest, year?: number) {
  if (request.source === "persiannCdr") {
    const longitude = (request.longitude + 360) % 360;
    const query = `precipitation[(${request.start}T00:00:00Z):1:(${request.end}T00:00:00Z)][(${longitude})][(${request.latitude})]`;
    return `${PERSIANN_DAILY}?${encodeURIComponent(query)}`;
  }
  const merra = request.source === "merra2";
  // This NCSS archive can label a point with the supplied coordinates. Request the native cell centre.
  const latitude = merra ? Math.round(request.latitude * 2) / 2 : request.latitude;
  const eastLongitude = (request.longitude + 360) % 360;
  const longitude = merra ? Math.round(eastLongitude / .625) * .625 || 360 : request.longitude;
  const base = merra ? MERRA_DAILY : `${CPC_DAILY}precip.${year}.nc`;
  const url = new URL(base);
  url.search = new URLSearchParams({
    var: VARIABLES[request.source],
    latitude: String(latitude),
    longitude: String(longitude),
    time_start: request.start + "T00:00:00Z",
    time_end: request.end + "T23:59:59Z",
    accept: "csv",
  }).toString();
  return url.toString();
}

export async function retrieveDailyGridPrecipitation(
  request: GridRequest,
  fetchSubset: (url: string) => Promise<Response>,
) {
  const config = LIVE_SOURCE_CONFIG[request.source];
  const firstYear = Number(request.start.slice(0, 4)), lastYear = Number(request.end.slice(0, 4));
  const subsets = request.source === "cpcUnified"
    ? Array.from({ length: lastYear - firstYear + 1 }, (_, index) => {
        const year = firstYear + index;
        return {
          year,
          start: year === firstYear ? request.start : `${year}-01-01`,
          end: year === lastYear ? request.end : `${year}-12-31`,
        };
      })
    : [{ year: undefined, start: request.start, end: request.end }];
  const groups: DailyRecord[][] = [];
  let referenceCell: { latitude: number; longitude: number } | undefined;
  for (let offset = 0; offset < subsets.length; offset += 4) {
    const results = await Promise.all(subsets.slice(offset, offset + 4).map(async ({ year, start, end }) => {
      const interval = { ...request, start, end };
      let response: Response;
      try {
        response = await fetchSubset(subsetUrl(interval, year));
      } catch (error) {
        const message = error instanceof Error ? error.message : "The provider request failed.";
        throw new Error(`${config.dataset}${year ? ` (${year})` : ""}. ${message}`);
      }
      return parseDailyGridCsv(await response.text(), interval);
    }));
    for (const { records, cell } of results) {
      if (!cell) continue;
      if (referenceCell && (referenceCell.latitude !== cell.latitude || referenceCell.longitude !== cell.longitude)) {
        throw new Error("The precipitation provider used different grid cells across the requested period.");
      }
      referenceCell = cell;
      groups.push(records);
    }
  }
  const records = mergeDailyRecords(groups);
  if (!referenceCell || !records.length) throw new Error(`${config.dataset} provider returned no valid rainfall for this point and period.`);
  return { records, cell: referenceCell };
}
