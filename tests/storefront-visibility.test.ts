import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as catalogue from '../src/lib/catalog';
import * as packWeight from '../src/lib/pack-weight';

function fixture(rows:Record<string,unknown>[],cleanupError=false) {
  const calls={cleanup:0,queries:0};
  const chain={
    select:()=>chain,
    order:async()=>({data:rows,error:null}),
    eq:(_column:string,value:string)=>({maybeSingle:async()=>({data:rows.find(row=>row.handle===value)??null,error:null})}),
  };
  const dependencies:Record<string,unknown>={
    'server-only':{},react:{cache:(fn:unknown)=>fn},'./catalog':catalogue,'./pack-weight':packWeight,
    './config':{supabaseConfig:()=>({url:'fixture',key:'fixture'})},
    './supabase':{eventDb:()=>({from:()=>{calls.queries++;return chain;}})},
    './reservations':{releaseExpiredReservations:async()=>{calls.cleanup++;if(cleanupError)throw new Error('Cleanup unavailable');return 0;}},
  };
  const compiled=ts.transpileModule(readFileSync(new URL('../src/lib/storefront.ts',import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
  }).outputText;
  const module={exports:{}};
  new Function('require','module','exports',compiled)((name:string)=>{
    assert.ok(Object.hasOwn(dependencies,name),'Unexpected dependency '+name);return dependencies[name];
  },module,module.exports);
  return {...module.exports as typeof import('../src/lib/storefront'),calls};
}

test('paused and deleted managed varieties do not reappear through preview fallback; unconfigured varieties still can',async()=>{
  const old=process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY='isolated-fixture';
  try {
    const paused=catalogue.familyRange[0];
    const deleted=catalogue.familyRange[1];
    const untouched=catalogue.familyRange[2];
    const app=fixture([
      {id:paused.id,handle:paused.handle,published:false,deleted_at:null},
      {id:deleted.id,handle:deleted.handle,published:false,deleted_at:'2026-01-01'},
    ]);
    const products=await app.listProducts();
    assert.ok(!products.some(p=>p.handle===paused.handle));
    assert.ok(!products.some(p=>p.handle===deleted.handle));
    assert.ok(products.some(p=>p.handle===untouched.handle&&p.community));
    assert.equal(await app.getProduct(paused.handle),null);
    assert.equal(await app.getProduct(deleted.handle),null);
    assert.equal((await app.getProduct(untouched.handle))?.community,true);
    assert.equal(app.calls.cleanup,4);
    const unavailable=fixture([],true);
    await assert.rejects(()=>unavailable.listProducts(),/Cleanup unavailable/);
    assert.equal(unavailable.calls.queries,0,'do not display stale stock after cleanup fails');
  } finally {
    if(old===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=old;
  }
});
