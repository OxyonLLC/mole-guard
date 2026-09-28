import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { parseSenderCredential } from './sender.js';
import { verifiedXl1Wallet } from './verified-wallet.js';

const address = '1'.repeat(40);
test('only native XL1 signature records are accepted for the authenticated identity', () => {
  const record = { discordUserId: '123', updatedAt: '2026-09-20T12:00:00Z',
    xl1: { mode: 'wallet-signature', source: 'xl1-wallet-signature', xl1Address: address } };
  assert.equal(verifiedXl1Wallet({ users: { '123': record } }, '123'), address);
  assert.equal(verifiedXl1Wallet({ users: { '123': record } }, '456'), null);
  assert.equal(verifiedXl1Wallet({ users: { '123': { ...record, discordUserId: '456' } } }, '123'), null);
  assert.equal(verifiedXl1Wallet({ users: { '123': { ...record, xl1: { ...record.xl1, source: 'discovery' } } } }, '123'), null);
  assert.equal(verifiedXl1Wallet({ users: { '123': { ...record, xl1: { ...record.xl1, xl1Address: 'typed address' } } } }, '123'), null);
});

test('sender assignment is parsed as data and never executed', () => {
  const phrase = Array(12).fill('test').join(' ');
  assert.equal(parseSenderCredential(`XL1_Sender="${phrase}"\n# address`), phrase);
  assert.throws(() => parseSenderCredential('XL1_Sender=process.env.SECRET'), /invalid/);
  assert.throws(() => parseSenderCredential('XL1_Sender="too short"'), /invalid/);
});

async function bridgeHarness(proxy = false, game = 'diglew') {
  const listeners = {};
  const elements = { 'reward-state': { textContent: '' }, 'game-name': {} };
  const requests = [];
  let sequence = 0;
  const win = { Response, location: { href: 'https://example.test/mole-hub/' },
    fetch: async (input, init) => {
      const url = new URL(input, win.location.href);
      const path = url.searchParams.get('path') || url.pathname;
      requests.push({ path, body: init?.body ? JSON.parse(init.body) : null });
      if (path.endsWith('/sessions')) return Response.json({ sessionId: `session-${++sequence}`, nonce: 'nonce' });
      if (path.endsWith('/complete')) return Response.json({ reward: { status: 'SIMULATED', actualXl1: '0.05' } });
      return Response.json({ ok: true });
    },
    WinLEWLaunchDebug: { startGameFromLaunchKey: async () => {} },
  };
  win.WinLEWAuth = { hubApiFetch: (path, init) => win.fetch(proxy ? `/verify/api-proxy.php?path=${encodeURIComponent(path)}` : path, init) };
  elements.game = { contentWindow: win, addEventListener: (name, fn) => { listeners[name] = fn; } };
  const script = await readFile(new URL('../public/xl1/arcade/play/reward-bridge.js', import.meta.url), 'utf8');
  vm.runInNewContext(script, { URL, URLSearchParams, setTimeout, location: { search: `?game=${game}` },
    document: { getElementById: id => elements[id] } });
  await listeners.load();
  const claim = (roundKey, claimGame = game) => win.WinLEWAuth.hubApiFetch('/api/rewards/claim', {
    method: 'POST', body: JSON.stringify({ game: claimGame, roundKey, meta: { score: 250 } }),
  });
  return { claim, requests, elements };
}

for (const proxy of [false, true]) test(`bridge isolates XL1 claims and deduplicates rounds (${proxy ? 'PHP proxy' : 'direct'})`, async () => {
  const h = await bridgeHarness(proxy);
  const [a, b] = await Promise.all([h.claim('round-1'), h.claim('round-1')]);
  assert.equal((await a.json()).xl1Reward.actualXl1, '0.05');
  assert.equal((await b.json()).xl1Reward.actualXl1, '0.05');
  assert.equal(h.requests.filter(r => r.path.endsWith('/complete')).length, 1);
  assert.equal(h.requests.some(r => r.path === '/api/rewards/claim'), false);
  await h.claim('round-2');
  const completions = h.requests.filter(r => r.path.endsWith('/complete'));
  assert.equal(completions.length, 2);
  assert.notEqual(completions[0].path, completions[1].path);
  await h.claim('wrong-game', 'pacmole');
  assert.equal(h.requests.filter(r => r.path.endsWith('/complete')).length, 2);
});

test('Grub Drop remains playable without creating rewards on either ledger', async () => {
  const h = await bridgeHarness(true, 'grubdrop');
  await h.claim('round-1');
  assert.equal(h.requests.length, 0);
});
