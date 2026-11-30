import test from 'node:test';
import assert from 'node:assert/strict';
import {createCapacityGate, CAPACITY_PREFIX} from '../lib/reopening-capacity.mjs';
import {AtomicStore} from './support/atomic-store.mjs';
test('organizer closure preserves fourteen accepted guests and rejects every new course without writes', async()=>{
 const store=new AtomicStore();
 for(let n=0;n<14;n++) store.values.set(`${CAPACITY_PREFIX}accepted/${n.toString(16).padStart(64,'0')}.json`,{value:{},etag:String(n)});
 const gate=createCapacityGate(store,'local-test-token-never-a-real-credential',Date.now,true);
 const state=await gate.status();
 assert.equal(state.accepted,14); assert.equal(state.remaining,0); assert.equal(state.state,'closed'); assert.equal(state.closedByOrganizer,true);
 for(const tier of ['GENERAL','VIP','SPECIAL VIP','PREMIUM VIP']) await assert.rejects(gate.reserve({name:'Closure test',email:'closure@example.test',tier}),e=>e.code==='CAPACITY_FULL');
 assert.equal(store.values.size,14);
});
