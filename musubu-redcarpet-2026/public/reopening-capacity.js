(() => {
  'use strict';
  const BATCH = 'musubu-2026-final-reopening-20261130';
  let state = 'checking', pending = null, poll = null, openingTimer = null;
  const originals = new WeakMap();
  const originalHidden = new WeakMap();
  const signupLinks = '.hero-copy .cta,.apply .cta,.ticket-grid a,.editorial a[href="#rsvp-page"]';
  const remember = node => {
    if (!originals.has(node)) originals.set(node, { html: node.innerHTML,
      tab: node.getAttribute('tabindex'), disabled: node.getAttribute('aria-disabled') });
    return originals.get(node);
  };
  function html(node, text) { remember(node); if (node.innerHTML !== text) node.innerHTML = text; }
  function restore(node) { const before = originals.get(node); if (before && node.innerHTML !== before.html) node.innerHTML = before.html; }
  function canSubmit() { return state === 'open'; }
  function unavailableMessage() {
    return state === 'scheduled' ? '追加募集は11月30日20:00（日本時間）より受付を開始いたします。' : state === 'busy' ? '現在、お申込みの受付処理中です。しばらくお待ちいただき、再度ご確認ください。'
      : '受付状況を確認できませんでした。時間をおいて再度ご確認ください。';
  }
  function render() {
    document.body.dataset.capacityState = state;
    const closed = state === 'closed';
    const completed = document.body.dataset.registrationComplete === 'true';
    const blocked = !canSubmit() || completed || document.body.dataset.registrationSubmitting === 'true'
      || document.body.dataset.registrationUncertain === 'true';
    for (const id of ['application-submit', 'confirm-submit']) {
      const button = document.getElementById(id); if (button) button.disabled = blocked;
    }
    document.querySelectorAll('.ticket-closed-label,.remaining-label').forEach(node => {
      remember(node);
      if (closed) html(node, '受付終了');
      else if (state === 'open') restore(node);
      else if (state !== 'checking') html(node, state === 'scheduled' ? '11/30 20:00受付開始' : '受付確認中');
    });
    document.querySelectorAll('.registration-strip strong').forEach(node => {
      if (closed) html(node, '満席御礼'); else restore(node);
    });
    document.querySelectorAll('.registration-strip>span').forEach(node => {
      if (closed) html(node, '追加募集の受付は終了いたしました'); else restore(node);
    });
    document.querySelectorAll('.hero-copy>.registration-closed,.apply .registration-closed').forEach(node => {
      if (closed) html(node, '<p class="closed-eyebrow">THANK YOU</p><h2 class="closed-title">満席御礼</h2><p class="closed-thanks">たくさんのお申込みを、ありがとうございます。</p><p class="closed-detail">追加募集は定員に達したため、<br>受付を終了いたしました。</p><p class="closed-note">12月18日、レッドカーペットでお会いしましょう。</p>');
      else restore(node);
    });
    const title = document.querySelector('.ed-hero-copy>#reopening-title');
    if (title) {
      if (closed) html(title, '満席御礼<span class="reopening-inline-copy">追加募集は定員に達したため、受付を終了いたしました。<br><br>12月18日、レッドカーペットでお会いしましょう。</span>');
      else restore(title);
    }
    document.querySelectorAll(signupLinks).forEach(link => {
      const before = remember(link);
      if (state !== 'open') {
        link.setAttribute('aria-disabled', 'true'); link.setAttribute('tabindex', '-1');
        if (closed) html(link, '受付終了');
        else if (state !== 'checking') html(link, state === 'scheduled' ? '11/30 20:00受付開始' : '受付状況を確認中');
      } else {
        restore(link);
        if (before.disabled == null) link.removeAttribute('aria-disabled'); else link.setAttribute('aria-disabled', before.disabled);
        if (before.tab == null) link.removeAttribute('tabindex'); else link.setAttribute('tabindex', before.tab);
      }
    });
    const notice = document.getElementById('reopening-availability');
    if (notice) {
      if (closed) html(notice, '<strong>満席御礼</strong><br>追加募集の受付は終了いたしました。');
      else if (state === 'open') restore(notice);
      else if (state === 'scheduled') html(notice, '<strong>11月30日20:00 受付開始</strong><br>受付開始まで、今しばらくお待ちください。');
      else if (state === 'checking') html(notice, '<strong>受付状況を確認しています</strong>');
      else html(notice, '<strong>受付状況をご確認ください</strong><br>' + unavailableMessage());
      notice.hidden = completed;
    }
    for (const [id, text] of [['application-eyebrow', 'APPLICATION CLOSED'],
      ['application-screen-title', '受付終了'],
      ['application-screen-description', 'たくさんのお申込みを、ありがとうございます。']]) {
      const node = document.getElementById(id); if (!node) continue;
      if (closed) html(node, text); else restore(node);
    }
    const steps = document.querySelector('.application-steps');
    if (steps) {
      if (closed) { if (!originalHidden.has(steps)) originalHidden.set(steps, steps.hidden); steps.hidden = true; }
      else if (originalHidden.has(steps)) { steps.hidden = originalHidden.get(steps); originalHidden.delete(steps); }
    }
    if (closed) {
      for (const id of ['signup-form', 'confirmation-panel']) {
        const panel = document.getElementById(id); if (!panel) continue;
        if (!originalHidden.has(panel)) originalHidden.set(panel, panel.hidden);
        panel.hidden = true;
      }
    } else {
      for (const id of ['signup-form', 'confirmation-panel']) {
        const panel = document.getElementById(id);
        if (panel && originalHidden.has(panel)) { panel.hidden = originalHidden.get(panel); originalHidden.delete(panel); }
      }
    }
  }
  function apply(next) {
    state = next;
    render();
    if (state === 'closed' && poll != null) { clearInterval(poll); poll = null; }
  }
  async function refresh() {
    if (pending) return pending;
    pending = (async () => {
      try {
        const response = await fetch('/api/availability', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
        const result = await response.json();
        if (!response.ok || result?.ok !== true || result.batch !== BATCH || result.limit !== 10 ||
            result.opensAt !== '2026-11-30T20:00:00+09:00' || !Number.isSafeInteger(result.serverNow) ||
            result.accepted + result.remaining > 10 ||
            (['open', 'busy'].includes(result.state) && result.serverNow < Date.parse(result.opensAt)) ||
            (['busy', 'closed'].includes(result.state) && result.remaining !== 0) ||
            !['scheduled', 'open', 'busy', 'closed'].includes(result.state) ||
            !Number.isInteger(result.accepted) || result.accepted < 0 || result.accepted > 10 ||
            !Number.isInteger(result.remaining) || result.remaining < 0 || result.remaining > 10 ||
            (result.state === 'closed') !== (result.accepted === 10) ||
            (result.state === 'open' && result.remaining === 0)) throw new Error('Capacity status unavailable');
        if (openingTimer != null) { clearTimeout(openingTimer); openingTimer = null; }
        if (result.state === 'scheduled') {
          const opens = Date.parse(result.opensAt);
          if (result.opensAt !== '2026-11-30T20:00:00+09:00' || !Number.isFinite(result.serverNow) || result.serverNow >= opens) throw new Error('Invalid scheduled status');
          // Use the receiver's clock, never the visitor's device clock.
          openingTimer = setTimeout(() => { openingTimer = null; refresh(); }, Math.min(2147483647, Math.max(100, opens - result.serverNow + 100)));
        }
        apply(result.state);
      } catch { apply('unavailable'); }
      return canSubmit();
    })();
    try { return await pending; } finally { pending = null; }
  }
  window.MUSUBU_CAPACITY = Object.freeze({ get canSubmit() { return canSubmit(); }, refresh,
    checkBeforeSubmit: refresh, get message() { return state === 'closed' ? '満席のため、追加募集の受付は終了いたしました。' : unavailableMessage(); } });
  const preventUnavailableLink = event => {
    if (state !== 'open' && event.target.closest?.(signupLinks)) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  document.addEventListener('click', preventUnavailableLink, true);
  document.addEventListener('auxclick', preventUnavailableLink, true);
  document.addEventListener('change', event => { if (event.target.id === 's-course') queueMicrotask(render); });
  window.addEventListener('pageshow', () => { if (state !== 'closed') refresh(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state !== 'closed') refresh(); });
  window.addEventListener('musubu:registration-result', event => {
    if (event.detail?.code === 'CAPACITY_NOT_OPEN') { apply('scheduled'); refresh(); }
    else if (event.detail?.code === 'CAPACITY_FULL') apply('closed');
    else if (event.detail?.code === 'CAPACITY_BUSY') apply('busy');
    else refresh();
  });
  render(); refresh();
  poll = setInterval(() => { if (!document.hidden && state !== 'closed') refresh(); }, 30000);
})();
