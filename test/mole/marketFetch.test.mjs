// OA-045: tests read market prices from committed synthetic fixtures, never the live APIs.
// The real server is started with every non-loopback fetch trapped, so a live request fails the test.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const scratchDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-fetch-test-'));
process.env.DATA_DIR = scratchDataDir;
process.env.MONGO_ENABLED = 'false';
delete process.env.MONGO_URI;
process.env.PUBLIC_HOST = '127.0.0.1';
const PORT = 8883;
process.env.PUBLIC_PORT = String(PORT);
process.env.PORT = String(PORT);
process.env.WINLEW_MARKET_FIXTURES = '1';

// Installed before web.js loads: any request that is not to this test's own server is recorded and refused.
const external = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  const u = new URL(String(url instanceof Request ? url.url : url));
  if (u.hostname === '127.0.0.1') return realFetch(url, init);
  external.push(u.hostname);
  return Promise.reject(new Error(`live request in a test: ${u.hostname}`));
};

import 'dotenv/config';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { marketFetch, fixtureResponse } from '../../src/mole/marketFetch.js';

const BASE = `http://127.0.0.1:${PORT}`;

before(async () => {
  const web = await import('../../src/mole/web.js');
  await web.startWeb();
  await new Promise((r) => setTimeout(r, 400));
});

after(() => {
  fs.rmSync(scratchDataDir, { recursive: true, force: true });
  // startWeb()'s listening server keeps the event loop alive (see modulesRoutes.test.mjs).
  setImmediate(() => process.exit(0));
});

describe('market prices in tests (OA-045)', () => {
  test('/api/price/status serves the fixture price for each market, from the first source', async () => {
    for (const [market, price] of [['primary', 0.000123], ['raydium', 0.000122], ['historical', 0.000121]]) {
      const res = await realFetch(`${BASE}/api/price/status?market=${market}`);
      assert.equal(res.status, 200, market);
      const body = await res.json();
      const snapshot = body.data ?? body;
      assert.equal(snapshot.source, 'geckoterminal', market);
      assert.equal(snapshot.priceUsd, price, market);
    }
  });

  test('starting the server and pricing every market made no live request', () => {
    assert.deepEqual(external, []);
  });

  test('fixture mode refuses unknown market URLs with a 404 instead of reaching the network', async () => {
    const res = await marketFetch('https://api.geckoterminal.com/api/v2/networks/solana/pools/UnknownPool');
    assert.equal(res.status, 404);
    assert.equal((await marketFetch('https://example.com/anything')).status, 404);
    assert.deepEqual(external, []);
  });

  test('the DexScreener and pump.fun fixtures answer for any mint and parse like the real fields', async () => {
    const dex = await fixtureResponse('https://api.dexscreener.com/latest/dex/tokens/AnyMint111').json();
    assert.ok(dex.pairs.some((p) => p.pairAddress === 'Hmif58VXfzzjHmWnX7dDcRh6MKwoz5cTw676HbvSgFtL' && Number(p.priceUsd) > 0));
    const pump = await fixtureResponse('https://frontend-api-v3.pump.fun/coins/AnyMint111').json();
    assert.ok(Number(pump.total_supply) > 0 && Number(pump.usd_market_cap) > 0);
  });

  test('outside fixture mode marketFetch is the plain global fetch', async () => {
    process.env.WINLEW_MARKET_FIXTURES = '0';
    try {
      await assert.rejects(marketFetch('https://api.geckoterminal.com/api/v2/networks/solana/pools/x'), /live request in a test/);
      assert.deepEqual(external, ['api.geckoterminal.com']);
    } finally {
      process.env.WINLEW_MARKET_FIXTURES = '1';
      external.length = 0;
    }
  });
});
