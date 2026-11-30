import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs/promises';
import { AtomicStore } from './support/atomic-store.mjs';
import { createCapacityGate, REOPENING_OPENS_AT, REOPENING_OPENS_MS } from '../lib/reopening-capacity.mjs';
import { createSignupHandler } from '../api/signup.js';
import { COURSES } from '../lib/registration-service.mjs';

const secret='schedule-tests-only-not-a-production-token';
const courses=Object.keys(COURSES);
const record=n=>({name:`境界確認 ${n}`,kana:'てすと',email:`boundary-${n}@example.test`,tel:'090-0000-0000',insta:'',redCarpet:'悩み中',tier:courses[n%4],...(n%4===1?{lunchLocation:'東京開催'}:{})});
const invoke=async(handler,n)=>{let result;const res={setHeader(){},status(status){this.statusCode=status;return this},json(body){result={status:this.statusCode,body};return this}};await handler({method:'POST',body:record(n)},res);return result};

test('Japan opening time is exactly 2026-11-30 11:00 UTC',()=>{
 assert.equal(REOPENING_OPENS_AT,'2026-11-30T20:00:00+09:00');
 assert.equal(REOPENING_OPENS_MS,Date.parse('2026-11-30T11:00:00Z'));
});

test('shared HTTP receiver blocks all four courses 1ms before opening, opens exactly at 20:00, admits only fifteen',async()=>{
 let clock=REOPENING_OPENS_MS-1;const store=new AtomicStore();let saved=0,forwarded=0;
 // Existing manual/historical registration, including the separately added guest, cannot consume the new batch.
 store.values.set('signups/manual-addition.json',{value:record(999),etag:'existing'});
 const handler=createSignupHandler({getGate:()=>createCapacityGate(store,secret,()=>clock),persist:async()=>saved++,forward:async()=>{forwarded++;return true}});
 const before=await Promise.all(Array.from({length:100},(_,n)=>invoke(handler,n)));
 assert(before.every(r=>r.status===409&&r.body.code==='CAPACITY_NOT_OPEN'));
 assert.equal(saved,0);assert.equal(forwarded,0);assert.equal(store.values.size,1);
 assert.equal((await createCapacityGate(store,secret,()=>clock).status()).state,'scheduled');
 clock=REOPENING_OPENS_MS;
 const after=await Promise.all(Array.from({length:100},(_,n)=>invoke(handler,n)));
 assert.equal(after.filter(r=>r.body.ok).length,15);assert.equal(saved,15);assert.equal(forwarded,15);
 assert.equal((await invoke(handler,101)).body.code,'CAPACITY_FULL');
 clock+=3600000;
 const redeployed=createCapacityGate(store,secret,()=>clock);
 assert.equal((await redeployed.status()).state,'closed');assert.equal((await redeployed.status()).accepted,15);
});

for(const suffix of ['', '-general','-vip','-specialvip','-premiumvip']){
 test(`scheduled status and early POST errors propagate through ${suffix||'main'} LP`,async()=>{
  const {availability}=await import(`../musubu-redcarpet-2026${suffix}/lib/availability.mjs`);
  const {register}=await import(`../musubu-redcarpet-2026${suffix}/lib/signup.mjs`);
  const status=await createCapacityGate(new AtomicStore(),secret,()=>REOPENING_OPENS_MS-1).status();
  const req=new Request('https://review.example/api/availability');
  assert.equal((await (await availability(req,async()=>Response.json(status))).json()).state,'scheduled');
  const invalid=await availability(req,async()=>Response.json({...status,serverNow:REOPENING_OPENS_MS}));
  assert.equal(invalid.status,503);
  for(const bad of [{...status,state:'open'}, {...status,opensAt:undefined,state:'open'}, {...status,state:'busy',serverNow:REOPENING_OPENS_MS}, {...status,accepted:14,remaining:15}]) {
   assert.equal((await availability(req,async()=>Response.json(bad))).status,503);
  }
  const response=await register(new Request('https://review.example/api/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(record(0))}),async()=>Response.json({ok:false,code:'CAPACITY_NOT_OPEN',error:'20:00受付開始'},{status:409}));
  assert.equal(response.status,409);assert.equal((await response.json()).code,'CAPACITY_NOT_OPEN');
 });
}

test('the real browser controller uses server time and opens automatically without a reload even with an incorrect device clock',async()=>{
 const source=await fs.readFile(new URL('../musubu-redcarpet-2026/public/reopening-capacity.js',import.meta.url),'utf8');
 for(const deviceNow of [0,Date.parse('2099-01-01')]){
  let serverNow=REOPENING_OPENS_MS-1000;const timers=[],events={};let fail=false;
  class WrongDeviceDate extends Date {static now(){return deviceNow}}
  const body={dataset:{}};
  const doc={body,hidden:false,getElementById(){return null},querySelector(){return null},querySelectorAll(){return []},addEventListener(name,fn){events[name]=fn}};
  const context=vm.createContext({document:doc,window:{addEventListener(name,fn){events[name]=fn}},Date:WrongDeviceDate,AbortSignal,Number,Object,WeakMap,Promise,Error,queueMicrotask,
   setInterval(){return 1},clearInterval(){},setTimeout(fn,ms){timers.push({fn,ms});return timers.length},clearTimeout(){},
   fetch:async()=>{if(fail)throw Error('offline');return Response.json({ok:true,batch:'musubu-2026-final-reopening-20261130',limit:15,accepted:0,remaining:15,opensAt:REOPENING_OPENS_AT,serverNow,state:serverNow<REOPENING_OPENS_MS?'scheduled':'open'})}});
  vm.runInContext(source,context);
  await context.window.MUSUBU_CAPACITY.refresh();
  assert.equal(body.dataset.capacityState,'scheduled');assert.equal(context.window.MUSUBU_CAPACITY.canSubmit,false);
  assert.equal(timers[0].ms,1100);
  serverNow=REOPENING_OPENS_MS;timers[0].fn();await context.window.MUSUBU_CAPACITY.refresh();
  assert.equal(body.dataset.capacityState,'open');assert.equal(context.window.MUSUBU_CAPACITY.canSubmit,true);
  fail=true;await context.window.MUSUBU_CAPACITY.checkBeforeSubmit();
  assert.equal(context.window.MUSUBU_CAPACITY.canSubmit,false,'network failures must not enable an unchecked submission');
 }
});
