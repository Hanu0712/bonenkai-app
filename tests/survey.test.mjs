import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {handleSurvey} from '../musubu-redcarpet-2026/api/survey.js';
const endpoint='https://script.google.com/macros/s/test/exec';
const req=body=>new Request('https://example.test/api/survey',{method:'POST',body:JSON.stringify(body)});
test('unconfigured storage rejects without contacting any service',async()=>{
 let calls=0;const response=await handleSurvey(req({}),()=>{calls++;},'');assert.equal(response.status,503);assert.equal(calls,0);
});
test('health requires the exact backend release',async()=>{
 const response=await handleSurvey(new Request('https://example.test/api/survey'),async()=>Response.json({ok:true,release:'wrong-version'}),endpoint);assert.equal(response.status,503);
});
test('save confirmation and idempotent receipt pass through the proxy',async()=>{
 const response=await handleSurvey(req({responseId:'test-response-00001'}),async(url,options)=>{assert.equal(url,endpoint);assert.equal(JSON.parse(options.body).responseId,'test-response-00001');return Response.json({ok:true,responseId:'test-response-00001',receivedAt:'2026/12/01 12:00:01',duplicate:true});},endpoint);
 assert.deepEqual(await response.json(),{ok:true,responseId:'test-response-00001',receivedAt:'2026/12/01 12:00:01',duplicate:true});
});
test('an uncertain save never becomes success',async()=>{
 const response=await handleSurvey(req({}),async()=>{throw new Error('timeout');},endpoint);assert.equal(response.status,503);assert.equal((await response.json()).ok,false);
});
const gs=vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})}});vm.runInContext(readFileSync(new URL('../apps-script/redcarpet-survey.gs',import.meta.url),'utf8'),gs);
test('audience discards all hidden walking and photo values',()=>{
 const p=gs.normalizeSurvey_({responseId:'test-response-00001',fullName:'確認用',furigana:'かくにんよう',participation:'audience',photo:'ok',attire:'ドレス'});
 assert.equal(p.attire,undefined);const row=gs.surveyRow_(p,'2026/12/01 12:00:01');assert.equal(row.length,22);assert.equal(row[18],'未確認（オーディエンス）');assert.ok(row.slice(6,18).every(v=>v===''));
});
test('walking selection and limits are checked at storage boundary',()=>{
 const input={responseId:'test-response-00001',fullName:'確認用',furigana:'かくにんよう',participation:'walk',photo:'other',photoOther:'本人確認が必要',walkMode:'solo',readingGiven:'かくにん',attire:'お着物',outfitColor:'その他',colorOther:'クリーム',concerns:'足元のサポート'};
 const row=gs.surveyRow_(gs.normalizeSurvey_(input),'2026/12/01 12:00:01');assert.equal(row[14],'お着物');assert.equal(row[16],'クリーム');assert.equal(row[18],'その他：本人確認が必要');
 assert.throws(()=>gs.normalizeSurvey_({...input,colorOther:'あ'.repeat(31)}));assert.throws(()=>gs.normalizeSurvey_({...input,photoOther:'あ'.repeat(51)}));assert.throws(()=>gs.normalizeSurvey_({...input,attire:'未定'}));assert.equal(gs.safeSurveyCell_('=1+1'),"'=1+1");assert.equal(gs.safeSurveyCell_('2026年'),'2026年');
});
