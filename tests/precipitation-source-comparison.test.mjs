import test from "node:test";
import assert from "node:assert/strict";
import { comparePrecipitationSources, rankPrecipitationSources } from "../lib/precipitation-source-comparison.ts";
import { shapImportanceAxis } from "../lib/shap-importance-chart.ts";
import { layoutShapSwarm, SHAP_FEATURE_COLORS, signedShapAxis } from "../lib/shap-beeswarm.ts";

function gaugeRecords(start = 2019, end = 2024) {
  const records = [];
  for (let date = new Date(Date.UTC(start, 0, 1)); date < new Date(Date.UTC(end, 0, 1)); date.setUTCDate(date.getUTCDate() + 1)) {
    const index = records.length;
    const precipitationMm = index % 9 ? index % 31 / 2 : 35 + index % 67;
    records.push({ date: date.toISOString().slice(0, 10), precipitationMm, qc: "synthetic" });
  }
  return records;
}

test("the SHAP plot starts at zero and fits positive, small, and all-zero scores", () => {
  assert.deepEqual(shapImportanceAxis(0), { maximum: 1, ticks: [0, .25, .5, .75, 1] });
  assert.deepEqual(shapImportanceAxis(14.018), { maximum: 15, ticks: [0, 5, 10, 15] });
  const small = shapImportanceAxis(0.000026);
  assert.ok(small.maximum >= 0.000026);
  assert.equal(small.ticks[0], 0);
  assert.equal(small.ticks.at(-1), small.maximum);
});

test("the beeswarm preserves signed impacts, colours by source depth, and stacks overlapping days", () => {
  const axis = signedShapAxis(-7.1, 61.9);
  assert.ok(axis.low <= -7.1 && axis.high >= 61.9 && axis.ticks.includes(0));
  assert.deepEqual(signedShapAxis(0, 0), { low: -1, high: 1, ticks: [-1, -.5, 0, .5, 1] });
  const dots = layoutShapSwarm([
    { impact: -2, depth: 0 }, { impact: 1, depth: 20 }, { impact: 1, depth: 20 },
  ], impact => 40 + impact * 10, 60);
  assert.deepEqual(dots.map(dot => dot.x), [20, 50, 50]);
  assert.deepEqual(dots.map(dot => dot.color), [0, SHAP_FEATURE_COLORS.length - 1, SHAP_FEATURE_COLORS.length - 1]);
  assert.notEqual(dots[1].offset, dots[2].offset);
});

test("default ranking uses mean absolute SHAP even when standalone accuracy ranks differ", () => {
  const gauge = gaugeRecords();
  const result = comparePrecipitationSources(gauge, [
    { source: "era5", records: gauge.map(row => ({ ...row, precipitationMm: 0 })) },
    { source: "chirps", records: gauge.map(row => ({ ...row, precipitationMm: row.precipitationMm + 100 })) },
    { source: "power", records: gauge.map(row => ({ ...row, precipitationMm: 1 })) },
  ]);
  const [highest, ...tied] = rankPrecipitationSources(result.scores);
  assert.deepEqual([highest.source, highest.rank], ["chirps", 1]);
  assert.ok(highest.meanAbsoluteShap > 0);
  assert.deepEqual(tied.map(row => [row.source, row.rank, row.meanAbsoluteShap]), [
    ["era5", 2, 0], ["power", 2, 0],
  ]);
  assert.ok(rankPrecipitationSources(result.scores, "rmse")[0].rmse < highest.rmse);
  assert.deepEqual(result.scores.map(row => row.source), ["era5", "chirps", "power"]);
});

test("source ranking uses matched validation days and timed annual maxima for one gauge", () => {
  const gauge = gaugeRecords();
  const early = gauge.map(row => ({ ...row, precipitationMm: row.precipitationMm > 60 ? row.precipitationMm - 35 : row.precipitationMm }));
  const late = gauge.map(row => ({ ...row, precipitationMm: row.precipitationMm > 60 ? row.precipitationMm : row.precipitationMm + 14 }));
  const result = comparePrecipitationSources(gauge, [
    { source: "imergEarly", records: early }, { source: "imerg", records: late },
  ]);
  assert.deepEqual(result.trainingYears, [2019, 2020, 2021, 2022]);
  assert.deepEqual(result.validationYears, [2023]);
  assert.equal(result.validationDays, 365);
  assert.ok(result.heavyDayCount > 0 && result.heavyThresholdMm > 60);
  assert.equal(rankPrecipitationSources(result.scores, "heavyMae")[0].source, "imerg");
  assert.equal(rankPrecipitationSources(result.scores, "maximaMae")[0].source, "imerg");
  assert.equal(rankPrecipitationSources(result.scores, "rmse")[0].source, "imergEarly");
});

test("linear SHAP uses training means and agrees with a two-feature Shapley calculation", () => {
  const gauge = gaugeRecords();
  const candidates = [
    { source: "era5", records: gauge },
    { source: "chirps", records: gauge.map(row => ({...row, precipitationMm: 5 + 0.9 * row.precipitationMm })) },
  ];
  const result = comparePrecipitationSources(gauge, candidates);
  const revisedGauge = gauge.map(row => row.date.startsWith("2023") ? { ...row, precipitationMm: 200 } : row);
  const revised = comparePrecipitationSources(revisedGauge, candidates);
  assert.deepEqual(revised.model, result.model);
  assert.equal(revised.heavyThresholdMm, result.heavyThresholdMm);
  assert.ok(result.modelRmse < result.baselineRmse);
  const { coefficients, background, baseMm } = result.model;
  const evaluate = (x, y) => baseMm + coefficients[0] * (x - background[0]) + coefficients[1] * (y - background[1]);
  for (const day of result.events) {
    const [x, y] = day.sourceMm;
    const f0 = evaluate(...background), f1 = evaluate(x, background[1]), f2 = evaluate(background[0], y), f12 = evaluate(x, y);
    assert.ok(Math.abs(day.shapMm[0] - ((f1 - f0) + (f12 - f2)) / 2) < 1e-10);
    assert.ok(Math.abs(day.shapMm[1] - ((f2 - f0) + (f12 - f1)) / 2) < 1e-10);
    assert.ok(Math.abs(day.predictionMm - f12) < 1e-10);
  }
});

test("missing candidate dates remove that year from both training and validation", () => {
  const gauge = gaugeRecords(2020, 2023);
  const incomplete = gauge.filter(row => !(row.date >= "2021-01-01" && row.date < "2021-03-01"));
  const result = comparePrecipitationSources(gauge, [
    {source:"era5", records:gauge}, {source:"chirps", records:incomplete},
  ]);
  assert.deepEqual(result.trainingYears, [2020]);
  assert.deepEqual(result.validationYears, [2022]);
  assert.equal(result.trainingDays, 366);
  assert.equal(result.validationDays, 365);
  assert.throws(() => comparePrecipitationSources(gauge, [
    {source:"era5", records:gauge}, {source:"chirps", records:incomplete.filter(row => row.date < "2022")},
  ]), /Two are needed/);
});

test("dry records keep ordinary scores but leave wet-tail error and bias undefined", () => {
  const gauge = gaugeRecords(2021, 2023).map(row => ({ ...row, precipitationMm: 0 }));
  const result = comparePrecipitationSources(gauge, [
    {source:"era5", records:gauge},
    {source:"power", records:gauge.map(row => ({...row, precipitationMm: 1}))},
  ]);
  assert.equal(result.heavyDayCount, 0);
  assert.equal(result.heavyThresholdMm, null);
  assert.ok(result.scores.every(row => row.heavyMae === null && row.biasPercent === null && row.meanAbsoluteShap === 0));
  assert.equal(rankPrecipitationSources(result.scores, "rmse")[0].source, "era5");
});
