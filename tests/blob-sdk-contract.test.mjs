import test from 'node:test';
import assert from 'node:assert/strict';
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { BlobPreconditionFailedError } from '@vercel/blob';
import { createBlobCapacityStore } from '../lib/blob-capacity-store.mjs';

test('installed Blob SDK sends overwrite protection and ETag conditions; adapter handles real SDK conflict errors',async()=>{
 const previousDispatcher=getGlobalDispatcher(); const previousToken=process.env.BLOB_READ_WRITE_TOKEN;
 const mock=new MockAgent();mock.disableNetConnect();setGlobalDispatcher(mock);
 process.env.BLOB_READ_WRITE_TOKEN='vercel_blob_rw_sdkcontract_not-a-real-credential';
 try {
  const pool=mock.get(/.*/);const store=createBlobCapacityStore();
  pool.intercept({path:/.*/,method:'PUT'}).reply(options=>{
   const headers=new Headers(options.headers);
   assert.equal(headers.get('x-allow-overwrite'),'0');
   assert.equal(headers.get('x-add-random-suffix'),'0');
   return {statusCode:200,data:JSON.stringify({pathname:'slots/01.json',url:'https://sdkcontract.public.blob.vercel-storage.com/slots/01.json',downloadUrl:'https://sdkcontract.public.blob.vercel-storage.com/slots/01.json',contentType:'application/json',contentDisposition:'inline',etag:'"v1"'})};
  });
  assert.equal((await store.create('slots/01.json',{key:'test'})).etag,'"v1"');
  pool.intercept({path:/.*/,method:'PUT'}).reply(400,{error:{code:'bad_request',message:'This blob already exists. Use allowOverwrite to overwrite it.'}});
  assert.equal(await store.create('slots/01.json',{key:'other'}),null);
  pool.intercept({path:/.*/,method:'POST'}).reply(options=>{
   assert.equal(new Headers(options.headers).get('x-if-match'),'"v1"');
   return {statusCode:200,data:'{}'};
  });
  await store.delete('slots/01.json','"v1"');
  pool.intercept({path:/.*/,method:'POST'}).reply(412,{error:{code:'precondition_failed'}});
  await assert.rejects(store.delete('slots/01.json','"stale"'),BlobPreconditionFailedError);
  pool.intercept({path:/.*/,method:'GET'}).reply(404,{error:{code:'not_found'}});
  assert.equal(await store.read('missing.json'),null);
  mock.assertNoPendingInterceptors();
 } finally {
  setGlobalDispatcher(previousDispatcher);await mock.close();
  if(previousToken===undefined)delete process.env.BLOB_READ_WRITE_TOKEN;else process.env.BLOB_READ_WRITE_TOKEN=previousToken;
 }
});
