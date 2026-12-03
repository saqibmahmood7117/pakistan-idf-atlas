import { annualMaxima, assess, type DailyRecord } from "./observed-idf.ts";
import { validIsoDate, type LiveOnlineSource } from "./online-precipitation.ts";

export type ComparableSource = Exclude<LiveOnlineSource, "era5land">;
export type RankingMetric = "meanAbsoluteShap" | "heavyMae" | "maximaMae" | "rmse";

type Candidate = { source: ComparableSource; records: DailyRecord[] };
type MatchedDay = { date: string; gaugeMm: number; sourceMm: number[] };

export type SourceScore = {
  source: ComparableSource;
  heavyMae: number | null;
  maximaMae: number;
  rmse: number;
  biasPercent: number | null;
  meanAbsoluteShap: number;
};

export const SOURCE_RANKING_METRICS = {
  meanAbsoluteShap: "Mean absolute SHAP",
  heavyMae: "Heavy-rain MAE",
  maximaMae: "Annual-maximum MAE",
  rmse: "All-day RMSE",
} satisfies Record<RankingMetric, string>;

const RIDGE_PENALTY = 0.01;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const squared = (value: number) => value * value;

function solveRidge(matrix: number[][], response: number[]) {
  // The positive ridge penalty makes the covariance matrix positive definite.
  const count = response.length;
  const rows = matrix.map((row, index) => [...row, response[index]]);
  for (let column = 0; column < count; column += 1) {
    for (let row = column + 1; row < count; row += 1) {
      const ratio = rows[row][column] / rows[column][column];
      for (let entry = column + 1; entry <= count; entry += 1) {
        rows[row][entry] -= ratio * rows[column][entry];
      }
    }
  }
  const weights = Array<number>(count).fill(0);
  for (let row = count - 1; row >= 0; row -= 1) {
    let residual = rows[row][count];
    for (let column = row + 1; column < count; column += 1) {
      residual -= rows[row][column] * weights[column];
    }
    weights[row] = residual / rows[row][row];
  }
  return weights;
}

function fitRainfallModel(days: MatchedDay[], featureCount: number) {
  const columns = Array.from({ length: featureCount }, (_, index) =>
    days.map(day => day.sourceMm[index]),
  );
  const background = columns.map(mean);
  const stddev = columns.map((column, index) =>
    Math.sqrt(mean(column.map(value => squared(value - background[index])))) || 1,
  );
  const standardized = columns.map((column, index) =>
    column.map(value => (value - background[index]) / stddev[index]),
  );
  const baseMm = mean(days.map(day => day.gaugeMm));
  const covariance = standardized.map((column, i) => standardized.map((other, j) =>
    mean(column.map((value, row) => value * other[row])) + (i === j ? RIDGE_PENALTY : 0),
  ));
  const response = standardized.map(column =>
    mean(column.map((value, row) => value * (days[row].gaugeMm - baseMm))),
  );
  const coefficients = solveRidge(covariance, response).map((weight, index) => weight / stddev[index]);
  return { baseMm, background, coefficients };
}

function validDailyRecords(records: DailyRecord[]) {
  return assess(records.filter(record => validIsoDate(record.date))).records;
}

export function comparePrecipitationSources(gauge: DailyRecord[], candidates: Candidate[]) {
  if (candidates.length < 2 || new Set(candidates.map(candidate => candidate.source)).size !== candidates.length) {
    throw new Error("Choose at least two different precipitation sources.");
  }

  const byDate = candidates.map(candidate => new Map(
    validDailyRecords(candidate.records).map(record => [record.date, record.precipitationMm]),
  ));
  const common = validDailyRecords(gauge).flatMap(record => {
    const values = byDate.map(source => source.get(record.date));
    if (!values.every(value => value !== undefined)) return [];
    return [{ date: record.date, gaugeMm: record.precipitationMm, sourceMm: values }];
  });
  const eligibleYears = annualMaxima(common.map(day => ({
    date: day.date, precipitationMm: day.gaugeMm, qc: "common gauge date",
  })), 1).map(row => row.year);
  if (eligibleYears.length < 2) {
    throw new Error(`Found ${eligibleYears.length} common years with at least 90% daily coverage. Two are needed for separate training and validation years. Review the date range and selected sources.`);
  }

  const validationCount = Math.max(1, Math.ceil(eligibleYears.length / 5));
  const trainingYears = eligibleYears.slice(0, -validationCount);
  const validationYears = eligibleYears.slice(-validationCount);
  const training = common.filter(day => trainingYears.includes(Number(day.date.slice(0, 4))));
  const validation = common.filter(day => validationYears.includes(Number(day.date.slice(0, 4))));
  const wetTraining = training.map(day => day.gaugeMm).filter(depth => depth >= 1).sort((a, b) => a - b);
  const heavyThresholdMm = wetTraining[Math.ceil(wetTraining.length * .95) - 1] ?? null;
  const heavyDays = heavyThresholdMm === null ? [] : validation.filter(day => day.gaugeMm >= heavyThresholdMm);

  const model = fitRainfallModel(training, candidates.length);
  const events = validation.map(day => {
    // Exact interventional SHAP for a linear model on the training background.
    const shapMm = model.coefficients.map((coefficient, index) =>
      coefficient * (day.sourceMm[index] - model.background[index]),
    );
    return { ...day, shapMm, predictionMm: model.baseMm + shapMm.reduce((sum, value) => sum + value, 0) };
  });
  const gaugeMaximum = annualMaxima(validation.map(day => ({
    date: day.date, precipitationMm: day.gaugeMm, qc: "common validation date",
  })), 1);
  const gaugeTotal = validation.reduce((sum, day) => sum + day.gaugeMm, 0);
  const scores = candidates.map<SourceScore>((candidate, index) => {
    const errors = validation.map(day => day.sourceMm[index] - day.gaugeMm);
    const sourceMaximum = annualMaxima(validation.map(day => ({
      date: day.date, precipitationMm: day.sourceMm[index], qc: "common validation date",
    })), 1);
    return {
      source: candidate.source,
      heavyMae: heavyDays.length ? mean(heavyDays.map(day => Math.abs(day.sourceMm[index] - day.gaugeMm))) : null,
      maximaMae: mean(sourceMaximum.map((row, year) => Math.abs(row.depthMm - gaugeMaximum[year].depthMm))),
      rmse: Math.sqrt(mean(errors.map(squared))),
      biasPercent: gaugeTotal ? 100 * errors.reduce((sum, value) => sum + value, 0) / gaugeTotal : null,
      meanAbsoluteShap: mean(events.map(day => Math.abs(day.shapMm[index]))),
    };
  });

  return {
    scores, model, events, trainingYears, validationYears, heavyThresholdMm,
    trainingDays: training.length,
    validationDays: validation.length,
    validationStart: validation[0].date,
    validationEnd: validation.at(-1)!.date,
    heavyDayCount: heavyDays.length,
    modelRmse: Math.sqrt(mean(events.map(day => squared(day.predictionMm - day.gaugeMm)))),
    baselineRmse: Math.sqrt(mean(validation.map(day => squared(model.baseMm - day.gaugeMm)))),
  };
}

export type PrecipitationComparison = ReturnType<typeof comparePrecipitationSources>;

export function rankPrecipitationSources(scores: SourceScore[], metric: RankingMetric = "meanAbsoluteShap") {
  const compare = (a: SourceScore, b: SourceScore) => {
    if (metric === "meanAbsoluteShap") return b.meanAbsoluteShap - a.meanAbsoluteShap;
    return (a[metric] ?? Infinity) - (b[metric] ?? Infinity) || a.rmse - b.rmse;
  };
  const ordered = [...scores].sort(compare);
  let rank = 1;
  return ordered.map((score, index) => {
    if (index > 0 && compare(ordered[index - 1], score) !== 0) rank = index + 1;
    return { ...score, rank };
  });
}
