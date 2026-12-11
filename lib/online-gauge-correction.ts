import type { DailyRecord } from './observed-idf.ts';

export type StationRainfall = { fileName: string; records: DailyRecord[] };

export const STATION_SCALING_REFERENCE = {
  label: 'Fang et al. (2015), Eq. (5)',
  url: 'https://doi.org/10.5194/hess-19-2547-2015',
} as const;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

type MonthlyPairs = {
  month: number;
  hasSourceRain: boolean;
  matchedDays: number;
  firstDate: string;
  lastDate: string;
  gaugeTotalMm: number;
  sourceTotalMm: number;
};

export type MonthlyStationFactor = Omit<MonthlyPairs, 'hasSourceRain'> & {
  monthName: string;
  gaugeMeanMmDay: number | null;
  sourceMeanMmDay: number | null;
  factor: number | null;
  status: 'Estimated' | 'Dry throughout' | 'Unavailable';
  reason: string;
};

export type StationBiasCorrection = {
  months: MonthlyStationFactor[];
  matchedDays: number;
  firstDate: string;
  lastDate: string;
  reason: string;
};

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

function monthForDate(date: string) {
  return Number(date.slice(5, 7));
}

function estimateMonth({ hasSourceRain, ...pairs }: MonthlyPairs): MonthlyStationFactor {
  const { month, matchedDays, gaugeTotalMm, sourceTotalMm } = pairs;
  const values = {
    ...pairs,
    monthName: MONTH_NAMES[month - 1],
    gaugeMeanMmDay: matchedDays ? gaugeTotalMm / matchedDays : null,
    sourceMeanMmDay: matchedDays ? sourceTotalMm / matchedDays : null,
  };
  if (!matchedDays) return { ...values, status: 'Unavailable', factor: null, reason: 'No paired dates' };
  if (!Number.isFinite(gaugeTotalMm) || !Number.isFinite(sourceTotalMm)) {
    return { ...values, status: 'Unavailable', factor: null, reason: 'Rainfall total exceeds the numeric range' };
  }
  if (sourceTotalMm === 0) {
    return gaugeTotalMm === 0 && !hasSourceRain
      ? { ...values, status: 'Dry throughout', factor: null, reason: 'All retrieved depths are zero and the paired gauge days are dry' }
      : { ...values, status: 'Unavailable', factor: null, reason: 'Paired source mean is zero' };
  }
  // The paired means have the same denominator, so their ratio equals the ratio of totals.
  const factor = gaugeTotalMm / sourceTotalMm;
  return Number.isFinite(factor) && (factor > 0 || gaugeTotalMm === 0)
    ? { ...values, status: 'Estimated', factor, reason: '' }
    : { ...values, status: 'Unavailable', factor: null, reason: 'Factor exceeds the numeric range' };
}

/** Monthly linear scaling on common days, applied to the source's native readings. */
export function correctStationRainfall<Reading extends { precipitationMm: number }>(
  gauge: readonly DailyRecord[],
  sourceDaily: readonly DailyRecord[],
  source: readonly Reading[],
  rainfallDate: (record: Reading) => string,
): { fit: StationBiasCorrection; records: Reading[] | null } {
  const fit: StationBiasCorrection = { months: [], matchedDays: 0, firstDate: '', lastDate: '', reason: '' };
  const pairedByMonth = new Map<number, MonthlyPairs>();
  for (const row of source) {
    const month = monthForDate(rainfallDate(row));
    if (!MONTH_NAMES[month - 1]) {
      fit.reason = 'The source contains an invalid rainfall date.';
      return { fit, records: null };
    }
    const pairs = pairedByMonth.get(month);
    if (pairs) {
      if (row.precipitationMm > 0) pairs.hasSourceRain = true;
    } else {
      pairedByMonth.set(month, {
        month, hasSourceRain: row.precipitationMm > 0, matchedDays: 0,
        firstDate: '', lastDate: '', gaugeTotalMm: 0, sourceTotalMm: 0,
      });
    }
  }
  const observed = dailyDepths(gauge);
  const online = dailyDepths(sourceDaily);
  for (const [date, gaugeMm] of observed) {
    const sourceMm = online.get(date);
    const pairs = pairedByMonth.get(monthForDate(date));
    if (sourceMm === undefined || !pairs) continue;
    pairs.matchedDays++;
    if (!pairs.firstDate || date < pairs.firstDate) pairs.firstDate = date;
    if (date > pairs.lastDate) pairs.lastDate = date;
    pairs.gaugeTotalMm += gaugeMm;
    pairs.sourceTotalMm += sourceMm;
    fit.matchedDays++;
    if (!fit.firstDate || date < fit.firstDate) fit.firstDate = date;
    if (date > fit.lastDate) fit.lastDate = date;
  }

  fit.months = [...pairedByMonth.values()].sort((a, b) => a.month - b.month).map(estimateMonth);
  const unavailable = fit.months.filter(month => month.status === 'Unavailable');
  if (!fit.matchedDays) {
    fit.reason = 'Choose a retrieval period with daily rainfall dates shared by the station and source.';
    return { fit, records: null };
  }
  if (unavailable.length) {
    fit.reason = `Expand the paired station and source record for ${unavailable.map(month => month.monthName).join(', ')} to complete the correction.`;
    return { fit, records: null };
  }
  const factors = new Map(fit.months.map(month => [month.month, month.factor]));
  const adjusted: Reading[] = [];
  for (const record of source) {
    const factor = factors.get(monthForDate(rainfallDate(record)));
    // A month with a blank factor at this stage has only zero depths.
    const precipitationMm = factor == null ? record.precipitationMm : record.precipitationMm * factor;
    if (!Number.isFinite(precipitationMm)) {
      fit.reason = 'The scaled rainfall exceeds the numeric range. Check the units and paired depths.';
      return { fit, records: null };
    }
    adjusted.push({ ...record, precipitationMm });
  }
  return { fit, records: adjusted };
}
