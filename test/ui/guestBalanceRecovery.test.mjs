// Real page, real server code, disposable data: a guest balance held only in the browser
// must survive a failed request and a new session, and must only ever be saved for review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startLocalStaging } from '../support/localStaging.mjs';
import { createLocalGateway } from '../../tools/staging/gateway.mjs';

test('guest balance recovery in the browser', { timeout: 200000 }, async t => {
  const staging = await startLocalStaging(t), gateway = await createLocalGateway(staging);
  t.after(() => gateway.close());
  const { request } = staging, base = gateway.base;
  const { createSession, revokeSession } = await import('../../src/mole/sessions.js');
  const rewards = await import('../../src/mole/rewardHistory.js');
  const claims = async id => (await rewards.listGuestReviewRows(id)).map(row => row.payout);
  const payable = async id => (await rewards.listUnpaidClaims()).filter(row => row.discordUserId === id).reduce((sum, row) => sum + row.payout, 0);
  const browser = await chromium.connect(JSON.parse(process.env.WINLEW_TEST_BROWSERS).find(row => row.name === 'chrome').endpoint);
  t.after(() => browser.close());
  // Each scenario starts in a fresh rate-limit window; the limits themselves stay on.
  const realNow = Date.now.bind(Date); let offset = 0; t.mock.method(Date, 'now', () => realNow() + offset);
  let nextUser = 0;
  const failures = []; t.after(() => { for (const line of failures) console.error('[guest-recovery] ' + line); });

  async function scenario(name, run) {
    await t.test(name, async () => {
      offset += 20000; nextUser += 1;
      const userId = String(900000000000001000n + BigInt(nextUser)), guest = `recovery-guest-${nextUser}`;
      const sent = [], errors = []; let failure = null, arrived = null, credited = null;
      const context = await browser.newContext();
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== base) return route.abort();
        const target = url.pathname === '/verify/api-proxy.php' ? url.searchParams.get('path')?.split('?')[0] : url.pathname;
        if (target !== '/api/rewards/reconcile') return route.continue();
        const mode = failure; failure = null; const body = route.request().postDataJSON(); sent.push(body.heldTotal ? `held ${body.heldTotal}` : body.localTotal);
        if (mode === 'never arrives') return route.abort('failed');
        if (mode === 'refused') return route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate_limited"}' });
        if (mode === 'hangs') { arrived(); return; }
        if (mode === 'answer lost') { const answer = await route.fetch(); assert.equal(answer.status(), 200); await answer.body(); await route.abort('failed'); credited(); return; }
        return route.continue();
      });
      const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
      const session = createSession(userId, 3600);
      const total = async s => { const r = await request('/api/rewards/history?app=mole', undefined, s); assert.equal(r.status, 200); return Number(r.data.summary.totalPayout || 0); };
      const held = () => page.evaluate(() => JSON.parse(localStorage.getItem('winlew.hub.guest.pending') || 'null'));
      const h = { page, context, guest, userId, session, sent, total, held,
        seed: async (amount, owner) => { await page.goto(base + '/__staging/');
          await page.evaluate(([g, a, o, s]) => { localStorage.clear(); localStorage.setItem('winlew.hub.guest', g); localStorage.setItem('winlew.wallet', String(a));
            if (o) localStorage.setItem('winlew.wallet.owner', o); localStorage.setItem('winlew.verify.session', s); localStorage.setItem('winlew.verify.app', 'mole'); }, [guest, amount, owner, session]); },
        // A failed visit is over when the wallet sync has replaced the shown balance: the original loss.
        // serverTotal null: the server did credit, but the page may have asked for the total just before or after that.
        failedVisit: async (mode, serverTotal) => { const answered = new Promise(resolve => { credited = resolve; }); failure = mode; await page.goto(base + '/mole-hub/');
          if (mode === 'answer lost') await answered;
          await page.waitForFunction(n => String(localStorage.getItem('winlew.wallet.owner')).startsWith('member:') && (n === null || Number(localStorage.getItem('winlew.wallet')) === n), serverTotal); },
        notice: text => page.waitForFunction(t => { const el = document.getElementById('guestReviewNotice'); return t ? el.textContent.includes(t) && el.offsetParent !== null : el.offsetParent === null; }, text),
        visit: async shown => { const done = page.waitForResponse(r => r.url().includes('/api/rewards/reconcile') && r.status() === 200);
          await page.goto(base + '/mole-hub/'); await done;
          await page.waitForFunction(n => !localStorage.getItem('winlew.hub.guest.pending') && Number(localStorage.getItem('winlew.wallet')) === n, shown); },
        hang: async () => { const waiting = new Promise(resolve => { arrived = resolve; }); failure = 'hangs'; await page.goto(base + '/mole-hub/'); await waiting;
          await page.waitForFunction(() => String(localStorage.getItem('winlew.wallet.owner')).startsWith('member:')); } };
      try { await run(h); assert.deepEqual(errors, []); }
      catch (error) { failures.push(`${name}: ${String(error?.message || error).slice(0, 300)} | sent ${JSON.stringify(sent)}`); throw error; } finally { await context.close(); }
    });
  }

  const saved = n => `Your guest balance of ${n} WinLEW has been saved for review. It is not available for withdrawal until it can be verified.`;

  for (const mode of ['never arrives', 'refused']) await scenario(`request ${mode}: kept, then saved once for review`, async h => {
    await h.seed(10); await h.failedVisit(mode, 0); await h.notice('It is kept in this browser');
    assert.deepEqual(await claims(h.userId), []); assert.equal((await h.held()).total, 10);
    await h.visit(0); await h.notice(saved(10)); await h.visit(0); await h.notice(saved(10));
    assert.deepEqual(h.sent, [10, 10, 0]); assert.deepEqual(await claims(h.userId), [10]);
    assert.equal(await h.total(h.session), 0); assert.equal(await payable(h.userId), 0);
  });

  await scenario('answer lost after the server saved it: the repeat adds nothing', async h => {
    await h.seed(10, 'guest'); await h.failedVisit('answer lost', null);
    assert.deepEqual(await claims(h.userId), [10]);
    await h.visit(0); assert.deepEqual(h.sent, [10, 10]); assert.deepEqual(await claims(h.userId), [10]);
  });

  await scenario('reload while the request is still open', async h => {
    await h.seed(10); await h.hang(); await h.visit(0);
    assert.deepEqual(h.sent, [10, 10]); assert.deepEqual(await claims(h.userId), [10]);
  });

  await scenario('two tabs recovering together save one claim', async h => {
    await h.seed(10); await h.failedVisit('never arrives', 0);
    const second = await h.context.newPage();
    await Promise.all([h.visit(0), second.goto(gateway.base + '/mole-hub/')]);
    await second.waitForFunction(t => document.getElementById('guestReviewNotice').textContent.includes(t), saved(10));
    assert.deepEqual(await claims(h.userId), [10]); assert.equal(await h.total(h.session), 0);
  });

  await scenario('recorded guest rounds are credited at once, only the rest is reviewed', async h => {
    const round = await request('/api/rewards/claim', { guestId: h.guest, game: 'diglew', roundKey: 'guest-round', baseReward: 20, multiplier: 1 });
    assert.equal(round.status, 200); const recorded = round.data.payout; assert.ok(recorded > 0);
    const guestTotal = async () => Number((await request('/api/rewards/history?guest=' + h.guest)).data.summary.totalPayout || 0);
    await h.seed(recorded + 10, 'guest'); await h.failedVisit('never arrives', 0);
    assert.equal(await guestTotal(), recorded, 'untouched by the failure');
    await h.visit(recorded); await h.notice(saved(10));
    assert.equal(await h.total(h.session), recorded); assert.equal(await payable(h.userId), recorded); assert.equal(await guestTotal(), 0);
  });

  await scenario('another account gets no second claim and is told why', async h => {
    await h.seed(10); await h.failedVisit('answer lost', null);
    const other = createSession(h.userId + '9', 3600);
    const done = h.page.waitForResponse(r => r.url().includes('/api/rewards/reconcile') && r.status() === 200);
    await h.page.goto(base + '/mole-hub/?session=' + other + '&app=mole'); await done;
    await h.notice('already saved for review under another account');
    assert.deepEqual(h.sent, [10, 'held 10']); assert.deepEqual(await claims(h.userId + '9'), []); assert.equal(await h.total(other), 0);
    assert.deepEqual(await claims(h.userId), [10]); assert.equal(await h.held(), null);
  });

  await scenario('session ended before the retry: a new sign-in saves it', async h => {
    await h.seed(10); await h.failedVisit('never arrives', 0); revokeSession(h.session);
    await h.page.goto(base + '/mole-hub/'); await h.page.waitForFunction(() => !localStorage.getItem('winlew.verify.session'));
    const again = createSession(h.userId, 3600);
    const done = h.page.waitForResponse(r => r.url().includes('/api/rewards/reconcile') && r.status() === 200);
    await h.page.goto(base + '/mole-hub/?session=' + again + '&app=mole'); await done; await h.notice(saved(10));
    assert.equal(h.sent.at(-1), 'held 10'); assert.deepEqual(await claims(h.userId), [10]); assert.equal(await h.total(again), 0);
  });

  await scenario('profile page: under review, then refused, then released', async h => {
    await h.seed(10); await h.visit(0);
    const id = rewards.guestReviewId((await rewards.listGuestReviewRows(h.userId))[0]);
    const decide = (decision, amount) => rewards.decideGuestReview({ id, decision, amount, by: '900000000000000999', note: 'Synthetic evidence for this test.' });
    const profile = async (pending, text) => { await h.page.goto(base + '/verify/profile.html'); await h.page.waitForFunction(([n, t]) =>
      document.getElementById('pendingPayout')?.textContent === n && document.getElementById('guestReviewNote').textContent.includes(t) && document.getElementById('guestReviewNote').hidden === !t, [pending, text]); };
    await profile('0', saved(10));
    assert.equal((await decide('refuse')).ok, true); await profile('0', 'could not be verified and was not added');
    assert.equal((await decide('hold')).ok, true); assert.equal((await decide('release', 10)).ok, true);
    await profile('10', ''); assert.equal(await payable(h.userId), 10);
    await h.visit(10); await h.notice('');
  });

  await scenario('the reward route takes no browser-made claim', async h => {
    const answer = await request('/api/rewards/claim', { session: h.session, game: 'migration', roundKey: 'x', baseReward: 5, multiplier: 1 }, h.session);
    assert.equal(answer.status, 400); assert.deepEqual(await claims(h.userId), []);
  });
});
