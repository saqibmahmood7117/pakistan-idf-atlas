import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonalEnso, parseCpcNino34Annual, parseNoaaNino34Annual } from '../lib/online-covariates.ts';
import { compareCovariateModels } from '../lib/observed-idf.ts';

test('both NOAA formats preserve previous-year months and reject incomplete windows', () => {
  const months = Array.from({length:24}, (_,i)=>i+1);
  const cpc = months.map((v,i)=>[2000+Math.floor(i/12),1+i%12,0,0,0,0,0,0,0,v].join(' ')).join('\n');
  const psl = '2000 2001 2000 '+months.slice(0,12).join(' ')+' 2001 '+months.slice(12).join(' ');
  for (const [parse,input] of [[parseCpcNino34Annual,cpc],[parseNoaaNino34Annual,psl]]) {
    const map = new Map();
    assert.deepEqual(parse(input,2001,2001,map),[{year:2001,value:18.5}]);
    const windows = ()=>seasonalEnso(map,{id:'enso'},2001,2001);
    assert.deepEqual(windows().map(w=>w.values[0].value),[10,13,19.5]);
    map.delete(2000*12+11);
    assert.deepEqual(windows()[1].values,[]);
  }
});

test('correlation follows local maxima on common years, short samples do not select ENSO',()=>{
  const values = Array.from({length:30},(_,i)=>({year:1990+i,value:Math.sin(i)}));
  const candidate = {id:'enso',label:'ENSO',kind:'enso',physicallyPlausible:true,values:values.slice(1)};
  const maxima = values.map(({year,value},i)=>({year,depthMm:80+20*value+i%5}));
  const result = compareCovariateModels(maxima,[candidate]);
  assert.equal(result.commonYears.length,29);
  assert.ok(result.rows.find(r=>r.modelId==='enso').pearsonR>.98);
  assert.equal(compareCovariateModels(maxima.slice(0,18),[candidate]).selectedModelId,null);
});
