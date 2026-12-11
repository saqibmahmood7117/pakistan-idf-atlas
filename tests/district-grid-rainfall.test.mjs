import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { boundaryFeatureIdentity, findDistrictBoundary } from '../lib/district-boundaries.ts';
import { PAKISTAN_DISTRICT_GROUPS } from '../lib/district-catalogue.ts';
import { DEFAULT_DISTRICT_BOUNDARY } from '../lib/default-boundary.ts';
import { ERA5_DISTRICT_CELL_LIMIT, geometryBounds } from '../lib/online-precipitation.ts';
import { retrieveOpenMeteoSpatial } from '../lib/spatial-precipitation.ts';

const { features } = JSON.parse(readFileSync(new URL(`../public${DEFAULT_DISTRICT_BOUNDARY.url}`, import.meta.url), 'utf8'));

test('every province-wise district choice resolves to its own permanent polygon', () => {
  const districts = Object.values(PAKISTAN_DISTRICT_GROUPS).flat();
  const codes = new Set();
  for (const district of districts) {
    const feature = findDistrictBoundary(features, district);
    assert.ok(feature, district);
    const { code } = boundaryFeatureIdentity(feature.properties);
    assert.ok(code && !codes.has(code), `Unique boundary for ${district}`);
    codes.add(code);
  }
  assert.equal(codes.size, DEFAULT_DISTRICT_BOUNDARY.featureCount);
  assert.equal(findDistrictBoundary(features, 'Unknown location'), null);
});

test('retrieved district series snapshots use the selected polygon and UTC date', async () => {
  const date = '2022-08-26';
  const windows = [];
  for (const name of ['Peshawar', 'Karachi Central', 'Skardu']) {
    const feature = findDistrictBoundary(features, name);
    assert.ok(feature);
    const { south, north, west, east } = geometryBounds(feature.geometry);
    const snapshot = await retrieveOpenMeteoSpatial({
      source: 'era5', resolution: 'daily', geometry: feature.geometry, timestamp: date,
      fetchJson: async request => {
        const url = new URL(request);
        const latitudes = url.searchParams.get('latitude').split(',').map(Number);
        const longitudes = url.searchParams.get('longitude').split(',').map(Number);
        assert.equal(url.searchParams.get('start_date'), date);
        assert.equal(url.searchParams.get('end_date'), date);
        assert.equal(url.searchParams.get('timezone'), 'UTC');
        assert.ok(latitudes.length && latitudes.length <= ERA5_DISTRICT_CELL_LIMIT.daily);
        assert.ok(latitudes.every(latitude => latitude >= south - .25 && latitude <= north + .25), name);
        assert.ok(longitudes.every(longitude => longitude >= west - .25 && longitude <= east + .25), name);
        windows.push(`${latitudes[0]},${longitudes[0]}`);
        return latitudes.map((latitude, index) => ({
          latitude, longitude: longitudes[index], daily_units: { precipitation_sum: 'mm' },
          daily: { time: [date], precipitation_sum: [index === 0 ? 25.4 : null] },
        }));
      },
    });
    assert.equal(snapshot.timestamp, date);
    assert.equal(snapshot.cells[0].precipitationMm, 25.4);
    assert.equal(snapshot.cells[0].latitudeSize, .25);
    assert.match(snapshot.note, /clips .*cell footprints to the district boundary/);
  }
  assert.equal(new Set(windows).size, windows.length);
});
