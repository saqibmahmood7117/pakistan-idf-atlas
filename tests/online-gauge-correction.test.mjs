import assert from 'node:assert/strict';
import test from 'node:test';
import { compareStationAnnualDepths, correctStationRainfall } from '../lib/online-gauge-correction.ts';
import { endingHourRainfallDate, hourlyToDailyTotals } from '../lib/observed-idf.ts';

const day = (date, precipitationMm) => ({ date, precipitationMm, qc: 'test' });
const correctDaily = (gauge, source, method = 'monthly') => correctStationRainfall(gauge, source, source, row => row.date, method);

test('monthly station factors pool paired daily depths across years and scale other dates of the same month', () => {
  const gauge = [
    day('2021-07-25', 12), day('2021-08-26', 2), day('2022-07-26', 18), day('2022-07-27', 0),
    day('2022-07-28', 12), day('2022-07-30', 500), day('2022-08-27', 3),
  ];
  const source = [
    day('2021-07-25', 6), day('2021-08-26', 4), day('2022-07-25', 20), day('2022-07-26', 8),
    day('2022-07-27', 2), day('2022-07-28', 5), day('2022-08-27', 6), day('2022-08-28', 16),
  ];
  const { fit, records } = correctDaily(gauge, source);
  assert.equal(fit.reason, '');
  assert.equal(fit.matchedDays, 6);
  assert.equal(fit.firstDate, '2021-07-25');
  assert.equal(fit.lastDate, '2022-08-27');
  assert.deepEqual(fit.periods.map(month => [month.month, month.matchedDays, month.gaugeMeanMm, month.sourceMeanMm, month.factor]),
    [[7, 4, 10.5, 5.25, 2], [8, 2, 2.5, 5, 0.5]]);
  assert.deepEqual(records.map(row => row.precipitationMm), [12, 2, 40, 16, 4, 10, 3, 8]);
  assert.deepEqual(source.map(row => row.precipitationMm), [6, 4, 20, 8, 2, 5, 6, 16]);
});

test('a missing monthly factor blocks the correction, and invalid dates and nonfinite adjustments are reported', () => {
  const wet = [day('2022-08-26', 18)];
  const missing = correctDaily(wet, [...wet, day('2022-09-01', 10)]);
  assert.equal(missing.records, null);
  assert.match(missing.fit.reason, /September/);
  assert.equal(missing.fit.periods[0].factor, 1);
  assert.equal(missing.fit.periods[1].reason, 'No paired dates');
  assert.match(correctDaily(wet, [day('2022-08-25', 3)]).fit.reason, /shared/);
  assert.equal(correctDaily([day('2022-02-30', 1)], [day('2022-02-30', 2)]).fit.matchedDays, 0);
  const overflow = correctDaily(wet, [day('2022-08-26', 1), day('2022-08-27', 1e308)]);
  assert.equal(overflow.records, null);
  assert.match(overflow.fit.reason, /numeric range/);
});

test('dry months preserve zeros when no multiplier is defined and reject unresolved wet depths', () => {
  const wet = [day('2022-08-26', 18)];
  const dry = [day('2022-08-26', 0)];
  const dryBoth = correctDaily(dry, [...dry, day('2022-08-27', 0)]);
  assert.equal(dryBoth.fit.periods[0].status, 'Dry throughout');
  assert.equal(dryBoth.fit.periods[0].factor, null);
  assert.deepEqual(dryBoth.records.map(row => row.precipitationMm), [0, 0]);
  const dryGauge = correctDaily(dry, wet);
  assert.equal(dryGauge.fit.periods[0].factor, 0);
  assert.equal(dryGauge.records[0].precipitationMm, 0);
  const drySource = correctDaily(wet, dry);
  assert.equal(drySource.records, null);
  assert.equal(drySource.fit.periods[0].reason, 'Paired source mean is zero');
  assert.equal(correctDaily(dry, [...dry, day('2022-08-27', 10)]).records, null);
});

test('hourly scaling uses complete UTC days and assigns midnight depths to the preceding month', () => {
  const midnight = Date.UTC(2022, 6, 31);
  const hours = Array.from({ length: 49 }, (_, index) => ({
    timestamp: new Date(midnight + index * 3_600_000).toISOString().slice(0, 16),
    precipitationMm: index === 0 ? 100 : index <= 24 ? 1 : 2,
    qc: 'provider',
  }));
  const daily = hourlyToDailyTotals(hours, true);
  assert.deepEqual(daily.map(row => [row.date, row.precipitationMm]), [['2022-07-31', 24], ['2022-08-01', 48]]);
  assert.equal(hourlyToDailyTotals(hours.slice(0, -1), true).length, 1);
  const { fit, records } = correctStationRainfall(
    [day('2022-07-31', 48), day('2022-08-01', 24)], daily, hours.slice(1), row => endingHourRainfallDate(row.timestamp),
  );
  assert.deepEqual(fit.periods.map(month => month.factor), [2, 0.5]);
  assert.equal(records[23].timestamp, '2022-08-01T00:00');
  assert.equal(records[23].precipitationMm, 2);
  assert.equal(records[24].precipitationMm, 1);
});

test('daily linear scaling pools a centered calendar-day window across New Year and around leap day', () => {
  const source = [
    day('2019-02-28', 4), day('2019-03-01', 4), day('2020-02-29', 8), day('2020-12-20', 10),
    day('2021-01-01', 9), day('2021-01-02', 5), day('2021-01-16', 4), day('2021-01-17', 10),
  ];
  const gauge = [
    day('2019-02-28', 2), day('2019-03-01', 2), day('2020-12-20', 20),
    day('2021-01-02', 10), day('2021-01-16', 8), day('2021-01-17', 30),
  ];
  const { fit, records } = correctDaily(gauge, source, 'daily');
  const january1 = fit.periods.find(period => period.key === '01-01');
  assert.equal(january1.factor, 2);
  assert.equal(january1.matchedDays, 3);
  assert.equal(january1.lastDate, '2021-01-16');
  assert.equal(fit.periods.find(period => period.key === '02-29').factor, 0.5);
  assert.equal(records.find(row => row.date === '2021-01-01').precipitationMm, 18);
  assert.equal(records.find(row => row.date === '2020-02-29').precipitationMm, 4);
});

test('yearly scaling compares complete paired annual totals and exports whole-year depth independently of maxima', () => {
  const complete = Array.from({ length: 731 }, (_, index) =>
    new Date(Date.UTC(2020, 0, 1) + index * 86_400_000).toISOString().slice(0, 10));
  const source = [
    day('2019-08-01', 10), ...complete.map(date => day(date, 2)), day('2022-01-01', 10), day('2023-01-01', 2),
  ];
  const gauge = [day('2019-08-01', 400), ...complete.map(date => day(date, 3)), day('2022-01-01', 500)];
  const { fit, records } = correctDaily(gauge, source, 'yearly');
  assert.deepEqual(fit.completeYears, [2020, 2021]);
  assert.deepEqual(fit.excludedYears, [2019, 2022]);
  assert.equal(fit.periods[0].gaugeMeanMm, 1096.5);
  assert.equal(fit.periods[0].sourceMeanMm, 731);
  assert.equal(fit.periods[0].factor, 1.5);
  assert.equal(records.at(-1).precipitationMm, 3);
  const plot = rows => rows.map(row => ({ timestamp: row.date, precipitationMm: row.precipitationMm }));
  const annual = compareStationAnnualDepths(plot(source), plot(records), gauge, false);
  assert.equal(annual.rawMeanMm, 731);
  assert.equal(annual.correctedMeanMm, 1096.5);
  assert.deepEqual(annual.rows.filter(row => row.complete).map(row => [row.year, row.rawMm, row.correctedMm, row.gaugeMm]),
    [[2020, 732, 1098, 1098], [2021, 730, 1095, 1095]]);
  assert.equal(annual.rows.find(row => row.year === 2022).complete, false);
  assert.match(correctDaily(gauge.slice(0, 1), source, 'yearly').fit.reason, /complete calendar year/);
});

test('empirical quantile mapping interpolates monthly ranks, preserves zeros and extends the uppermost ratio', () => {
  const gauge = [day('2022-07-01', 0), day('2022-07-02', 2), day('2022-07-03', 9), day('2022-07-04', 28)];
  const source = [
    day('2022-07-01', 0), day('2022-07-02', 1), day('2022-07-03', 6), day('2022-07-04', 10),
    day('2022-07-05', 3.5), day('2022-07-06', 20),
  ];
  const { fit, records } = correctDaily(gauge, source, 'quantile');
  assert.deepEqual(fit.periods[0].mapping.map(point => [point.rawMm, point.correctedMm]), [[0, 0], [1, 2], [6, 9], [10, 28]]);
  assert.deepEqual(records.map(row => row.precipitationMm), [0, 2, 9, 28, 5.5, 56]);
  const tied = correctDaily(gauge, source.slice(0, 4).map((row, index) => index === 2 ? { ...row, precipitationMm: 1 } : row), 'quantile');
  assert.equal(tied.records[1].precipitationMm, 5.5);
  assert.equal(tied.records[2].precipitationMm, 5.5);
});

test('local intensity scaling estimates a wet-day cutoff and corrects the retained wet-day mean', () => {
  const source = [day('2022-07-01', 0), day('2022-07-02', 1), day('2022-07-03', 4), day('2022-07-04', 8)];
  const gauge = [day('2022-07-01', 0), day('2022-07-02', 0), day('2022-07-03', 4), day('2022-07-04', 14)];
  const { fit, records } = correctDaily(gauge, source, 'loci');
  assert.equal(fit.periods[0].thresholdMm, 1);
  assert.equal(fit.periods[0].factor, 1.5);
  assert.deepEqual(records.map(row => row.precipitationMm), [0, 0, 6, 12]);
  const tied = correctDaily(gauge, source.map(row => ({ ...row, precipitationMm: 1 })), 'loci');
  assert.equal(tied.records, null);
  assert.match(tied.fit.periods[0].reason, /cutoff/);
});

test('daily distribution corrections preserve hourly proportions and only use complete UTC rainfall days', () => {
  const date = Date.UTC(2022, 6, 31);
  const hours = Array.from({ length: 50 }, (_, index) => ({
    timestamp: new Date(date + (index + 1) * 3_600_000).toISOString().slice(0, 16),
    precipitationMm: index < 24 ? 1 : 2,
    qc: 'provider',
  }));
  const gauge = [day('2022-07-31', 48), day('2022-08-01', 24), day('2022-08-02', 900)];
  const { fit, records, rawRecords } = correctStationRainfall(
    gauge, hourlyToDailyTotals(hours, true), hours, row => endingHourRainfallDate(row.timestamp), 'quantile',
  );
  assert.equal(fit.excludedIntervals, 2);
  assert.equal(fit.matchedDays, 2);
  assert.equal(rawRecords.length, 48);
  assert.equal(records.length, 48);
  assert.equal(records[23].timestamp, '2022-08-01T00:00');
  assert.equal(records[23].precipitationMm, 2);
  assert.equal(records[24].precipitationMm, 1);
  assert.deepEqual(hourlyToDailyTotals(records, true).map(row => row.precipitationMm), [48, 24]);
});
