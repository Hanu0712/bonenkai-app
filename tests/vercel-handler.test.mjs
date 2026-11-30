import test from 'node:test';
import assert from 'node:assert/strict';
const expected={ok:true,batch:'musubu-2026-final-reopening-20261130',limit:15,accepted:0,remaining:15,state:'scheduled',opensAt:'2026-11-30T20:00:00+09:00',serverNow:Date.parse('2026-11-30T19:00:00+09:00')};
test('all deployed availability entrypoints ignore the Vercel execution context when selecting their HTTP transport',async()=>{
 const previous=globalThis.fetch;let calls=0;
 globalThis.fetch=async url=>{assert.equal(url,'https://yoshiko2026.vercel.app/api/availability');calls++;return Response.json(expected)};
 try{
  for(const suffix of ['', '-general','-vip','-specialvip','-premiumvip']){
   const {default:handler}=await import(`../musubu-redcarpet-2026${suffix}/api/availability.js`);
   const response=await handler.fetch(new Request('https://test.example/api/availability'),{waitUntil(){},runtime:'vercel'});
   assert.equal(response.status,200);assert.deepEqual(await response.json(),expected);
  }
  assert.equal(calls,5);
 }finally{globalThis.fetch=previous}
});
