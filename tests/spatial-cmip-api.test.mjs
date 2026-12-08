import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {CMIP6_MODELS} from '../lib/idf-data.ts';
import {findCmip6ArchiveCatalogue} from '../lib/cmip6-archive-catalogue.ts';
import {summarizeCmip6Grid} from '../lib/cmip6-netcdf.ts';
const {default:worker}=await import('../dist/server/index.js');
const env={ASSETS:{fetch:async()=>new Response('not found',{status:404})}},ctx={waitUntil(){},passThroughOnException(){}};
const call=body=>worker.fetch(new Request('http://localhost/api/cmip6-precipitation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env,ctx);
await call({action:'unsupported'});
const body={action:'year',model:'ACCESS-CM2',scenario:'ssp245',member:'r1i1p1f1',year:2041,fileName:'pr_day_ACCESS-CM2_ssp245_r1i1p1f1_gn_2041.nc',mode:'district',geometry:{type:'Polygon',coordinates:[[[71.7,34.2],[71.8,34.2],[71.8,34.3],[71.7,34.3],[71.7,34.2]]]},spatialDate:'2041-01-02'};
test('NASA spatial API requests one real date, returns native cells, and excludes other timestamps',async()=>{
 const original=globalThis.fetch;try{globalThis.fetch=async input=>{const url=new URL(String(input));assert.equal(url.hostname,'ds.nccs.nasa.gov');assert.equal(url.searchParams.get('time_start'),'2041-01-02T00:00:00Z');assert.equal(url.searchParams.get('time_end'),'2041-01-02T23:59:59Z');assert.equal(url.searchParams.get('time'),null);assert.equal(url.searchParams.get('accept'),'netCDF');return new Response(readFileSync(new URL('./fixtures/nex-daily-spatial.nc',import.meta.url)));};
 const response=await call(body),result=await response.json();assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.spatialCells.length,1);assert.ok(Math.abs(result.spatialCells[0].precipitationMm-69.12)<.0001);assert.deepEqual(result.records.map(r=>r.date),['2041-01-02']);assert.match(result.providerSubsetUrl,/time_start/);
 }finally{globalThis.fetch=original;}
});
test('NASA spatial API rejects invalid or mismatched dates before upstream retrieval',async()=>{
 for(const spatialDate of ['2041-02-30','2042-01-01',5]){const response=await call({...body,spatialDate});assert.equal(response.status,400);}
});

test('the Peshawar recovery cache supplies the matching historical and future annual files during a NASA outage', async () => {
 const boundaries = JSON.parse(readFileSync(new URL('../public/data/uploaded-districts.geojson', import.meta.url)));
 const geometry = boundaries.features.find(feature => feature.properties.adm2_name === 'Peshawar').geometry;
 const selection = {model:'ACCESS-CM2',member:'r1i1p1f1',mode:'district',geometry};
 const original = globalThis.fetch;
 let upstreamRequests = 0;
 try {
  globalThis.fetch = async () => { upstreamRequests++; return new Response('unavailable', {status:500}); };
  for (const [scenario, startYear, endYear] of [['historical',1985,2014],['ssp245',2041,2070]]) {
   const catalogue = await call({action:'catalogue',...selection,scenario,startYear,endYear});
   assert.equal(catalogue.status, 200);
   const {files, retrievalService} = await catalogue.json();
   assert.equal(files.length, 30);
   assert.match(retrievalService, /verified v2\.0 regional subset/);
   for (const file of [files[0],files.at(-1)]) {
    const response = await call({action:'year',...selection,scenario,...file});
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.extractedGridCells, 2);
    assert.equal(result.nearestCellFallback, false);
    assert.ok(result.records.length >= 365 && result.records.length <= 366);
    assert.equal(result.records[0].date, `${file.year}-01-01`);
    assert.equal(result.records.at(-1).date, `${file.year}-12-31`);
   }
   const response = await call({
    action:'year',...selection,scenario,...files[0],spatialDate:`${startYear}-01-15`,
   });
   const result = await response.json();
   assert.equal(response.status, 200, JSON.stringify(result));
   assert.equal(result.records.length, 1);
   assert.equal(result.spatialCells.length, 2);
   assert.match(result.providerSubsetUrl, /nex-gddp-cmip6\.s3\.us-west-2\.amazonaws\.com/);
  }
  assert.equal(upstreamRequests, 0);
 } finally { globalThis.fetch = original; }
});

test('the archive respects district geometry during an upstream failure', async () => {
 const original = globalThis.fetch;
 let upstreamRequests = 0;
 try {
  globalThis.fetch = async () => { upstreamRequests++; return new Response('file unavailable', {status:404}); };
  const response = await call({
   ...body, fileName:'pr_day_ACCESS-CM2_ssp245_r1i1p1f1_gn_2041_v2.0.nc',
  });
  const result = await response.json();
  assert.equal(upstreamRequests, 1);
  assert.equal(response.status, 502);
  assert.match(result.error, /HTTP 404 for ACCESS-CM2 ssp245 r1i1p1f1, 2041/);
 } finally { globalThis.fetch = original; }
});

test('only an explicit full-file fallback can return a global archive URL', async () => {
 const original = globalThis.fetch;
 try {
  const hosts = [];
  globalThis.fetch = async input => {
   hosts.push(new URL(input).hostname);
   assert.match(String(input), /GFDL-CM4_gr2\/ssp585\/r1i1p1f1\/pr/);
   return new Response('file unavailable', {status:404});
  };
  const fileName = 'pr_day_GFDL-CM4_ssp585_r1i1p1f1_gr2_2041_v2.0.nc';
  const selection = {...body, model:'GFDL-CM4 (gr2)', scenario:'ssp585', fileName};
  for (const flags of [{allowArchive:true}, {allowArchive:true,preferArchive:true}, {subsetArchive:true,allowArchive:false}]) {
   hosts.length = 0;
   const response = await call({...selection, ...flags});
   const result = await response.json();
   assert.equal(response.status, 502, JSON.stringify(result));
   assert.match(result.error, /compact subset/);
   assert.equal(result.sourceFileUrl, undefined);
   assert.equal(new Set(hosts).size, 2);
  }
  hosts.length = 0;
  const response = await call({...selection, subsetArchive:true, allowArchive:true});
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(new Set(hosts).size, 2);
  assert.equal(result.status, 'archive');
  assert.equal(result.year, 2041);
  assert.equal(result.sourceFileUrl, `https://nex-gddp-cmip6.s3.us-west-2.amazonaws.com/NEX-GDDP-CMIP6/GFDL-CM4_gr2/ssp585/r1i1p1f1/pr/${fileName}`);
 } finally { globalThis.fetch = original; }
});

test('the route streams an original archive into compact annual and selected-date results', async () => {
 const data = gunzipSync(readFileSync(new URL('./fixtures/nex-archive-stream.nc.gz', import.meta.url)));
 const original = globalThis.fetch;
 const year = 2044, model = 'UKESM1-0-LL', member = 'r1i1p1f2';
 const fileName = `pr_day_${model}_ssp245_${member}_gn_${year}_v2.0.nc`;
 const geometry = {type:'Polygon',coordinates:[[[71.55,34.05],[71.7,34.05],[71.7,34.20],[71.55,34.20],[71.55,34.05]]]};
 const request = {action:'year',model,scenario:'ssp245',member,year,fileName,mode:'district',geometry,subsetArchive:true};
 let upstreamBytes = 0, subsetCalls = 0;
 try {
  globalThis.fetch = async (input, init) => {
   const url = new URL(String(input));
   if (url.hostname === 'ds.nccs.nasa.gov') {
    subsetCalls++;
    return new Response('Subset service unavailable', {status:503});
   }
   assert.equal(url.hostname, 'nex-gddp-cmip6.s3.us-west-2.amazonaws.com');
   assert.ok(url.pathname.endsWith(`/${model}/ssp245/${member}/pr/${fileName}`));
   const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.range).map(Number);
   const last = Math.min(end, data.length - 1);
   const bytes = data.subarray(start, last + 1);
   upstreamBytes += bytes.length;
   return new Response(bytes, {status:206,headers:{'content-range':`bytes ${start}-${last}/${data.length}`}});
  };
  const response = await call(request);
  const json = await response.text();
  const result = JSON.parse(json);
  assert.equal(response.status, 200, json.slice(0, 350));
  assert.equal(result.status, 'complete');
  assert.equal(result.ncssUnavailable, true);
  assert.match(result.retrievalService, /server-side native subset/);
  assert.equal(result.sourceCalendar, '360_day');
  assert.equal(result.records.length, 360);
  assert.equal(result.records[0].date, '2044-01-01');
  assert.equal(result.records.at(-1).date, '2044-12-31');
  assert.equal(Math.max(...result.records.map(row => row.precipitationMm)), 17.28);
  assert.ok(json.length < 30_000);

  upstreamBytes = 0;
  const previousSubsetCalls = subsetCalls;
  // The older client sent only these two archive flags. It must receive actual cell values.
  const snapshot = await call({...request, subsetArchive:undefined, allowArchive:true, preferArchive:true, spatialDate:'2044-01-02'});
  const snapshotData = await snapshot.json();
  assert.equal(snapshot.status, 200, JSON.stringify(snapshotData).slice(0, 350));
  assert.equal(snapshotData.records.length, 1);
  assert.equal(snapshotData.spatialCells[0].precipitationMm.toFixed(2), '8.64');
  assert.equal(subsetCalls, previousSubsetCalls);
  assert.ok(upstreamBytes < data.length / 2);
 } finally {
  globalThis.fetch = original;
 }
});

test('the published v2.0 index covers the baseline for every Atlas model and grid', () => {
 for (const model of CMIP6_MODELS) {
  const baseline = findCmip6ArchiveCatalogue({model, scenario:'historical', startYear:1985, endYear:2014});
  assert.ok(baseline, model);
  assert.equal(baseline.files.length, 30, model);
  for (const [offset, file] of baseline.files.entries()) {
   assert.equal(file.year, 1985 + offset);
   assert.ok(file.fileName.includes(`_historical_${baseline.selectedMember}_`));
   assert.ok(file.fileName.endsWith(`_${file.year}_v2.0.nc`));
  }
 }
});

test('catalogue route resolves the exact historical grid without upstream catalogue requests', async () => {
 const original = globalThis.fetch;
 let calls = 0;
 try {
  globalThis.fetch = async () => { calls += 1; throw new Error('NASA catalogue unavailable'); };
  const response = await call({
   action:'catalogue', model:'GFDL-CM4 (gr2)', scenario:'historical', member:'r1i1p1f1',
   startYear:1985, endYear:2014, allowArchive:true,
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(calls, 0);
  assert.equal(result.modelFolder, 'GFDL-CM4_gr2');
  assert.equal(result.files.length, 30);
  assert.deepEqual(result.files[0], {year:1985, fileName:'pr_day_GFDL-CM4_historical_r1i1p1f1_gr2_1985_v2.0.nc'});
 } finally { globalThis.fetch = original; }
});

test('an unindexed member uses live archive discovery and retains its exact v2 file', async () => {
 const original = globalThis.fetch;
 const prefix = 'NEX-GDDP-CMIP6/NorESM2-MM/ssp245/';
 const fileName = 'pr_day_NorESM2-MM_ssp245_r2i1p1f1_gn_2041';
 try {
  globalThis.fetch = async input => {
   const url = new URL(String(input));
   if (url.hostname === 'ds.nccs.nasa.gov') return new Response('unavailable', {status:404});
   assert.equal(url.hostname, 'nex-gddp-cmip6.s3.us-west-2.amazonaws.com');
   if (url.searchParams.get('delimiter') === '/') {
    assert.equal(url.searchParams.get('prefix'), prefix);
    return new Response(`<CommonPrefixes><Prefix>${encodeURIComponent(prefix+'r2i1p1f1/')}</Prefix></CommonPrefixes>`);
   }
   assert.equal(url.searchParams.get('prefix'), prefix+'r2i1p1f1/pr/');
   const key = prefix+'r2i1p1f1/pr/'+fileName;
   return new Response(`<Key>${encodeURIComponent(key+'.nc')}</Key><Key>${encodeURIComponent(key+'_v2.1.nc')}</Key>`);
  };
  const response = await call({
   action:'catalogue', model:'NorESM2-MM', scenario:'ssp245', member:'r2i1p1f1',
   startYear:2041, endYear:2041, allowArchive:true,
  });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.selectedMember, 'r2i1p1f1');
  assert.deepEqual(result.files, [{year:2041, fileName:fileName+'_v2.1.nc'}]);
 } finally { globalThis.fetch = original; }
});

test('a district smaller than the cell spacing uses the area of its native-cell intersections', () => {
 const geometry = {type:'Polygon', coordinates:[[[71.20, 34.09],[71.30, 34.09],[71.30, 34.16],[71.20, 34.16],[71.20, 34.09]]]};
 const result = summarizeCmip6Grid({
  timeValues:[0], timeUnits:'days since 2041-01-01', calendar:'proleptic_gregorian',
  latitudes:[34.125], longitudes:[71.125,71.375], sourceUnits:'mm/day', scaleFactor:1,
  addOffset:0, missingValues:[], readRate:(_time,_lat,lon) => lon === 0 ? 2 : 6,
 }, {mode:'district', geometry}, '2041-01-01');
 assert.equal(result.gridSelection, 'overlap');
 assert.equal(result.extractedGridCells, 2);
 assert.equal(result.nearestCellFallback, false);
 assert.equal(result.records[0].precipitationMm, 4);
 assert.equal(result.spatialCells.length, 2);
});
