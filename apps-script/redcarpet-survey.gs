/** MUSUBU survey: isolated append-only endpoint; no mail or triggers. */
const SURVEY_CONFIG = Object.freeze({
  spreadsheetId: PropertiesService.getScriptProperties().getProperty('MUSUBU_SURVEY_SPREADSHEET_ID'),
  intakeSheet: 'アンケート受付データ',
  responseSheet: 'アンケート回答',
  responseGid: 1569018389,
  timeZone: 'Asia/Tokyo',
  deadline: '2026-12-09T23:59:59+09:00'
});
const SURVEY_HEADERS = ["回答順", "回答日時", "お名前（申込時）", "参加区分（自動）", "ふりがな", "レッドカーペット参加", "歩き方", "同行者1人目", "同行者2人目", "同行者3人目", "同行者4人目", "読み仮名・姓", "読み仮名・名", "肩書き", "当日の装い", "メインカラー", "その他の色", "相談・配慮事項", "写真・動画の掲載", "照合メモ", "回答ID", "更新日時"];
const ATTIRE = ["タキシード", "スーツ", "ドレス", "ワンピース", "お着物"];
const COLORS = ['ブラック','ホワイト・アイボリー','ボルドー系','ピンク系','オレンジ系','グリーン系','ブルー系','ブラウン系','未定','その他'];
function doGet() {return surveyJson_({ok:true,release:'musubu-survey-20261201-v1',deadline:SURVEY_CONFIG.deadline});}
function surveyText_(value, max, label, required) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new Error(label + 'をご記入ください。');
  if (Array.from(text).length > max) throw new Error(label + 'は' + max + '文字以内でご記入ください。');
  return text;
}
function surveyChoice_(value, choices, label, optional) {
  if (optional && (!value || value === '')) return '';
  if (!choices.includes(value)) throw new Error(label + 'を選択してください。');
  return value;
}
function normalizeSurvey_(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('回答内容を確認してください。');
  const p = {
    responseId: surveyText_(input.responseId,100,'回答ID',true),
    fullName: surveyText_(input.fullName,100,'お名前',true),
    furigana: surveyText_(input.furigana,100,'ふりがな',true),
    participation: surveyChoice_(input.participation,['walk','audience'],'参加方法'),
    photo: ''
  };
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(p.responseId)) throw new Error('回答IDを確認できません。画面を開き直してください。');
  if (p.participation === 'walk') {
    p.photo = surveyChoice_(input.photo,['ok','no','other'],'写真・動画の掲載');
    p.photoOther = p.photo === 'other' ? surveyText_(input.photoOther,50,'写真・動画掲載のその他',true) : '';
    p.walkMode = surveyChoice_(input.walkMode,['solo','group'],'歩き方');
    p.companions = Array.from({length:4},(_,i)=>p.walkMode === 'group' ? surveyText_(input['companion'+(i+1)],100,'同行者'+(i+1)+'人目',i===0) : '');
    p.readingSurname = surveyText_(input.readingSurname,100,'姓の読み仮名',false);
    p.readingGiven = surveyText_(input.readingGiven,100,'名の読み仮名',true);
    p.introTitle = surveyText_(input.introTitle,50,'肩書き',false);
    p.attire = surveyChoice_(input.attire,ATTIRE,'当日の装い');
    p.outfitColor = surveyChoice_(input.outfitColor,COLORS,'メインカラー');
    p.colorOther = p.outfitColor === 'その他' ? surveyText_(input.colorOther,30,'その他の色',true) : '';
    p.concerns = surveyText_(input.concerns,50,'ご相談・配慮してほしいこと',false);
  }
  return p;
}
function safeSurveyCell_(value) {
  const text = String(value == null ? '' : value);
  return /^[-=+@]/.test(text) ? "'" + text : text;
}
function surveyRow_(p, timestamp) {
  const walking = p.participation === 'walk';
  const photo = {ok:'掲載OK',no:'掲載不可',other:'その他：'+(p.photoOther||'')};
  const row = ['', timestamp, p.fullName, '', p.furigana,
    walking ? '歩いて参加' : 'オーディエンスとして参加（観覧・応援）',
    walking ? (p.walkMode === 'solo' ? '1人' : 'グループ（2人以上）') : '',
    ...(walking ? p.companions : ['', '', '', '']),
    walking ? p.readingSurname : '',walking ? p.readingGiven : '',walking ? p.introTitle : '',
    walking ? p.attire : '',walking ? p.outfitColor : '',walking ? p.colorOther : '',walking ? p.concerns : '',
    walking ? photo[p.photo] : '未確認（オーディエンス）', '', p.responseId, timestamp];
  if (row.length !== SURVEY_HEADERS.length) throw new Error('保存する列数を確認してください。');
  return row.map(safeSurveyCell_);
}
function submitSurvey(input) {
  const receivedAt = new Date();
  const p = normalizeSurvey_(input);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const book = SpreadsheetApp.openById(SURVEY_CONFIG.spreadsheetId);
    const sheet = book.getSheetByName(SURVEY_CONFIG.intakeSheet);
    if (!sheet) throw new Error('保存先を確認できません。主催者へご連絡ください。');
    const headers = sheet.getRange(1,1,1,SURVEY_HEADERS.length).getDisplayValues()[0];
    if (headers.some((h,i)=>h!==SURVEY_HEADERS[i])) throw new Error('保存先の列構成が一致しません。主催者へご連絡ください。');
    if (sheet.getLastRow()>1) {
      const found = sheet.getRange(2,21,sheet.getLastRow()-1,1).createTextFinder(p.responseId).matchEntireCell(true).findNext();
      if (found) return {ok:true,responseId:p.responseId,receivedAt:sheet.getRange(found.getRow(),2).getDisplayValue(),duplicate:true};
    }
    if (receivedAt.getTime()>new Date(SURVEY_CONFIG.deadline).getTime()) throw new Error('アンケートの回答締切を過ぎています。主催者へご連絡ください。');
    const timestamp = Utilities.formatDate(receivedAt,SURVEY_CONFIG.timeZone,'yyyy/MM/dd HH:mm:ss');
    const row = sheet.getLastRow()+1;
    // Store explicit Japan-time text. Lexical order equals chronological order.
    sheet.getRange(row,2).setNumberFormat('@');
    sheet.getRange(row,22).setNumberFormat('@');
    sheet.getRange(row,1,1,SURVEY_HEADERS.length).setValues([surveyRow_(p,timestamp)]);
    SpreadsheetApp.flush();
    return {ok:true,responseId:p.responseId,receivedAt:timestamp};
  } finally { lock.releaseLock(); }
}

function surveyJson_(value) {return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);}
function doPost(e) {try {if(!e || !e.postData || e.postData.contents.length>10000) throw new Error('入力内容をご確認ください。');return surveyJson_(submitSurvey(JSON.parse(e.postData.contents)));}catch(error){return surveyJson_({ok:false,error:String(error.message||'保存を確認できませんでした。'),retryable:!String(error.message||'').match(/選択|記入|回答ID|締切|文字以内|回答内容/)});}}
