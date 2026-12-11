import type { DailyRecord } from './observed-idf.ts';

export type StationRainfall = { fileName: string; records: DailyRecord[] };

type MatchedRainfall = {
  matchedDays: number;
  firstDate: string;
  lastDate: string;
  gaugeTotalMm: number;
  sourceTotalMm: number;
};

export type StationBiasCorrection =
  | (MatchedRainfall & { status: 'ready'; factor: number })
  | (MatchedRainfall & { status: 'unavailable'; reason: string });

function dailyDepths(records: readonly DailyRecord[]) {
  const dates = new Map<string, number>();
  for (const { date, precipitationMm } of records) {
    if (!Number.isFinite(precipitationMm) || precipitationMm < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const milliseconds = Date.parse(`${date}T00:00:00Z`);
    if (Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0, 10) === date) {
      dates.set(date, precipitationMm);
    }
  }
  return dates;
}

/** A single precipitation linear-scaling factor estimated from paired daily depths. */
export function fitStationBiasCorrection(gauge: readonly DailyRecord[], source: readonly DailyRecord[]): StationBiasCorrection {
  const observed = dailyDepths(gauge);
  const online = dailyDepths(source);
  const match: MatchedRainfall = { matchedDays: 0, firstDate: '', lastDate: '', gaugeTotalMm: 0, sourceTotalMm: 0 };
  for (const [date, gaugeMm] of observed) {
    const sourceMm = online.get(date);
    if (sourceMm === undefined) continue;
    match.matchedDays++;
    if (!match.firstDate || date < match.firstDate) match.firstDate = date;
    if (date > match.lastDate) match.lastDate = date;
    match.gaugeTotalMm += gaugeMm;
    match.sourceTotalMm += sourceMm;
  }
  if (!match.matchedDays) return { ...match, status: 'unavailable', reason: 'Choose a retrieval period with daily rainfall dates shared by the station and online source.' };
  if (!(match.sourceTotalMm > 0)) return { ...match, status: 'unavailable', reason: 'Online rainfall totals 0 mm on the matched days. Choose an overlapping period containing online rainfall.' };
  if (!(match.gaugeTotalMm > 0)) return { ...match, status: 'unavailable', reason: 'Gauge rainfall totals 0 mm on the matched days. Include observed wet days to estimate a positive correction factor.' };
  const factor = match.gaugeTotalMm / match.sourceTotalMm;
  if (!Number.isFinite(factor) || factor <= 0 || !Number.isFinite(match.sourceTotalMm))
    return { ...match, status: 'unavailable', reason: 'Check the matched precipitation depths and units. A finite positive factor is required.' };
  return { ...match, status: 'ready', factor };
}

export function scaleStationRainfall<Record extends { precipitationMm: number }>(
  records: readonly Record[], factor: number,
): Record[] | null {
  const adjusted: Record[] = [];
  for (const record of records) {
    const precipitationMm = record.precipitationMm * factor;
    if (!Number.isFinite(precipitationMm)) return null;
    adjusted.push({ ...record, precipitationMm });
  }
  return adjusted;
}
