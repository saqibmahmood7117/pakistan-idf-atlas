import { annualRainfallSummary } from './annual-rainfall.ts';
import type { DailyRecord } from './observed-idf.ts';
import type { PrecipitationPlotRecord } from './online-precipitation.ts';

export type StationRainfall = { fileName: string; records: DailyRecord[] };

const FANG = 'https://doi.org/10.5194/hess-19-2547-2015';
export const STATION_CORRECTION_METHODS = {
  daily: {
    label: 'Daily linear scaling',
    table: 'Daily precipitation correction factors',
    equation: 'F_d = paired gauge mean / paired source mean in the calendar-day window',
    description: 'For each calendar day, pool paired daily depths within 15 days on either side of that day across the overlap years. The 31-day window wraps across the year boundary.',
    referenceLabel: 'Tudaji et al. (2025), date-specific scaling in Eq. (3)',
    referenceUrl: 'https://doi.org/10.3390/hydrology12080218',
  },
  monthly: {
    label: 'Monthly linear scaling',
    table: 'Monthly precipitation correction factors',
    equation: 'F_m = paired gauge mean / paired source mean for that calendar month',
    description: 'Pool the same calendar month across the paired years. Divide the mean daily gauge depth by the mean daily source depth for that month.',
    referenceLabel: 'Fang et al. (2015), Eq. (5)',
    referenceUrl: FANG,
  },
  yearly: {
    label: 'Yearly linear scaling',
    table: 'Whole-year precipitation correction factor',
    equation: 'F = mean complete paired gauge annual total / mean complete paired source annual total',
    description: 'Sum daily depths for each complete paired calendar year. Divide the mean gauge annual total by the mean source annual total. Apply the resulting factor to the full selected source record.',
    referenceLabel: 'Fang et al. (2015), mean-ratio scaling in Eq. (5)',
    referenceUrl: FANG,
  },
  quantile: {
    label: 'Empirical quantile mapping',
    table: 'Monthly quantile mapping calibration',
    equation: 'P_corrected = inverse gauge distribution(source percentile of P_raw)',
    description: 'Match source and gauge rainfall quantiles within each calendar month. The Atlas interpolates between fitted points, preserves zero source depths and uses the uppermost fitted ratio above the calibration range.',
    referenceLabel: 'Fang et al. (2015), §3.2.6',
    referenceUrl: FANG,
  },
  loci: {
    label: 'Local intensity scaling (LOCI)',
    table: 'Monthly local intensity thresholds and factors',
    equation: 'P_corrected = P_raw × (mean gauge wet depth / mean retained source depth) above the cutoff',
    description: 'Choose a monthly source cutoff using the observed wet-day count. Set depths at or below the cutoff to zero and scale the remaining depths to the gauge wet-day mean. Tied depths and dry source days can limit the frequency match.',
    referenceLabel: 'Fang et al. (2015), Eq. (7)',
    referenceUrl: FANG,
  },
} as const;

export type StationCorrectionMethod = keyof typeof STATION_CORRECTION_METHODS;
export const STATION_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_MS = 86_400_000;
// A leap-year calendar includes a slot for 29 February. Each window uses observed pairs.
const calendarDays = Array.from({ length: 366 }, (_, index) =>
  new Date(Date.UTC(2000, 0, 1) + index * DAY_MS).toISOString().slice(5, 10));
const calendarDayIndex = new Map(calendarDays.map((key, index) => [key, index]));
const dailyWindowRadius = 15;

type DailyPair = { date: string; gaugeMm: number; sourceMm: number };
type MappingPoint = { rawMm: number; correctedMm: number };

export type StationPeriodCorrection = {
  key: string;
  label: string;
  month: number | null;
  matchedDays: number;
  firstDate: string;
  lastDate: string;
  gaugeTotalMm: number;
  sourceTotalMm: number;
  gaugeMeanMm: number | null;
  sourceMeanMm: number | null;
  gaugeWetDays: number;
  sourceWetDays: number;
  factor: number | null;
  thresholdMm?: number;
  mapping?: MappingPoint[];
  status: 'Estimated' | 'Dry throughout' | 'Unavailable';
  reason: string;
};

export type StationBiasCorrection = {
  method: StationCorrectionMethod;
  periods: StationPeriodCorrection[];
  matchedDays: number;
  firstDate: string;
  lastDate: string;
  completeYears: number[];
  excludedYears: number[];
  excludedIntervals: number;
  reason: string;
};

export type StationAnnualDepths = {
  rawMeanMm: number | null;
  correctedMeanMm: number | null;
  rows: {
    year: number;
    rawMm: number | null;
    correctedMm: number | null;
    gaugeMm: number | null;
    coverage: number;
    complete: boolean;
  }[];
};

export function compareStationAnnualDepths(
  raw: PrecipitationPlotRecord[], corrected: PrecipitationPlotRecord[], gauge: DailyRecord[], hourly: boolean,
): StationAnnualDepths {
  const options = { hourlyIntervalEnding: hourly };
  const before = annualRainfallSummary(raw, options);
  const after = annualRainfallSummary(corrected, options);
  const observed = annualRainfallSummary(gauge.map(row => ({ timestamp: row.date, precipitationMm: row.precipitationMm })));
  const adjustedYears = new Map(after.years.map(row => [row.year, row]));
  const observedYears = new Map(observed.years.filter(row => row.complete).map(row => [row.year, row.totalMm]));
  const rows = before.years.map(row => {
    const adjusted = adjustedYears.get(row.year);
    const complete = row.complete && adjusted?.complete === true;
    return {
      year: row.year, rawMm: row.totalMm, correctedMm: adjusted?.totalMm ?? null,
      gaugeMm: observedYears.get(row.year) ?? null, coverage: row.coverage, complete,
    };
  });
  return { rawMeanMm: before.meanMm, correctedMeanMm: after.meanMm, rows };
}

export function stationCorrectionUsesDailyTotals(method: StationCorrectionMethod) {
  return method === 'quantile' || method === 'loci';
}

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

function periodKey(method: StationCorrectionMethod, date: string) {
  if (method === 'yearly') return 'annual';
  return method === 'daily' ? date.slice(5, 10) : date.slice(5, 7);
}

function pairsForPeriod(method: StationCorrectionMethod, key: string, groups: Map<string, DailyPair[]>) {
  if (method !== 'daily') return groups.get(key) ?? [];
  const center = calendarDayIndex.get(key)!;
  const pairs: DailyPair[] = [];
  for (let offset = -dailyWindowRadius; offset <= dailyWindowRadius; offset++) {
    const keyInWindow = calendarDays[(center + offset + calendarDays.length) % calendarDays.length];
    const dayPairs = groups.get(keyInWindow);
    if (dayPairs) pairs.push(...dayPairs);
  }
  return pairs;
}

function empiricalMapping(pairs: DailyPair[]): MappingPoint[] {
  const source = pairs.map(row => row.sourceMm).sort((a, b) => a - b);
  const gauge = pairs.map(row => row.gaugeMm).sort((a, b) => a - b);
  const points: MappingPoint[] = [{ rawMm: 0, correctedMm: 0 }];
  for (let first = 0; first < source.length;) {
    let last = first;
    while (last + 1 < source.length && source[last + 1] === source[first]) last++;
    if (source[first] > 0) {
      // A tied source value uses its midrank in the empirical distributions.
      const midpoint = (first + last) / 2;
      const lower = gauge[Math.floor(midpoint)];
      const upper = gauge[Math.ceil(midpoint)];
      points.push({ rawMm: source[first], correctedMm: lower + (upper - lower) * (midpoint % 1) });
    }
    first = last + 1;
  }
  return points;
}

function computeLocalIntensity(pairs: DailyPair[], gaugeWetDays: number) {
  if (!gaugeWetDays) return { thresholdMm: 0, factor: 0 };
  const sorted = pairs.map(row => row.sourceMm).sort((a, b) => a - b);
  const thresholdMm = sorted[pairs.length - gaugeWetDays - 1] ?? 0;
  const sourceWet = sorted.filter(depth => depth > thresholdMm);
  const sourceWetTotal = sourceWet.reduce((sum, depth) => sum + depth, 0);
  const gaugeWetTotal = pairs.reduce((sum, row) => sum + row.gaugeMm, 0);
  const factor = sourceWetTotal ? (gaugeWetTotal / gaugeWetDays) / (sourceWetTotal / sourceWet.length) : null;
  return { thresholdMm, factor };
}

function summarizePeriod(
  method: StationCorrectionMethod, key: string, pairs: DailyPair[], hasSourceRain: boolean, completeYears: number,
): StationPeriodCorrection {
  const month = method === 'yearly' ? null : Number(key.slice(0, 2));
  const monthName = month === null ? '' : STATION_MONTH_NAMES[month - 1];
  const label = month === null ? 'Complete paired calendar years' : method === 'daily' ? `${monthName} ${Number(key.slice(3))}` : monthName;
  const meanCount = method === 'yearly' ? completeYears : pairs.length;
  let firstDate = '', lastDate = '', gaugeTotalMm = 0, sourceTotalMm = 0, gaugeWetDays = 0, sourceWetDays = 0;
  for (const pair of pairs) {
    if (!firstDate || pair.date < firstDate) firstDate = pair.date;
    if (pair.date > lastDate) lastDate = pair.date;
    gaugeTotalMm += pair.gaugeMm;
    sourceTotalMm += pair.sourceMm;
    if (pair.gaugeMm > 0) gaugeWetDays++;
    if (pair.sourceMm > 0) sourceWetDays++;
  }
  const measured = {
    key, label, month, matchedDays: pairs.length, firstDate, lastDate, gaugeTotalMm, sourceTotalMm,
    gaugeMeanMm: meanCount ? gaugeTotalMm / meanCount : null,
    sourceMeanMm: meanCount ? sourceTotalMm / meanCount : null,
    gaugeWetDays, sourceWetDays,
  };
  if (!pairs.length) return { ...measured, status: 'Unavailable', factor: null, reason: 'No paired dates' };
  if (!Number.isFinite(gaugeTotalMm) || !Number.isFinite(sourceTotalMm)) {
    return { ...measured, status: 'Unavailable', factor: null, reason: 'Rainfall total exceeds the numeric range' };
  }
  if (sourceTotalMm === 0) {
    return gaugeTotalMm === 0 && !hasSourceRain
      ? { ...measured, status: 'Dry throughout', factor: null, reason: 'All retrieved depths and paired gauge depths are zero' }
      : { ...measured, status: 'Unavailable', factor: null, reason: 'Paired source mean is zero' };
  }
  if (method === 'quantile') {
    return { ...measured, status: 'Estimated', factor: null, mapping: empiricalMapping(pairs), reason: '' };
  }
  if (method === 'loci') {
    const { thresholdMm, factor } = computeLocalIntensity(pairs, gaugeWetDays);
    return factor !== null && Number.isFinite(factor)
      ? { ...measured, status: 'Estimated', factor, thresholdMm, reason: '' }
      : { ...measured, status: 'Unavailable', factor: null, thresholdMm, reason: 'The cutoff leaves no usable paired source wet-day mean' };
  }
  // The paired means use an identical denominator, including the count of annual totals.
  const factor = gaugeTotalMm / sourceTotalMm;
  return Number.isFinite(factor) && (factor > 0 || gaugeTotalMm === 0)
    ? { ...measured, status: 'Estimated', factor, reason: '' }
    : { ...measured, status: 'Unavailable', factor: null, reason: 'Factor exceeds the numeric range' };
}

function mappedDepth(depth: number, points: MappingPoint[]) {
  const last = points[points.length - 1];
  if (depth >= last.rawMm) return last.correctedMm * (depth / last.rawMm);
  let left = 0, right = points.length - 1;
  while (right - left > 1) {
    const middle = Math.floor((left + right) / 2);
    if (points[middle].rawMm <= depth) left = middle;
    else right = middle;
  }
  const from = points[left], to = points[right];
  const fraction = (depth - from.rawMm) / (to.rawMm - from.rawMm);
  return from.correctedMm + fraction * (to.correctedMm - from.correctedMm);
}

function correctedDepth(depth: number, period: StationPeriodCorrection) {
  if (period.mapping) return mappedDepth(depth, period.mapping);
  if (period.thresholdMm !== undefined && depth <= period.thresholdMm) return 0;
  return period.factor === null ? depth : depth * period.factor;
}

/** Calibrate on matching daily depths and apply the chosen correction to native source readings. */
export function correctStationRainfall<Reading extends { precipitationMm: number }>(
  gauge: readonly DailyRecord[],
  sourceDaily: readonly DailyRecord[],
  source: Reading[],
  rainfallDate: (record: Reading) => string,
  method: StationCorrectionMethod = 'monthly',
): { fit: StationBiasCorrection; records: Reading[] | null; rawRecords: Reading[] } {
  const fit: StationBiasCorrection = {
    method, periods: [], matchedDays: 0, firstDate: '', lastDate: '',
    completeYears: [], excludedYears: [], excludedIntervals: 0, reason: '',
  };
  const observed = dailyDepths(gauge);
  const online = dailyDepths(sourceDaily);
  const byDay = stationCorrectionUsesDailyTotals(method);
  const rawRecords = byDay ? source.filter(row => online.has(rainfallDate(row))) : source;
  fit.excludedIntervals = source.length - rawRecords.length;
  const needed = new Map<string, boolean>();
  for (const row of rawRecords) {
    const date = rainfallDate(row);
    const key = periodKey(method, date);
    if (!calendarDayIndex.has(date.slice(5, 10))) {
      fit.reason = 'The source contains an invalid rainfall date.';
      return { fit, records: null, rawRecords };
    }
    needed.set(key, Boolean(needed.get(key)) || row.precipitationMm > 0);
  }

  let pairs: DailyPair[] = [];
  for (const [date, gaugeMm] of observed) {
    const sourceMm = online.get(date);
    if (sourceMm !== undefined) pairs.push({ date, gaugeMm, sourceMm });
  }
  if (method === 'yearly') {
    const coverage = annualRainfallSummary(pairs.map(pair => ({ timestamp: pair.date, precipitationMm: pair.sourceMm })));
    fit.completeYears = coverage.completeYears;
    fit.excludedYears = coverage.excludedYears;
    const years = new Set(fit.completeYears);
    pairs = pairs.filter(pair => years.has(Number(pair.date.slice(0, 4))));
  }
  const groups = new Map<string, DailyPair[]>();
  for (const pair of pairs) {
    const key = periodKey(method, pair.date);
    const group = groups.get(key);
    if (group) group.push(pair);
    else groups.set(key, [pair]);
    fit.matchedDays++;
    if (!fit.firstDate || pair.date < fit.firstDate) fit.firstDate = pair.date;
    if (pair.date > fit.lastDate) fit.lastDate = pair.date;
  }

  fit.periods = [...needed.keys()].sort().map(key => summarizePeriod(
    method, key, pairsForPeriod(method, key, groups), needed.get(key)!, fit.completeYears.length,
  ));
  const unavailable = fit.periods.filter(period => period.status === 'Unavailable');
  if (!rawRecords.length) {
    fit.reason = byDay ? 'This correction needs complete source rainfall days.' : 'No source depths are available for correction.';
  } else if (method === 'yearly' && !fit.completeYears.length) {
    fit.reason = 'Yearly linear scaling requires a complete calendar year of paired daily rainfall.';
  } else if (!fit.matchedDays) {
    fit.reason = 'Choose a retrieval period with daily rainfall dates shared by the station and source.';
  } else if (unavailable.length) {
    const labels = unavailable.slice(0, 4).map(period => period.label).join(', ');
    const additional = unavailable.length > 4 ? ` and ${unavailable.length - 4} more periods` : '';
    fit.reason = `Expand the paired station and source record for ${labels}${additional} to complete the correction.`;
  }
  if (fit.reason) return { fit, records: null, rawRecords };

  const factors = new Map(fit.periods.map(period => [period.key, period]));
  const dayDepths = new Map<string, number>();
  const records: Reading[] = [];
  for (const row of rawRecords) {
    const date = rainfallDate(row);
    const period = factors.get(periodKey(method, date))!;
    let precipitationMm: number;
    if (byDay) {
      const rawDay = online.get(date)!;
      let correctedDay = dayDepths.get(date);
      if (correctedDay === undefined) {
        correctedDay = correctedDepth(rawDay, period);
        dayDepths.set(date, correctedDay);
      }
      // Preserve the within-day distribution of hourly depths.
      precipitationMm = rawDay > 0 ? correctedDay * (row.precipitationMm / rawDay) : 0;
    } else {
      precipitationMm = correctedDepth(row.precipitationMm, period);
    }
    if (!Number.isFinite(precipitationMm)) {
      fit.reason = 'The scaled rainfall exceeds the numeric range. Check the units and paired depths.';
      return { fit, records: null, rawRecords };
    }
    records.push({ ...row, precipitationMm });
  }
  return { fit, records, rawRecords };
}
