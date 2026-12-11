import assert from 'node:assert/strict';
import test from 'node:test';
import { correctStationRainfall } from '../lib/online-gauge-correction.ts';
import { endingHourRainfallDate, hourlyToDailyTotals } from '../lib/observed-idf.ts';

const day = (date, precipitationMm) => ({ date, precipitationMm, qc: 'test' });
const correctDaily = (gauge, source) => correctStationRainfall(gauge, source, source, row => row.date);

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
  assert.deepEqual(fit.months.map(month => [month.month, month.matchedDays, month.gaugeMeanMmDay, month.sourceMeanMmDay, month.factor]),
    [[7, 4, 10.5, 5.25, 2], [8, 2, 2.5, 5, 0.5]]);
  assert.deepEqual(records.map(row => row.precipitationMm), [12, 2, 40, 16, 4, 10, 3, 8]);
  assert.deepEqual(source.map(row => row.precipitationMm), [6, 4, 20, 8, 2, 5, 6, 16]);
});

test('a missing monthly factor blocks the correction, and invalid dates and nonfinite adjustments are reported', () => {
  const wet = [day('2022-08-26', 18)];
  const missing = correctDaily(wet, [...wet, day('2022-09-01', 10)]);
  assert.equal(missing.records, null);
  assert.match(missing.fit.reason, /September/);
  assert.equal(missing.fit.months[0].factor, 1);
  assert.equal(missing.fit.months[1].reason, 'No paired dates');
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
  assert.equal(dryBoth.fit.months[0].status, 'Dry throughout');
  assert.equal(dryBoth.fit.months[0].factor, null);
  assert.deepEqual(dryBoth.records.map(row => row.precipitationMm), [0, 0]);
  const dryGauge = correctDaily(dry, wet);
  assert.equal(dryGauge.fit.months[0].factor, 0);
  assert.equal(dryGauge.records[0].precipitationMm, 0);
  const drySource = correctDaily(wet, dry);
  assert.equal(drySource.records, null);
  assert.equal(drySource.fit.months[0].reason, 'Paired source mean is zero');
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
  assert.deepEqual(fit.months.map(month => month.factor), [2, 0.5]);
  assert.equal(records[23].timestamp, '2022-08-01T00:00');
  assert.equal(records[23].precipitationMm, 2);
  assert.equal(records[24].precipitationMm, 1);
});
