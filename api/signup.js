import { put } from '@vercel/blob';
import { productionCapacityGate } from '../lib/blob-capacity-store.mjs';
import { submitRegistration, errorResult, validateRecord } from '../lib/registration-service.mjs';

// Keep the existing shared form, spreadsheet mapping and Apps Script mail trigger.
const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScKKtAipp61-NZAI7DJw1Cu1_ohmojNdnHNGDJ1jd0yzABRlw/formResponse';
const FORM_ENTRIES = {
  name: 'entry.2040682742', kana: 'entry.1324035653', email: 'entry.1692374138',
  tel: 'entry.103747740', insta: 'entry.78520541', tier: 'entry.2056991175',
  redCarpet: 'entry.1859529812', lunchLocation: 'entry.1839797053', stageExpression: 'entry.1979743636',
};
export async function forwardToForm(record, fetchService = fetch) {
  const params = new URLSearchParams();
  for (const [key, entry] of Object.entries(FORM_ENTRIES)) if (record[key]) params.set(entry, record[key]);
  const response = await fetchService(FORM_URL, { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString(),
    signal: AbortSignal.timeout(25000) });
  return response.ok;
}
const persistRecord = rec => put(`signups/${rec.ts}.json`, JSON.stringify(rec), {
  access: 'public', contentType: 'application/json', addRandomSuffix: true });

export function createSignupHandler({ getGate = productionCapacityGate, persist = persistRecord, forward = forwardToForm } = {}) {
 return async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });
  let result;
  try {
    validateRecord(req.body);
    result = await submitRegistration(req.body, {
      gate: getGate(), persist, forward,
    });
  } catch (error) { result = errorResult(error); }
  if (result.status === 503) res.setHeader?.('Retry-After', '15');
  return res.status(result.status).json(result.body);
 };
}
export default createSignupHandler();
