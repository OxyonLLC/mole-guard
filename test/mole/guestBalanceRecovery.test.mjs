// A guest balance only the browser knows must survive a failed request and a new session,
// and must be shown as waiting for review, never as balance. Runs the real functions from
// app.js against a model of the server; the real rules are tested in guestBalanceReview.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../src/public/mole-hub/js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = name => {
  const start = new RegExp(`^(async )?function ${name}\\(`, 'm').exec(source)?.index;
  assert.notEqual(start, undefined, `${name} not found in app.js`);
  return source.slice(start, source.indexOf('\n}\n', start) + 3);
};
const keys = [...source.matchAll(/^const (WalletOwnerKey|HubGuestKey|HubReconciledKey|HubGuestPendingKey|GuestNotSavedText) = .*$/gm)].map(m => m[0]);
const code = [...keys, "let guestReviewExtra = '';", ...['save', 'load', 'walletOwner', 'isCurrentHubAuth', 'loadWallet', 'saveWallet', 'addWallet',
  'syncServerWallet', 'pendingGuest', 'renderGuestReviewNotice', 'reconcileGuest'].map(cut)].join('\n');

function createServer({ guestRounds = 0, reviews = true } = {}) {
  const accounts = new Map(); let open = guestRounds, claimedBy = null;
  const account = id => { if (!accounts.has(id)) accounts.set(id, { moved: 0, claim: null, own: 0 }); return accounts.get(id); };
  const total = id => account(id).moved + account(id).own;
  return { account, total, guestRounds: () => open, requests: [], failures: [],
    reconcile(id, { localTotal, heldTotal = 0 }) {
      const a = account(id), recorded = open + a.moved; a.moved += open; open = 0;
      if (!reviews) return { ok: true, total: total(id), migrationCredit: 0 }; // a server from before the review
      const known = Math.max(localTotal, heldTotal), gap = Math.max(0, known - recorded);
      let review = known > 0 ? { status: 'none', amount: 0, notSaved: 0 } : null;
      if (gap > 0 && claimedBy && claimedBy !== id) review = { status: 'other_account', amount: 0, notSaved: 0 };
      else if (gap > 0) { a.claim ??= gap; claimedBy = id; review = { status: 'pending', amount: a.claim, notSaved: Math.max(0, gap - a.claim) }; }
      return { ok: true, total: total(id), migrationCredit: 0, ...(review ? { review } : {}) };
    } };
}

function createPage(server, store, session, accountId = session) {
  const notice = { textContent: '', hidden: true, classList: { toggle: (_name, off) => { notice.hidden = off; } } };
  const context = { console: { warn() {} }, Storage: { wallet: 'winlew.wallet' }, renderWalletDisplays() {},
    document: { getElementById: id => (id === 'guestReviewNotice' ? notice : null) },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    getAuthContext: () => ({ session, app: 'mole' }),
    getServerWalletTotal: async () => {
      vm.runInContext(`renderGuestReviewNotice(${(session && server.account(accountId).claim) || 0}, guestReviewExtra)`, context);
      return session ? server.total(accountId) : server.guestRounds(); },
    hubApiFetch: async (url, options) => {
      const { localTotal, heldTotal } = JSON.parse(options.body); server.requests.push(heldTotal ? `held ${heldTotal}` : localTotal);
      const failure = server.failures.shift();
      if (failure === 'never arrived') throw new Error('network');
      if (failure === 'refused') return { ok: false, data: { error: 'rate_limited' } };
      const data = server.reconcile(accountId, { localTotal, heldTotal });
      if (failure === 'answer lost') throw new Error('network');
      return { ok: true, data };
    },
    readHubApiJson: async res => res.data };
  vm.createContext(context); vm.runInContext(code, context);
  return { notice, visit: async () => { await context.reconcileGuest(); await context.syncServerWallet(); return notice.textContent; },
    sync: () => context.syncServerWallet(), win: amount => { server.account(accountId).own += amount; context.addWallet(amount); } };
}
const guestStore = (amount, owner) => ({ 'winlew.hub.guest': 'g1', 'winlew.wallet': String(amount), ...(owner ? { 'winlew.wallet.owner': owner } : {}) });
const shown = store => Number(store['winlew.wallet']);
const held = store => JSON.parse(store['winlew.hub.guest.pending'] || 'null');

for (const failure of ['never arrived', 'refused', 'answer lost']) {
  for (const owner of [undefined, 'guest']) {
    test(`guest balance survives a request that ${failure} (${owner || 'unlabelled'} cache)`, async () => {
      const server = createServer(), store = guestStore(10, owner); server.failures.push(failure);
      assert.match(await createPage(server, store, 'A').visit(), /no confirmation .* kept in this browser/);
      assert.equal(held(store).total, 10);
      assert.match(await createPage(server, store, 'A').visit(), /^Your guest balance of 10 WinLEW has been saved for review\. It is not available for withdrawal until it can be verified\.$/);
      assert.deepEqual(server.requests, [10, 10]);
      assert.equal(server.account('A').claim, 10); assert.equal(server.total('A'), 0); assert.equal(shown(store), 0, 'never shown as balance');
      assert.equal(held(store), null);
      await createPage(server, store, 'A').visit();
      assert.equal(server.requests[2], 0, 'cleared once confirmed');
    });
  }
}

test('recorded guest rounds become balance, only the rest waits for review', async () => {
  const server = createServer({ guestRounds: 6 }), store = guestStore(10, 'guest'); server.failures.push('never arrived');
  await createPage(server, store, 'A').visit(); const text = await createPage(server, store, 'A').visit();
  assert.deepEqual([server.account('A').moved, server.account('A').claim, server.total('A'), shown(store)], [6, 4, 6, 6]);
  assert.match(text, /balance of 4 WinLEW/);
});

test('rounds won by the member before the retry are not added to the guest balance', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('never arrived');
  const page = createPage(server, store, 'A'); await page.visit(); page.win(7); await page.sync();
  await createPage(server, store, 'A').visit();
  assert.equal(server.requests[1], 10); assert.equal(server.account('A').claim, 10); assert.equal(shown(store), 7);
});

test('a new session of the same account saves the kept balance', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('never arrived');
  await createPage(server, store, 's1', 'A').visit(); const text = await createPage(server, store, 's2', 'A').visit();
  assert.deepEqual(server.requests, [10, 'held 10']); assert.equal(server.account('A').claim, 10);
  assert.equal(held(store), null); assert.match(text, /10 WinLEW has been saved for review/);
});

test('account switch: no second claim for the same guest', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('answer lost');
  await createPage(server, store, 'A').visit(); const text = await createPage(server, store, 'B').visit();
  assert.equal(server.account('B').claim, null); assert.equal(server.total('B'), 0); assert.equal(server.account('A').claim, 10);
  assert.match(text, /already saved for review under another account/); assert.equal(held(store), null);
});

test('a server without the review never sees a held balance as its own, and the browser keeps it', async () => {
  const server = createServer({ reviews: false }), store = guestStore(10); server.failures.push('never arrived');
  await createPage(server, store, 'A').visit(); await createPage(server, store, 'B').visit();
  assert.deepEqual(server.requests, [10, 'held 10']); assert.equal(held(store).total, 10); assert.equal(held(store).owner, 'member:mole:A');
});

test('a new guest balance joining a kept one is not lost when the request fails again', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('never arrived', 'never arrived');
  await createPage(server, store, 's1', 'A').visit();
  Object.assign(store, { 'winlew.wallet': '25', 'winlew.wallet.owner': 'guest' });
  await createPage(server, store, 's2', 'A').visit(); assert.equal(held(store).total, 25);
  await createPage(server, store, 's2', 'A').visit(); assert.equal(server.account('A').claim, 25);
});

test('an account with a claim on file is told that more cannot be saved', async () => {
  const server = createServer(); server.account('A').claim = 3; const store = guestStore(10);
  const text = await createPage(server, store, 'A').visit();
  assert.match(text, /balance of 3 WinLEW has been saved.*Only one guest balance per account.*7 WinLEW from this browser was not added/); assert.equal(server.account('A').claim, 3);
});

test('a player without a guest balance sees no notice', async () => {
  const server = createServer(), store = guestStore(0); const page = createPage(server, store, 'A');
  assert.equal(await page.visit(), ''); assert.equal(page.notice.hidden, true); assert.equal(held(store), null);
});
