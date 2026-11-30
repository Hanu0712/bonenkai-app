const AVAILABILITY_URL = 'https://yoshiko2026.vercel.app/api/availability';
const BATCH = 'musubu-2026-final-reopening-20261130';
export async function availability(request, fetchService = fetch) {
  const headers = { 'Cache-Control': 'no-store, max-age=0' };
  if (request.method !== 'GET') return Response.json({ ok: false }, { status: 405, headers });
  try {
    const response = await fetchService(AVAILABILITY_URL, { cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    const value = await response.json();
    if (!response.ok || value?.ok !== true || value.batch !== BATCH || value.limit !== 15 ||
        value.opensAt !== '2026-11-30T20:00:00+09:00' || !Number.isSafeInteger(value.serverNow) ||
        value.accepted + value.remaining > 15 ||
        (['open', 'busy'].includes(value.state) && value.serverNow < Date.parse(value.opensAt)) ||
        (['busy', 'closed'].includes(value.state) && value.remaining !== 0) ||
        !['scheduled', 'open', 'busy', 'closed'].includes(value.state) ||
        !Number.isInteger(value.accepted) || value.accepted < 0 || value.accepted > 15 ||
        !Number.isInteger(value.remaining) || value.remaining < 0 || value.remaining > 15 ||
        (value.state === 'closed') !== (value.accepted === 15 || value.closedByOrganizer === true) ||
        (value.state === 'open' && value.remaining === 0) ||
        (value.state === 'scheduled' && (value.opensAt !== '2026-11-30T20:00:00+09:00' || !Number.isFinite(value.serverNow) || value.serverNow >= Date.parse(value.opensAt)))) throw new Error('Invalid capacity status');
    return Response.json(value, { headers });
  } catch {
    // A legacy/missing receiver must never silently open an unlimited form.
    return Response.json({ ok: false, code: 'CAPACITY_UNAVAILABLE',
      error: '受付状況を確認できませんでした。時間をおいて再度ご確認ください。' }, { status: 503, headers });
  }
}
