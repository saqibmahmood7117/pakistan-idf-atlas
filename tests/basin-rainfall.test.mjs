import assert from 'node:assert/strict';
import test from 'node:test';
import { extractBasinPolygon } from '../lib/watershed-geometry.ts';
import { retrieveOpenMeteoSpatial } from '../lib/spatial-precipitation.ts';

const outside = [[71.25, 33.5], [72.5, 33.5], [72.5, 34.75], [71.25, 34.75], [71.25, 33.5]];
const hole = [[71.6, 33.9], [71.65, 33.9], [71.65, 34], [71.6, 34], [71.6, 33.9]];
const polygon = { type: 'Polygon', coordinates: [outside, hole] };
const features = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', geometry: polygon },
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [outside[0], outside[1]] } },
  ],
};

test('basin geometry preserves polygon rings and excludes the flow-path line', () => {
  assert.deepEqual(extractBasinPolygon(features), polygon);
  const second = { type: 'Polygon', coordinates: [[[72.6, 34], [72.7, 34], [72.7, 34.1]]] };
  const joined = extractBasinPolygon([features, { type: 'Feature', geometry: second }]);
  assert.equal(joined.type, 'MultiPolygon');
  assert.deepEqual(joined.coordinates[0], polygon.coordinates);
  assert.deepEqual(joined.coordinates[1][0].at(-1), [72.6, 34]);
  assert.equal(extractBasinPolygon(features.features[1]), null);
  assert.throws(() => extractBasinPolygon({
    type: 'Polygon', coordinates: [[[1022390, 33.5], ...outside.slice(1)]],
  }), /WGS84/);
});

test('basin rainfall requests one UTC interval and retains the actual provider grid and missing depths', async () => {
  const snapshot = await retrieveOpenMeteoSpatial({
    source: 'era5', resolution: 'hourly', geometry: polygon, timestamp: '2020-07-15T13:00', area: 'basin',
    fetchJson: async address => {
      const url = new URL(address);
      assert.equal(url.searchParams.get('start_date'), '2020-07-15');
      assert.equal(url.searchParams.get('end_date'), '2020-07-15');
      assert.equal(url.searchParams.get('timezone'), 'UTC');
      const latitudes = url.searchParams.get('latitude').split(',').map(Number);
      const longitudes = url.searchParams.get('longitude').split(',').map(Number);
      assert.ok(latitudes.length > 4 && latitudes.length <= 16);
      return latitudes.map((latitude, i) => ({
        latitude, longitude: longitudes[i], hourly_units: { precipitation: 'mm' },
        hourly: { time: ['2020-07-15T12:00', '2020-07-15T13:00'], precipitation: [99, i ? 5 + i : null] },
      }));
    },
  });
  assert.equal(snapshot.timestamp, '2020-07-15T13:00');
  assert.equal(snapshot.cells[0].precipitationMm, null);
  assert.equal(snapshot.cells[1].precipitationMm, 6);
  assert.equal(snapshot.cells[1].latitudeSize, 0.25);
  assert.match(snapshot.note, /basin samples/);
});

test('the basin-only API reuses MGHydro without requesting a river network or terrain profile', async () => {
  const { default: worker } = await import('../dist/server/index.js');
  const env = { ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) } };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = body => worker.fetch(new Request('http://localhost/api/watershed-geometry', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), env, ctx);
  await call({ action: 'unsupported' });
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async input => {
    const url = new URL(input);
    requested.push(url);
    return Response.json(features);
  };
  try {
    const response = await call({ action: 'boundary', latitude: 34, longitude: 71.75, precision: 'high' });
    const { result, error } = await response.json();
    assert.equal(response.status, 200, error);
    assert.deepEqual(result.geometry, polygon);
    assert.equal(result.outletLatitude, 34);
    assert.equal(result.outletLongitude, 71.75);
    assert.equal(requested.length, 1);
    assert.equal(requested[0].origin, 'https://mghydro.com');
    assert.equal(requested[0].pathname, '/app/watershed_api');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
