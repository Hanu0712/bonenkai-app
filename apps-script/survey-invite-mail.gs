/** Additive survey mail feature. Uses the existing secretariat-owned triggers. */
const SURVEY_INVITE = Object.freeze({
  check:'アンケート送信チェック', at:'アンケート送信日時', state:'アンケート送信状況',
  url:'https://musubu-redcarpet-2026.vercel.app/musubu-2026-redcarpet-survey/',
  subject:'【むすぶレッドカーペット2026】事前アンケートのお願い',
  propertyPrefix:'MUSUBU_SURVEY_INVITE_'
});

function surveyInviteBody_(name) {
  return String(name).trim()+'様\n\n'+
    'このたびは「むすぶレッドカーペット2026」にお申し込みいただき、ありがとうございます。\n\n'+
    '12月18日夜、レッドカーペットで皆さまが\nより魅力的に、より一層かがやくお時間になるよう\n事前アンケートへのご協力をお願いいたします。\n\n'+
    'オーディエンスとしてご参加の方は、\n該当部分のみご回答をお願いいたします。\n\n'+
    '▼事前アンケート\n'+SURVEY_INVITE.url+'\n\n回答締切：12月5日（土）23:59\n\n'+
    '皆さま方にお目に掛かれることを\n心より楽しみにしています。\n\nTodayJapan株式会社\n増田美子';
}

function surveyInviteColumns_(sh) {
  const map=mapColumns_(sh);
  if(!map[SURVEY_INVITE.check]||!map[SURVEY_INVITE.at]||!map[SURVEY_INVITE.state])return null;
  const c=getColumns_(sh);
  return Object.assign(c,{surveyCheck:map[SURVEY_INVITE.check],surveyAt:map[SURVEY_INVITE.at],surveyState:map[SURVEY_INVITE.state]});
}

function setupSurveyInviteMail() {
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    const sh=getSheet_();let map=mapColumns_(sh);
    const existing=[SURVEY_INVITE.check,SURVEY_INVITE.at,SURVEY_INVITE.state].filter(h=>map[h]);
    if(existing.length&&existing.length!==3)throw new Error('アンケート送信列の構成を確認してください。');
    if(!existing.length) {
      // Keep the new fields inside the existing table. All meaningful original columns stay in place.
      if(map['列 1']!==31||map['列 2']!==32)throw new Error('右端の空き列を確認してください。既存の列は移動しません。');
      if(sh.getLastRow()>1&&sh.getRange(2,31,sh.getLastRow()-1,2).getValues().some(r=>r.some(v=>v!==''&&v!==null)))throw new Error('右端の空き列に記録があるため、追加を停止しました。');
      sh.insertColumnsBefore(31,3);
      sh.getRange(1,31,1,3).setValues([[SURVEY_INVITE.check,SURVEY_INVITE.at,SURVEY_INVITE.state]]);
      map=mapColumns_(sh);
    }
    const c=surveyInviteColumns_(sh),count=sh.getMaxRows()-1;
    const checkbox=SpreadsheetApp.newDataValidation().requireCheckbox().setAllowInvalid(false).build();
    const checkRange=sh.getRange(2,c.surveyCheck,count,1);
    const values=checkRange.getValues().map(r=>[r[0]===''||r[0]===null?false:r[0]]);
    checkRange.setDataValidation(checkbox).setValues(values);
    sh.getRange(2,c.surveyAt,count,1).setNumberFormat('@');
    for(const col of [c.surveyCheck,c.surveyAt,c.surveyState])sh.getRange(1,col).setBackground('#741424').setFontColor('#fff8ed').setFontWeight('bold').setWrap(true);
    sh.getRange(1,c.surveyCheck).setNote('チェックを入れた方だけに事前アンケートを送信します。送信日時のある方は再送しません。キャンセル・自動送信停止の方は対象外です。');
    sh.getRange(1,c.surveyAt).setNote('日本時間で記録。メールサービスが送信を受け付けた時刻です。');
    sh.setColumnWidth(c.surveyCheck,170);sh.setColumnWidth(c.surveyAt,190);sh.setColumnWidth(c.surveyState,250);
    sh.getRange(2,c.surveyState,count,1).setWrap(true);
    SpreadsheetApp.flush();
    const props=PropertiesService.getScriptProperties();
    console.log(JSON.stringify({columns:{check:c.surveyCheck,at:c.surveyAt,state:c.surveyState},sender:props.getProperty('MUSUBU_SENDER_ACCOUNT'),enabled:props.getProperty('MUSUBU_MAIL_ENABLED'),mailSent:false,triggersChanged:false}));
  } finally {lock.releaseLock();}
}

function surveyInviteHandleEdit_(e) {
  if(!e||!e.range||e.range.getSheet().getName()!==CFG.sheetName||e.range.getLastRow()<2)return false;
  if(e.source&&e.source.getId()!==CFG.spreadsheetId)return false;
  const c=surveyInviteColumns_(e.range.getSheet());
  if(!c||c.surveyCheck<e.range.getColumn()||c.surveyCheck>e.range.getLastColumn())return false;
  surveyInviteQueue_();return true;
}

function surveyInviteLocate_(sh,c,id) {
  const found=sh.getRange(2,c.id,Math.max(1,sh.getLastRow()-1),1).createTextFinder(id).matchEntireCell(true).findAll();
  if(found.length!==1)throw new Error('申込管理IDが未確定または重複しています。');
  return found[0].getRow();
}

function surveyInviteSet_(sh,c,row,state,at,uncheck) {
  if(at!==undefined)sh.getRange(row,c.surveyAt).setValue(at);
  sh.getRange(row,c.surveyState).setValue(state);
  if(uncheck)sh.getRange(row,c.surveyCheck).setValue(false);
}

function surveyInviteQueue_() {
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('MUSUBU_MAIL_ENABLED')!=='true')return;
  const sender=props.getProperty('MUSUBU_SENDER_ACCOUNT');
  if(!sender||Session.getEffectiveUser().getEmail()!==sender)return;
  const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
  try {
    const sh=getSheet_(),c=surveyInviteColumns_(sh);if(!c||sh.getLastRow()<2)return;
    const start=Date.now(),data=sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues();
    const pending=data.map((v,i)=>({v,row:i+2})).filter(x=>x.v[c.surveyCheck-1]===true);
    for(const item of pending) {
      if(Date.now()-start>210000)break;
      const id=String(item.v[c.id-1]||'');
      if(!id){surveyInviteSet_(sh,c,item.row,'送信先確認：申込管理IDがありません',undefined,true);continue;}
      let row;
      try {row=surveyInviteLocate_(sh,c,id);}catch(error){surveyInviteSet_(sh,c,item.row,'送信先確認：申込管理IDが重複',undefined,true);continue;}
      const values=sh.getRange(row,1,1,sh.getLastColumn()).getValues()[0];
      if(values[c.surveyCheck-1]!==true)continue;
      const key=SURVEY_INVITE.propertyPrefix+id;let receipt;
      try{receipt=JSON.parse(props.getProperty(key)||'null');}catch{surveyInviteSet_(sh,c,row,'送信結果要確認',undefined,false);continue;}
      if(receipt&&receipt.state==='sent'){surveyInviteSet_(sh,c,row,'送信済み',receipt.at,false);continue;}
      if(receipt||values[c.surveyAt-1]||['送信済み','送信処理中','送信結果要確認'].includes(String(values[c.surveyState-1]||'')))continue;
      if(values[c.cancelled-1]===true||values[c.hold-1]===true){surveyInviteSet_(sh,c,row,'対象外（キャンセル・自動送信停止）',undefined,true);continue;}
      const name=String(values[c.name-1]||'').trim(),email=String(values[c.email-1]||'').trim();
      if(!name||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){surveyInviteSet_(sh,c,row,'送信先確認：氏名・メールアドレス',undefined,true);continue;}
      if(MailApp.getRemainingDailyQuota()<1){surveyInviteSet_(sh,c,row,'送信上限待ち（自動再試行）',undefined,false);break;}
      // Persist the claim before calling the mail service. Unknown results are never retried automatically.
      props.setProperty(key,JSON.stringify({state:'sending',email}));
      surveyInviteSet_(sh,c,row,'送信処理中',undefined,false);SpreadsheetApp.flush();
      try {
        const options={to:email,subject:SURVEY_INVITE.subject,body:surveyInviteBody_(name),name:CFG.senderName};
        if(CFG.replyTo)options.replyTo=CFG.replyTo;
        MailApp.sendEmail(options);
        const at=Utilities.formatDate(new Date(),CFG.timezone,'yyyy/MM/dd HH:mm:ss');
        props.setProperty(key,JSON.stringify({state:'sent',email,at}));
        row=surveyInviteLocate_(sh,c,id);surveyInviteSet_(sh,c,row,'送信済み',at,false);SpreadsheetApp.flush();
      } catch(error) {
        const current=JSON.parse(props.getProperty(key)||'null');
        if(!current||current.state!=='sent')props.setProperty(key,JSON.stringify({state:'uncertain',email}));
        try{row=surveyInviteLocate_(sh,c,id);surveyInviteSet_(sh,c,row,current&&current.state==='sent'?'送信済み（日時表示を確認）':'送信結果要確認',current&&current.at||undefined,false);}catch(_){}
      }
    }
  } finally {lock.releaseLock();}
}

function verifySurveyInviteSetup() {
  const sh=getSheet_(),c=surveyInviteColumns_(sh);if(!c)throw new Error('アンケート送信列が未設定です。');
  const props=PropertiesService.getScriptProperties(),data=sh.getRange(2,1,Math.max(1,sh.getLastRow()-1),sh.getLastColumn()).getValues();
  console.log(JSON.stringify({columns:{check:c.surveyCheck,at:c.surveyAt,state:c.surveyState},checked:data.filter(v=>v[c.surveyCheck-1]===true).length,sent:data.filter(v=>Boolean(v[c.surveyAt-1])).length,sender:props.getProperty('MUSUBU_SENDER_ACCOUNT'),enabled:props.getProperty('MUSUBU_MAIL_ENABLED'),mailSent:false}));
}
