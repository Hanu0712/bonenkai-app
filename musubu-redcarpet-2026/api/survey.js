const RELEASE = 'musubu-survey-20261201-v1';
const json = (body, status=200) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}});

export async function handleSurvey(request, fetchService=fetch, endpoint=process.env.SURVEY_WEB_APP_URL) {
  if (!endpoint || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint))
    return json({ok:false,error:'受付の準備中です。時間をおいてお試しください。'},503);
  if (!['GET','POST'].includes(request.method)) return json({ok:false,error:'method not allowed'},405);
  try {
    const options={signal:AbortSignal.timeout(45000),redirect:'follow'};
    if(request.method==='POST') {
      const raw=await request.text();
      if(new TextEncoder().encode(raw).length>10000) return json({ok:false,error:'入力内容をご確認ください。'},400);
      let payload;
      try {payload=JSON.parse(raw);} catch {return json({ok:false,error:'入力内容をご確認ください。'},400);}
      if(!payload || typeof payload!=='object' || Array.isArray(payload)) return json({ok:false,error:'入力内容をご確認ください。'},400);
      if(payload.website) return json({ok:false,error:'入力内容をご確認ください。'},400);
      Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    }
    const upstream=await fetchService(endpoint,options);
    if(!upstream.ok) throw new Error('UPSTREAM_UNAVAILABLE');
    const result=await upstream.json();
    if(request.method==='GET') return json({ok:result.ok===true && result.release===RELEASE,release:RELEASE},result.ok===true && result.release===RELEASE?200:503);
    if(result.ok!==true) return json({ok:false,error:result.error||'保存を確認できませんでした。もう一度お試しください。'},result.retryable?503:400);
    return json({ok:true,responseId:result.responseId,receivedAt:result.receivedAt,duplicate:result.duplicate===true});
  } catch {
    return json({ok:false,retryable:true,error:'送信結果を確認できませんでした。同じ画面の「もう一度送信する」から再送できます。'},503);
  }
}
export default {fetch(request){return handleSurvey(request);}};
