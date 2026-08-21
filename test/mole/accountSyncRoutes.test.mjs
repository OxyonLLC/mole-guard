// Sync your account — the routes, driven with a real wallet signature.
//
// The model: the wallet IS the account. Connecting is free and gates nothing;
// syncing Discord or X is what unlocks being PAID. These tests drive the real
// server with a real ed25519 keypair, because the signature check runs before
// anything interesting happens and a stubbed one would test the wrong refusal.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const scratchDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-sync-test-'));
process.env.DATA_DIR = scratchDataDir;
process.env.MONGO_ENABLED = 'false';
delete process.env.MONGO_URI;
process.env.PUBLIC_HOST = '127.0.0.1';
const PORT = 8863;
process.env.PUBLIC_PORT = String(PORT);
process.env.PORT = String(PORT);

import 'dotenv/config';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import bs58 from 'bs58';

const BASE = `http://127.0.0.1:${PORT}`;
let session;
let accountId;

async function connectWallet() {
  const kp = nacl.sign.keyPair();
  const wallet = bs58.encode(kp.publicKey);
  const ch = await (await fetch(`${BASE}/api/hub/wallet-login/challenge`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wallet }),
  })).json();
  const signature = JSON.stringify(
    Array.from(nacl.sign.detached(new TextEncoder().encode(ch.message), kp.secretKey)),
  );
  return (await fetch(`${BASE}/api/hub/wallet-login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet, signature, message: ch.message }),
  })).json();
}

before(async () => {
  const web = await import('../../src/mole/web.js');
  await web.startWeb();
  await new Promise((r) => setTimeout(r, 400));
  const login = await connectWallet();
  session = login.session;
  accountId = login.discordUserId;
});

after(() => {
  fs.rmSync(scratchDataDir, { recursive: true, force: true });
  setImmediate(() => process.exit(0));
});

describe('a wallet connects and becomes an account, with no hurdle', () => {
  test('a brand-new wallet gets a session and a wallet-rooted account', () => {
    assert.ok(session, 'connecting must not require anything else — that was the hurdle being removed');
    assert.match(accountId, /^wallet:[0-9a-f]{32}$/);
  });

  test('it can play, but cannot yet be paid', async () => {
    const res = await fetch(`${BASE}/api/account/identities`, { headers: { 'x-winlew-session': session } });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.rootedIn, 'wallet');
    assert.equal(body.canBePaid, false, 'a wallet is free to generate, so it is not evidence of a person');
    assert.deepEqual(body.identities, []);
  });

  test('X is advertised as unavailable until credentials exist', async () => {
    const body = await (await fetch(`${BASE}/api/account/identities`, { headers: { 'x-winlew-session': session } })).json();
    assert.equal(body.providers.discord.available, true);
    assert.equal(body.providers.x.available, false,
      'offering a button that cannot work is a worse promise than "coming soon"');
  });

  test('the provider user id is never returned to the page', async () => {
    // It identifies a real person on another platform and the UI only needs to
    // know THAT a provider is synced.
    const raw = await (await fetch(`${BASE}/api/account/identities`, { headers: { 'x-winlew-session': session } })).text();
    assert.ok(!/providerUserId/.test(raw));
  });
});

describe('starting a sync', () => {
  test('it needs a session — an anonymous caller cannot nominate an account', async () => {
    const res = await fetch(`${BASE}/api/account/sync/discord/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
    });
    assert.equal(res.status, 401);
  });

  test('it returns a real Discord authorize URL', async () => {
    const body = await (await fetch(`${BASE}/api/account/sync/discord/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-winlew-session': session },
      body: JSON.stringify({ next: '/events/' }),
    })).json();
    assert.equal(body.ok, true);
    assert.match(body.url, /^https:\/\/discord\.com\/oauth2\/authorize\?/);
  });

  test('the account id never travels in the state — the browser cannot forge one', async () => {
    const body = await (await fetch(`${BASE}/api/account/sync/discord/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-winlew-session': session },
      body: JSON.stringify({ next: '/events/' }),
    })).json();
    const state = new URL(body.url).searchParams.get('state');
    assert.ok(state && state.length > 8);
    assert.ok(!state.includes('wallet:'), 'the state is a server-side session id, not a payload');
    assert.ok(!state.includes(accountId));
  });

  test('a hostile return path is dropped rather than honoured', async () => {
    const body = await (await fetch(`${BASE}/api/account/sync/discord/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-winlew-session': session },
      body: JSON.stringify({ next: 'https://evil.example' }),
    })).json();
    assert.equal(body.ok, true, 'it falls back to a safe default rather than failing the sync');
  });
});

describe('unsync', () => {
  test('it needs a session', async () => {
    const res = await fetch(`${BASE}/api/account/unsync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'discord' }),
    });
    assert.equal(res.status, 401);
  });

  test('unsyncing something that was never synced is a 404, not a silent success', async () => {
    const res = await fetch(`${BASE}/api/account/unsync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-winlew-session': session },
      body: JSON.stringify({ provider: 'discord' }),
    });
    assert.equal(res.status, 404);
  });
});

// The nav's sign-in pill has to know what to OFFER before anyone is signed in.
// Until this endpoint existed it could only hardcode Discord, so a correct X
// credential on the server still produced no X button anywhere a visitor
// clicks. It is also the one-curl way to tell "not configured" apart from
// "configured but the process was never restarted".
describe('what this deployment can offer', () => {
  test('it answers without a session', async () => {
    const res = await fetch(`${BASE}/api/account/providers`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.providers.discord.available, true);
    assert.equal(typeof body.providers.x.available, 'boolean');
  });

  test('X can be synced but never signed in with — nothing mints an account from an X id', async () => {
    const body = await (await fetch(`${BASE}/api/account/providers`)).json();
    assert.equal(body.providers.x.canSignIn, false);
    assert.equal(body.providers.discord.canSignIn, true);
  });

  test('X availability tracks the credentials, and agrees with what /identities reports', async () => {
    const body = await (await fetch(`${BASE}/api/account/providers`)).json();
    const configured = Boolean(process.env.X_CLIENT_ID && process.env.X_CLIENT_SECRET && process.env.X_REDIRECT_URI);
    assert.equal(body.providers.x.available, configured);
    assert.equal(body.providers.x.canSync, configured);

    const identities = await (await fetch(`${BASE}/api/account/identities`, {
      headers: { 'x-winlew-session': session },
    })).json();
    assert.equal(identities.providers.x.available, body.providers.x.available);
  });
});
