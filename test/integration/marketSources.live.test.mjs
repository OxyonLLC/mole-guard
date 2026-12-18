// LIVE integration test (OA-045). Skipped unless WINLEW_MARKET_LIVE=1 is set on purpose.
//
// The rest of the suite reads synthetic fixtures (test/fixtures/market-prices.json). This test checks the
// real APIs still carry the fields src/mole/web.js parses, so the fixtures cannot drift from reality
// unnoticed. It sends read-only, unauthenticated GETs to three public market APIs and nothing else:
//
//   WINLEW_MARKET_LIVE=1 WINLEW_MINT=<mint> node --test test/integration/marketSources.live.test.mjs
//
// Never enable it in CI by default: it depends on third-party uptime and rate limits.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const live = process.env.WINLEW_MARKET_LIVE === '1';
const mint = process.env.WINLEW_MINT;
const skip = !live ? 'live market test: set WINLEW_MARKET_LIVE=1 to run it' : (!mint ? 'WINLEW_MINT is required' : false);
const fixtures = JSON.parse(readFileSync(new URL('../fixtures/market-prices.json', import.meta.url), 'utf8'));
const pools = Object.keys(fixtures.geckoterminal);

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } });
  assert.equal(res.ok, true, `${url} -> HTTP ${res.status}`);
  return res.json();
}

describe('live market sources still match the fixture fields', { skip }, () => {
  test('GeckoTerminal pools carry base_token_price_usd and the optional figures', async () => {
    for (const pool of pools) {
      const attrs = (await getJson(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}`))?.data?.attributes;
      assert.ok(attrs, `${pool}: data.attributes`);
      for (const key of ['base_token_price_usd', 'fdv_usd', 'volume_usd', 'reserve_in_usd', 'price_change_percentage']) {
        assert.ok(key in attrs, `${pool}: ${key}`);
      }
    }
  });

  test('DexScreener lists pairs with pairAddress and priceUsd', async () => {
    const data = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${mint}`);
    // DexScreener is known to return {pairs:null} intermittently (see web.js); that is a source outage, not drift.
    if (data.pairs === null) return;
    assert.ok(Array.isArray(data.pairs));
    for (const pair of data.pairs) assert.ok('pairAddress' in pair && 'priceUsd' in pair);
  });

  test('pump.fun coin carries total_supply, usd_market_cap and updated_at', async () => {
    const data = await getJson(`https://frontend-api-v3.pump.fun/coins/${mint}`);
    for (const key of ['total_supply', 'usd_market_cap', 'updated_at']) assert.ok(key in data, key);
  });
});
