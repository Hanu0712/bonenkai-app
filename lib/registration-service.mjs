import { CapacityError, REOPENING_BATCH } from './reopening-capacity.mjs';
export const COURSES = Object.freeze({ 'GENERAL（15,000円）': 15000, 'VIP（30,000円）': 30000,
  'SPECIAL VIP（50,000円）': 50000, 'PREMIUM VIP（100,000円）': 100000 });
function invalid(message) { throw new CapacityError('INVALID_APPLICATION', 400, message); }
export function validateRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('入力内容をご確認ください。');
  if (/^VIP\s+(?:LUNCH|GIFT)(?:\s*[（(｜|]|$)/.test(String(value.tier || '').trim()))
    throw new CapacityError('RETIRED_COURSE', 409, 'このVIPコースの受付は終了しました。');
  const record = {};
  for (const [key, limit] of Object.entries({ name: 100, kana: 100, email: 254, tel: 40, insta: 100, tier: 60, redCarpet: 10 })) {
    const input = key === 'insta' && value[key] == null ? '' : value[key];
    if (typeof input !== 'string' || input.length > limit || /[\u0000-\u001f\u007f]/.test(input)) invalid('入力内容をご確認ください。');
    record[key] = input.trim();
  }
  if (!record.name || !record.kana || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(record.email)
      || !/^0[0-9]{9,10}$/.test(record.tel.replaceAll('-', ''))) invalid('必須項目を正しくご入力ください。');
  if (!Object.hasOwn(COURSES, record.tier)) invalid('ご参加コースをお選びください。');
  if (!['歩きたい', '歩きたくない', '悩み中'].includes(record.redCarpet)) invalid('レッドカーペットについてお選びください。');
  const expression = value.stageExpression == null ? '' : value.stageExpression;
  if (typeof expression !== 'string' || expression.length > 100 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(expression)) invalid('表現については100文字以内でご入力ください。');
  record.stageExpression = expression.trim();
  if (record.tier === 'VIP（30,000円）') {
    if (!['東京開催', '名古屋開催', 'どちらでも参加可能'].includes(value.lunchLocation)) invalid('ランチ開催場所の希望をお選びください。');
    record.lunchLocation = value.lunchLocation;
  }
  return record;
}
export function errorResult(error, fallbackUncertain = false) {
  if (error instanceof CapacityError) return { status: error.status, body: { ok: false,
    code: error.code, error: error.message, ...(error.uncertain ? { uncertain: true } : {}),
    ...(error.code === 'CAPACITY_FULL' ? { closed: true } : {}) } };
  return { status: 503, body: { ok: false, code: 'CAPACITY_UNAVAILABLE',
    ...(fallbackUncertain ? { uncertain: true } : {}), error: fallbackUncertain
      ? '受付結果を確認できませんでした。重複を防ぐため、再送せずご案内メールをご確認ください。'
      : '受付状況を確認できませんでした。時間をおいて、もう一度お試しください。' } };
}
export async function submitRegistration(value, { gate, persist, forward, now = Date.now }) {
  let record;
  try { record = validateRecord(value); } catch (error) { return errorResult(error); }
  let reservation;
  try { reservation = await gate.reserve(record); }
  catch (error) { return errorResult(error, !(error instanceof CapacityError)); }
  if (reservation.duplicate) return { status: 200, body: { ok: true, duplicate: true, mailed: false, sheeted: true } };
  try { await persist({ ...record, ts: now(), reopening: { batch: REOPENING_BATCH, slot: reservation.slot, key: reservation.key } }); }
  catch {
    // The form has not been called, so this exact version of the claim may be released.
    try { await gate.releaseBeforeForward(reservation); }
    catch (error) { return errorResult(error, true); }
    return { status: 503, body: { ok: false, code: 'SAVE_FAILED', error: '保存できませんでした。時間をおいて、もう一度お試しください。' } };
  }
  try {
    if (!(await forward(record))) throw new Error('FORM_FORWARD_UNCONFIRMED');
    await gate.complete(reservation, record);
  } catch {
    // A timeout may happen after the form accepted the applicant. Never expire
    // or release an uncertain claim automatically; doing so could admit eleven.
    return { status: 502, body: { ok: false, code: 'REGISTRATION_UNCERTAIN', uncertain: true,
      error: '受付結果を確認できませんでした。重複を防ぐため、再送せずご案内メールをご確認ください。届かない場合は主催者へお問い合わせください。' } };
  }
  return { status: 200, body: { ok: true, mailed: false, sheeted: true } };
}
