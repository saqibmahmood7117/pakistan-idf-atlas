import assert from 'node:assert/strict';
import test from 'node:test';
import { fitStationBiasCorrection, scaleStationRainfall } from '../lib/online-gauge-correction.ts';
import { hourlyToDailyTotals } from '../lib/observed-idf.ts';

const day = (date, precipitationMm) => ({ date, precipitationMm, qc: 'test' });

test('station calibration divides the totals of paired dates and scales the entire online series', () => {
  const gauge = [day('2022-08-26', 18), day('2022-08-27', 0), day('2022-08-28', 12), day('2022-08-30', 500)];
  const source = [day('2022-08-25', 20), day('2022-08-26', 8), day('2022-08-27', 2), day('2022-08-28', 5)];
  const result = fitStationBiasCorrection(gauge, source);
  assert.deepEqual(result, {
    status: 'ready', matchedDays: 3, firstDate: '2022-08-26', lastDate: '2022-08-28',
    gaugeTotalMm: 30, sourceTotalMm: 15, factor: 2,
  });
  assert.deepEqual(scaleStationRainfall(source, result.factor).map(row => row.precipitationMm), [40, 16, 4, 10]);
  assert.deepEqual(source.map(row => row.precipitationMm), [20, 8, 2, 5]);
});

test('station calibration surfaces empty overlap, zero totals and numeric overflow', () => {
  const wet = [day('2022-08-26', 18)];
  const dry = [day('2022-08-26', 0)];
  assert.match(fitStationBiasCorrection(wet, [day('2022-08-25', 3)]).reason, /shared/);
  assert.match(fitStationBiasCorrection(wet, dry).reason, /Online rainfall totals 0/);
  assert.match(fitStationBiasCorrection(dry, wet).reason, /Gauge rainfall totals 0/);
  assert.equal(fitStationBiasCorrection([day('2022-02-30', 1)], [day('2022-02-30', 2)]).matchedDays, 0);
  assert.equal(scaleStationRainfall([day('2022-08-26', 1e308)], 2), null);
});

test('hourly calibration uses complete days of interval-ending rainfall', () => {
  const midnight = Date.UTC(2022, 7, 26);
  const hours = Array.from({ length: 25 }, (_, index) => ({
    timestamp: new Date(midnight + index * 3_600_000).toISOString().slice(0, 16),
    precipitationMm: index === 0 ? 100 : 1,
    qc: 'provider',
  }));
  const daily = hourlyToDailyTotals(hours, true);
  assert.deepEqual(daily.map(row => [row.date, row.precipitationMm]), [['2022-08-26', 24]]);
  assert.deepEqual(hourlyToDailyTotals(hours.slice(0, -1), true), []);
  const fit = fitStationBiasCorrection([day('2022-08-26', 36)], daily);
  assert.equal(fit.factor, 1.5);
  assert.equal(scaleStationRainfall(hours, fit.factor)[24].precipitationMm, 1.5);
});
