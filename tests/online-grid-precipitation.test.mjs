import test from "node:test";
import assert from "node:assert/strict";
import { parseDailyGridCsv, retrieveDailyGridPrecipitation } from "../lib/online-grid-precipitation.ts";

const station = { latitude: 34, longitude: 71.5 };
const point = { ...station, start: "2010-07-01", end: "2010-07-03" };

test("MERRA-2 requests a native grid centre and converts daily mean flux without changing the source date", async () => {
  const request = { ...point, source: "merra2" };
  const csv = 'time,station,latitude[unit="degrees_north"],longitude[unit="degrees_east"],pr[unit="kg m-2 s-1"]\n' +
    '2010-07-01T12:00:00Z,GridPointAt[34.000N_71.250E],34.000,71.250,1.3390672E-7\n' +
    '2010-07-02T12:00:00Z,GridPointAt[34.000N_71.250E],34.000,71.250,\n' +
    '2010-07-03T12:00:00Z,GridPointAt[34.000N_71.250E],34.000,71.250,1E20\n';
  const { records, cell } = await retrieveDailyGridPrecipitation(request, async input => {
    const url = new URL(input);
    assert.equal(url.searchParams.get("latitude"), "34");
    assert.equal(url.searchParams.get("longitude"), "71.25");
    return new Response(csv);
  });
  assert.deepEqual(cell, { latitude: 34, longitude: 71.25 });
  assert.equal(records.length, 1);
  assert.equal(records[0].date, "2010-07-01");
  assert.ok(Math.abs(records[0].precipitationMm - 0.011569540608) < 1e-12);
  assert.throws(() => parseDailyGridCsv(csv.replace("kg m-2 s-1", "mm"), request), /unsupported units/);
});

test("CPC retrieves annual point subsets and retains millimetres, zero, and date bounds", async () => {
  const request = { ...station, source: "cpcUnified", start: "2020-12-31", end: "2021-01-02" };
  const calls = [];
  const result = await retrieveDailyGridPrecipitation(request, async input => {
    const url = new URL(input);
    calls.push(url);
    const date = url.searchParams.get("time_start");
    const precipitation = url.pathname.includes("2020") ? "0" : "3.5";
    return new Response(`time,latitude[unit="degrees_north"],longitude[unit="degrees_east"],precip[unit="mm"]\n${date},33.750,71.750,${precipitation}\n`);
  });
  assert.deepEqual(calls.map(url => url.pathname.split("/").at(-1)), ["precip.2020.nc", "precip.2021.nc"]);
  assert.deepEqual(calls.map(url => url.searchParams.get("time_end")), ["2020-12-31T23:59:59Z", "2021-01-02T23:59:59Z"]);
  assert.deepEqual(result.records.map(row => [row.date, row.precipitationMm]), [["2020-12-31", 0], ["2021-01-01", 3.5]]);
  assert.deepEqual(result.cell, { latitude: 33.75, longitude: 71.75 });
});

test("PERSIANN-CDR uses the NOAA ERDDAP time-longitude-latitude projection", async () => {
  const result = await retrieveDailyGridPrecipitation({ ...point, source: "persiannCdr" }, async input => {
    const url = new URL(input);
    assert.equal(url.hostname, "www.ncei.noaa.gov");
    assert.match(url.pathname, /cdr_persiann_by_time_lon_lat\.csv$/);
    assert.equal(decodeURIComponent(url.search.slice(1)), "precipitation[(2010-07-01T00:00:00Z):1:(2010-07-03T00:00:00Z)][(71.5)][(34)]");
    return new Response("time,longitude,latitude,precipitation\nUTC,degrees_east,degrees_north,mm/day\n2010-07-01T00:00:00Z,71.625,34.125,2.45\n2010-07-02T00:00:00Z,71.625,34.125,NaN\n");
  });
  assert.deepEqual(result.cell, { latitude: 34.125, longitude: 71.625 });
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].precipitationMm, 2.45);
});
