// Every outbound market-price request (GeckoTerminal, DexScreener, pump.fun) goes through marketFetch().
//
// Production: it IS the global fetch; nothing changes.
// Tests: with WINLEW_MARKET_FIXTURES=1, committed synthetic responses answer instead. A test then never
// reaches the live internet and always sees the same prices (finding OA-045: starting the web server in a
// plain test used to send three live GETs per start). In fixture mode an unrecognised URL gets a 404 and
// never falls through to the network.
//
// The fixtures are read lazily, only in fixture mode, so a runtime without test/ is unaffected.
// test/integration/marketSources.live.test.mjs checks the real APIs still carry the fields the parsers
// read; it runs only when WINLEW_MARKET_LIVE=1 is set on purpose.
import { readFileSync } from "node:fs";

const FIXTURE_FILE = new URL("../../test/fixtures/market-prices.json", import.meta.url);
let fixtures;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export function fixtureResponse(url) {
  fixtures ??= JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
  const u = new URL(String(url));
  const gecko = u.hostname === "api.geckoterminal.com" && u.pathname.match(/^\/api\/v2\/networks\/solana\/pools\/([^/]+)$/);
  if (gecko) {
    const pool = fixtures.geckoterminal[gecko[1]];
    return pool ? json(pool) : json({ errors: [{ status: "404", title: "Not Found" }] }, 404);
  }
  // DexScreener and pump.fun are keyed by mint, which differs per environment (CI uses a placeholder), so
  // the fixture answers for any mint.
  if (u.hostname === "api.dexscreener.com" && /^\/latest\/dex\/tokens\/[^/]+$/.test(u.pathname)) return json(fixtures.dexscreener);
  if (u.hostname === "frontend-api-v3.pump.fun" && /^\/coins\/[^/]+$/.test(u.pathname)) return json(fixtures.pumpfun);
  return json({ error: "no_market_fixture", url: u.origin + u.pathname }, 404);
}

export function marketFetch(url, init) {
  if (process.env.WINLEW_MARKET_FIXTURES === "1") return Promise.resolve(fixtureResponse(url));
  return fetch(url, init);
}
