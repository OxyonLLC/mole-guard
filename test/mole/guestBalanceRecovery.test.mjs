// A guest balance must survive a failed reconcile request, and must never be credited twice.
// Runs the real wallet functions from app.js against a model of the server's reconcile rules
// (src/mole/web.js: gap = localTotal - recorded guest rounds, capped, one credit per account).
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
const keys = [...source.matchAll(/^const (WalletOwnerKey|HubGuestKey|HubReconciledKey|HubGuestPendingKey) = .*$/gm)].map(m => m[0]);
const code = [...keys, ...['save', 'load', 'walletOwner', 'isCurrentHubAuth', 'loadWallet', 'saveWallet', 'addWallet',
  'syncServerWallet', 'pendingGuestTotal', 'reconcileGuest'].map(cut)].join('\n');

function createServer({ guestRounds = 0 } = {}) {
  const accounts = new Map(); let open = guestRounds;
  const account = id => { if (!accounts.has(id)) accounts.set(id, { moved: 0, legacy: null, own: 0 }); return accounts.get(id); };
  const total = id => { const a = account(id); return a.moved + a.own + (a.legacy || 0); };
  return { account, total, guestRounds: () => open, requests: [], failures: [],
    reconcile(id, localTotal) {
      const a = account(id), recorded = open + a.moved; a.moved += open; open = 0;
      const gap = Math.max(0, Math.min(localTotal, 4500) - recorded);
      if (gap > 0 && a.legacy === null) a.legacy = gap;
      return { ok: true, total: total(id) };
    } };
}

function createPage(server, store, session, accountId = session) {
  const context = { console: { warn() {} }, Storage: { wallet: 'winlew.wallet' }, renderWalletDisplays() {},
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    getAuthContext: () => ({ session, app: 'mole' }),
    getServerWalletTotal: async () => (session ? server.total(accountId) : server.guestRounds()),
    hubApiFetch: async (url, options) => {
      const { localTotal } = JSON.parse(options.body); server.requests.push(localTotal);
      const failure = server.failures.shift();
      if (failure === 'never arrived') throw new Error('network');
      if (failure === 'refused') return { ok: false, data: { error: 'rate_limited' } };
      const data = server.reconcile(accountId, localTotal);
      if (failure === 'answer lost') throw new Error('network');
      return { ok: true, data };
    },
    readHubApiJson: async res => res.data };
  vm.createContext(context); vm.runInContext(code, context);
  return { visit: async () => { await context.reconcileGuest(); await context.syncServerWallet(); },
    sync: () => context.syncServerWallet(), win: amount => { server.account(accountId).own += amount; context.addWallet(amount); } };
}
const guestStore = (amount, owner) => ({ 'winlew.hub.guest': 'g1', 'winlew.wallet': String(amount), ...(owner ? { 'winlew.wallet.owner': owner } : {}) });
const shown = store => Number(store['winlew.wallet']);

for (const failure of ['never arrived', 'refused', 'answer lost']) {
  for (const owner of [undefined, 'guest']) {
    test(`guest balance survives a request that ${failure} (${owner || 'unlabelled'} cache)`, async () => {
      const server = createServer(), store = guestStore(10, owner); server.failures.push(failure);
      await createPage(server, store, 'A').visit();
      await createPage(server, store, 'A').visit();
      assert.deepEqual(server.requests, [10, 10]);
      assert.equal(server.total('A'), 10); assert.equal(shown(store), 10);
      await createPage(server, store, 'A').visit();
      assert.equal(server.total('A'), 10, 'credited once only'); assert.equal(server.requests[2], 0, 'cleared once confirmed');
    });
  }
}

test('recorded guest rounds are not counted twice on recovery', async () => {
  const server = createServer({ guestRounds: 6 }), store = guestStore(10, 'guest'); server.failures.push('never arrived');
  await createPage(server, store, 'A').visit(); await createPage(server, store, 'A').visit();
  assert.deepEqual([server.account('A').moved, server.account('A').legacy, server.total('A')], [6, 4, 10]);
});

test('rounds won by the member before the retry are not added to the guest balance', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('never arrived');
  const page = createPage(server, store, 'A'); await page.visit(); page.win(7); await page.sync();
  await createPage(server, store, 'A').visit();
  assert.equal(server.requests[1], 10); assert.equal(server.total('A'), 17); assert.equal(shown(store), 17);
});

test('an unconfirmed balance is never offered to another account', async () => {
  const server = createServer(), store = guestStore(10); server.failures.push('answer lost');
  await createPage(server, store, 'A').visit(); await createPage(server, store, 'B').visit();
  assert.equal(server.requests[1], 0); assert.equal(server.total('B'), 0); assert.equal(server.total('A'), 10);
});

test('an account that already had its one credit gets no second one', async () => {
  const server = createServer(); server.account('A').legacy = 3; const store = guestStore(10); server.failures.push('never arrived');
  await createPage(server, store, 'A').visit(); await createPage(server, store, 'A').visit();
  assert.equal(server.total('A'), 3);
});

test('a normal sign-in leaves nothing pending', async () => {
  const server = createServer(), store = guestStore(10);
  await createPage(server, store, 'A').visit();
  assert.equal(server.total('A'), 10); assert.equal(store['winlew.hub.guest.pending'], undefined);
});
