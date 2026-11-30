import { productionCapacityGate } from '../lib/blob-capacity-store.mjs';
import { errorResult } from '../lib/registration-service.mjs';
export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'method not allowed' });
  try { return res.status(200).json(await productionCapacityGate().status()); }
  catch (error) { const result = errorResult(error); return res.status(result.status).json(result.body); }
}
