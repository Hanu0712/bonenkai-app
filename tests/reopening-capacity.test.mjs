const createCapacityGate = (store, secret) => realCapacityGate(store, secret, () => Date.parse('2026-11-30T20:00:00+09:00'));
import test from 'node:test';
import assert from 'node:assert/strict';
import { AtomicStore } from './support/atomic-store.mjs';
import { createCapacityGate as realCapacityGate, REOPENING_BATCH, CAPACITY_PREFIX } from '../lib/reopening-capacity.mjs';
import { submitRegistration, COURSES } from '../lib/registration-service.mjs';
import { createSignupHandler, forwardToForm } from '../api/signup.js';
const secret = 'local-test-token-never-a-real-credential';
const tiers = Object.keys(COURSES);
const record = n => ({ name: `テスト ${n}`, kana: 'てすと', email: `test-${n}@example.test`,
  tel: '090-0000-0000', insta: '', tier: tiers[n % 4], redCarpet: '悩み中',
  ...(tiers[n % 4] === 'VIP（30,000円）' ? { lunchLocation: '東京開催' } : {}) });
function fixture() {
  const store = new AtomicStore(); const gate = createCapacityGate(store, secret);
  const saved = [], forwarded = [];
  const deps = { gate, persist: async rec => saved.push(rec), forward: async rec => { forwarded.push(rec); return true; } };
  return { store, gate, saved, forwarded, deps, submit: value => submitRegistration(value, deps) };
}

test('all four courses share fifteen seats under 100 simultaneous applications; old registrations are excluded', async () => {
  const f = fixture();
  for (let n = 0; n < 61; n++) f.store.values.set(`signups/old-${n}.json`, { value: record(n), etag: `old-${n}` });
  assert.equal((await f.gate.status()).remaining, 15);
  const results = await Promise.all(Array.from({ length: 100 }, (_, n) => f.submit(record(n))));
  assert.equal(results.filter(r => r.body.ok).length, 15);
  assert.equal(f.saved.length, 15); assert.equal(f.forwarded.length, 15);
  assert.equal(new Set(f.saved.map(rec => rec.reopening.slot)).size, 15);
  assert(f.saved.every(rec => rec.reopening.batch === REOPENING_BATCH));
  assert.deepEqual(await f.gate.status(), { ok: true, batch: REOPENING_BATCH, limit: 15, accepted: 15, remaining: 0, state: 'closed', opensAt: '2026-11-30T20:00:00+09:00', serverNow: Date.parse('2026-11-30T20:00:00+09:00') });
  assert.equal((await f.submit(record(101))).body.code, 'CAPACITY_FULL');
  assert.equal(f.forwarded.length, 15);
  assert.equal((await createCapacityGate(f.store, secret).status()).accepted, 15, 'redeploy must not reset seats');
});

test('the final remaining seat cannot be taken twice', async () => {
  const f = fixture();
  for (let n = 0; n < 14; n++) assert((await f.submit(record(n))).body.ok);
  const last = await Promise.all([f.submit(record(30)), f.submit(record(31))]);
  assert.equal(last.filter(r => r.body.ok).length, 1);
  assert.equal(f.forwarded.length, 15);
});

test('double-clicks, retries and an accepted retry after sellout do not create more registrations', async () => {
  const f = fixture();
  const same = await Promise.all(Array.from({ length: 20 }, () => f.submit(record(0))));
  assert.equal(same.filter(r => r.body.ok).length, 1);
  assert.equal(f.forwarded.length, 1);
  const retry = await f.submit(record(0));
  assert(retry.body.ok && retry.body.duplicate); assert.equal(f.forwarded.length, 1);
  const edit = await f.submit({ ...record(0), insta: '@changed' });
  assert.equal(edit.body.code, 'ALREADY_REGISTERED');
  for (let n = 1; n < 15; n++) await f.submit(record(n));
  assert((await f.submit(record(0))).body.duplicate);
  assert.equal(f.forwarded.length, 15);
});

test('validation failures consume no seats or writes', async () => {
  const f = fixture();
  for (const value of [null, {}, { ...record(0), email: 'wrong' }, { ...record(1), lunchLocation: '' },
    { ...record(0), tier: 'VIP GIFT（30,000円）' }, { ...record(0), stageExpression: 'あ'.repeat(101) }]) {
    assert((await f.submit(value)).status >= 400);
  }
  assert.equal(f.store.values.size, 0); assert.equal(f.saved.length, 0); assert.equal(f.forwarded.length, 0);
});

test('a definite failure before forwarding releases only its own claim', async () => {
  const f = fixture();
  f.deps.persist = async () => { throw new Error('Disk offline'); };
  assert.equal((await f.submit(record(0))).body.code, 'SAVE_FAILED');
  assert.equal(f.store.values.size, 0); assert.equal(f.forwarded.length, 0);
  f.deps.persist = async rec => f.saved.push(rec);
  for (let n = 0; n < 15; n++) assert((await f.submit(record(n))).body.ok);
  assert.equal((await f.gate.status()).state, 'closed');
  const path = `${CAPACITY_PREFIX}slots/01.json`;
  const etag = f.store.values.get(path).etag;
  await assert.rejects(f.store.delete(path, 'stale-version'));
  assert.equal(f.store.values.get(path).etag, etag);
});

for (const failure of ['forward', 'receipt']) test(`uncertain ${failure} results never free a potentially accepted seat`, async () => {
  const f = fixture();
  if (failure === 'forward') f.deps.forward = async rec => { f.forwarded.push(rec); throw new Error('Timed out after acceptance'); };
  else f.store.failAccepted = true;
  const first = await f.submit(record(0));
  assert(first.body.uncertain);
  assert.equal((await f.submit(record(0))).body.code, 'REGISTRATION_PENDING');
  f.store.failAccepted = false;
  f.deps.forward = async rec => { f.forwarded.push(rec); return true; };
  for (let n = 1; n < 15; n++) assert((await f.submit(record(n))).body.ok);
  assert.equal((await f.submit(record(15))).body.code, 'CAPACITY_BUSY');
  const status = await f.gate.status();
  assert.equal(status.accepted, 14); assert.equal(status.remaining, 0); assert.equal(status.state, 'busy');
  assert.equal(f.forwarded.length, 15);
});

test('storage outages fail closed and do not forward a registration', async () => {
  const f = fixture(); f.store.failList = true;
  const result = await f.submit(record(0));
  assert.equal(result.status, 503); assert.equal(f.forwarded.length, 0);
});

test('shared HTTP receiver rejects malformed bodies before touching capacity', async () => {
  let calls = 0;
  const handler = createSignupHandler({ getGate() { calls++; throw Error('must not run'); } });
  let status, body;
  const response = { setHeader() {}, status(s) { status = s; return this; }, json(v) { body = v; return this; } };
  await handler({ method: 'POST', body: null }, response);
  assert.equal(status, 400); assert.equal(calls, 0); assert.equal(body.ok, false);
});

test('existing Google Form mappings, including VIP lunch, still reach the one existing mail trigger', async () => {
  let called = false;
  await forwardToForm({ ...record(1), stageExpression: '確認用' }, async (url, options) => {
    called = true; assert.match(url, /docs\.google\.com\/forms\/.*\/formResponse$/);
    const params = new URLSearchParams(options.body);
    assert.equal(params.get('entry.1839797053'), '東京開催');
    assert.equal(params.get('entry.1979743636'), '確認用');
    assert.equal(params.get('entry.2056991175'), 'VIP（30,000円）');
    assert.equal(params.get('entry.1692374138'), record(1).email);
    return { ok: true };
  });
  assert(called);
});

for (const suffix of ['', '-general', '-vip', '-specialvip', '-premiumvip']) {
  test(`capacity status and full errors propagate through ${suffix || 'shared'} LP proxy`, async () => {
    const { availability } = await import(`../musubu-redcarpet-2026${suffix}/lib/availability.mjs`);
    const { register } = await import(`../musubu-redcarpet-2026${suffix}/lib/signup.mjs`);
    const closed = { ok: true, batch: REOPENING_BATCH, limit: 15, accepted: 15, remaining: 0, state: 'closed', opensAt: '2026-11-30T20:00:00+09:00', serverNow: Date.parse('2026-11-30T20:00:00+09:00') };
    const result = await availability(new Request('https://review.example/api/availability'), async () => Response.json(closed));
    assert.deepEqual(await result.json(), closed); assert.match(result.headers.get('cache-control'), /no-store/);
    for (const bad of [{ ok: true }, { ...closed, limit: 100 }, { ...closed, state: 'open' }]) {
      assert.equal((await availability(new Request('https://review.example/api/availability'), async () => Response.json(bad))).status, 503);
    }
    const request = new Request('https://review.example/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record(0)) });
    const full = await register(request, async () => Response.json({ ok: false, code: 'CAPACITY_FULL', error: '受付終了' }, { status: 409 }));
    assert.equal(full.status, 409); assert.equal((await full.json()).closed, true);
  });
}
