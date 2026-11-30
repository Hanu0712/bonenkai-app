import { createHmac } from 'node:crypto';

// New namespace: historical signups are never counted. Keep this stable across
// redeploys. Changing it would create another ten seats.
export const REOPENING_BATCH = 'musubu-2026-final-reopening-20261130';
export const REOPENING_LIMIT = 15;
export const REOPENING_OPENS_AT = '2026-11-30T20:00:00+09:00';
export const REOPENING_OPENS_MS = Date.parse(REOPENING_OPENS_AT);
export const CAPACITY_PREFIX = `registration-capacity/${REOPENING_BATCH}/`;

export class CapacityError extends Error {
  constructor(code, status, message, uncertain = false) {
    super(message); Object.assign(this, { code, status, uncertain });
  }
}
export const unavailable = () => new CapacityError('CAPACITY_UNAVAILABLE', 503,
  '受付状況を確認できませんでした。時間をおいて、もう一度お試しください。');
const normalize = v => String(v || '').normalize('NFKC').trim();

// create must atomically refuse overwrites; delete must match the returned ETag.
export function createCapacityGate(store, secret, now = Date.now, closedByOrganizer = false) {
  if (!secret || secret.length < 16) throw unavailable();
  const digest = v => createHmac('sha256', secret).update(v).digest('hex');
  const identify = record => ({
    key: digest(JSON.stringify([REOPENING_BATCH, normalize(record.name).replace(/\s/g, '').toLowerCase(), normalize(record.email).toLowerCase()])),
    fingerprint: digest(JSON.stringify(Object.fromEntries(Object.keys(record).sort().map(k => [k, record[k]])))),
  });
  const path = (kind, id) => `${CAPACITY_PREFIX}${kind}/${id}.json`;
  async function status() {
    const names = await store.list(CAPACITY_PREFIX);
    const slots = new Set(names.filter(n => /^slots\/(?:0[1-9]|1[0-5])\.json$/.test(n.slice(CAPACITY_PREFIX.length))));
    const accepted = new Set(names.filter(n => /^accepted\/[a-f0-9]{64}\.json$/.test(n.slice(CAPACITY_PREFIX.length)))).size;
    if (accepted > REOPENING_LIMIT) throw unavailable();
    const occupied = Math.max(accepted, slots.size);
    return { ok: true, batch: REOPENING_BATCH, limit: REOPENING_LIMIT, accepted,
      opensAt: REOPENING_OPENS_AT, serverNow: now(),
      remaining: closedByOrganizer ? 0 : Math.max(0, REOPENING_LIMIT - occupied),
      ...(closedByOrganizer ? { closedByOrganizer: true } : {}),
      state: closedByOrganizer || accepted === REOPENING_LIMIT ? 'closed' : now() < REOPENING_OPENS_MS ? 'scheduled' : occupied === REOPENING_LIMIT ? 'busy' : 'open' };
  }
  async function receipt(key, fingerprint) {
    const found = await store.read(path('accepted', key));
    if (!found) return null;
    if (found.fingerprint !== fingerprint) throw new CapacityError('ALREADY_REGISTERED', 409,
      'このお名前・メールアドレスでのお申込みは受付済みです。内容の変更は主催者へお問い合わせください。');
    return { duplicate: true, key, tier: found.tier };
  }
  async function reserve(record) {
    if (closedByOrganizer) throw new CapacityError('CAPACITY_FULL', 409,
      '満員御礼。追加募集の受付は終了いたしました。');
    if (now() < REOPENING_OPENS_MS) throw new CapacityError('CAPACITY_NOT_OPEN', 409,
      '追加募集は11月30日20:00（日本時間）より受付を開始いたします。');
    const { key, fingerprint } = identify(record);
    const accepted = await receipt(key, fingerprint);
    if (accepted) return accepted;
    if ((await status()).state === 'closed') throw new CapacityError('CAPACITY_FULL', 409,
      '満席のため、追加募集の受付は終了いたしました。');
    const requestPath = path('requests', key);
    const request = await store.create(requestPath, { fingerprint, createdAt: Date.now() });
    if (!request) {
      const completed = await receipt(key, fingerprint);
      if (completed) return completed;
      throw new CapacityError('REGISTRATION_PENDING', 409,
        '同じお申込みを受付中、または受付結果を確認中です。再送せず、ご案内メールをご確認ください。', true);
    }
    for (let slot = 1; slot <= REOPENING_LIMIT; slot++) {
      const slotPath = path('slots', String(slot).padStart(2, '0'));
      const claim = await store.create(slotPath, { key, createdAt: Date.now() });
      if (claim) return { key, fingerprint, slot, slotPath, slotEtag: claim.etag,
        requestPath, requestEtag: request.etag };
    }
    await store.delete(requestPath, request.etag);
    const latest = await status();
    if (latest.state === 'closed') throw new CapacityError('CAPACITY_FULL', 409,
      '満席のため、追加募集の受付は終了いたしました。');
    throw new CapacityError('CAPACITY_BUSY', 503,
      '現在、お申込みの受付処理中です。しばらくお待ちいただき、再度ご確認ください。');
  }
  async function releaseBeforeForward(reservation) {
    await store.delete(reservation.slotPath, reservation.slotEtag);
    await store.delete(reservation.requestPath, reservation.requestEtag);
  }
  async function complete(reservation, record) {
    const result = await store.create(path('accepted', reservation.key), {
      batch: REOPENING_BATCH, slot: reservation.slot, tier: record.tier,
      fingerprint: reservation.fingerprint, acceptedAt: Date.now(),
    });
    if (!result && !(await receipt(reservation.key, reservation.fingerprint))) throw unavailable();
  }
  return { status, reserve, releaseBeforeForward, complete };
}
