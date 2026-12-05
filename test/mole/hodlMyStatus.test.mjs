// /mole hodl: a private eligibility forecast for ONE person, from the production eligibility code.
// Offline: every dependency is injected; no chain, Mongo or Discord.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.MONGO_ENABLED = "false";
delete process.env.MONGO_URI;
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "hodl-me-"));

const { test, after } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const { myHodlStatus, formatMyHodlStatus } = await import("../../src/mole/hodlMyStatus.js");
const { DEFAULT_EPOCH_PARAMS } = await import("../../src/mole/hodlEpochs.js");

after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

const NOW = 1_800_000_000;
const epoch = { id: "E", ...DEFAULT_EPOCH_PARAMS, minHold: 1000, startMs: (NOW - 3 * 86400) * 1000, endMs: (NOW + 60 * 86400) * 1000 };
const ME = "100000000000000001";
const OTHER = "100000000000000002";
const WALLET = "MyWa11et1111111111111111111111111111111111";
const rec = (expires) => ({ wallet: WALLET, verified_at: NOW - 86400 * 80, verification_expires_at: expires, verified_wallets: { [WALLET]: { verified_at: NOW - 86400 * 80, expires_at: expires } } });

function run({ expires = NOW + 86400 * 30, units = "5000000000", profiles, activeDays = 3 } = {}) {
  const seen = [];
  return myHodlStatus({
    discordUserId: ME, epoch, nowSec: NOW,
    listProfiles: () => profiles ?? [{ discordUserId: ME, record: rec(expires) }, { discordUserId: OTHER, record: rec(NOW + 99999) }],
    getBalance: async (w) => { seen.push(w); return { units, decimals: 6 }; },
    getActiveDays: async () => ({ activeDays, days: [], errors: [] }),
  }).then((s) => ({ s, seen }));
}

test("qualifies: says so, with active days; nobody else's data is read", async () => {
  const { s, seen } = await run();
  assert.equal(s.qualified, true); assert.equal(s.activeDays, 3);
  assert.deepEqual(seen, [WALLET], "only the caller's wallet is read");
  const text = formatMyHodlStatus(s, { expiresAtSec: NOW + 86400 * 30, nowSec: NOW });
  assert.match(text, /qualify/); assert.match(text, /3\/7/);
  assert.ok(!text.includes(WALLET), "no wallet address in the reply");
});

test("expired verification: the reason and the fix, with the expiry date", async () => {
  const exp = NOW - 86400 * 2;
  const { s } = await run({ expires: exp });
  assert.equal(s.qualified, false); assert.ok(s.reasons.includes("verification_expired"));
  const text = formatMyHodlStatus(s, { expiresAtSec: exp, nowSec: NOW, verifyUrl: "https://x.test/verify/" });
  assert.match(text, /would not qualify/); assert.match(text, /expired/); assert.match(text, /https:\/\/x\.test\/verify\//);
});

test("below the minimum hold", async () => {
  const { s } = await run({ units: "500000000" }); // 500 WinLEW
  assert.ok(s.reasons.includes("below_min_hold"));
  assert.match(formatMyHodlStatus(s, { minHold: 1000 }), /less than the 1,000 WinLEW minimum/);
});

test("expiring soon while qualified: a private heads-up", async () => {
  const exp = NOW + 86400 * 5;
  const { s } = await run({ expires: exp });
  assert.equal(s.qualified, true);
  assert.match(formatMyHodlStatus(s, { expiresAtSec: exp, nowSec: NOW }), /expires in \*\*5 days\*\*/);
});

test("no linked profile and no active epoch", async () => {
  const { s } = await run({ profiles: [{ discordUserId: OTHER, record: rec(NOW + 9999) }] });
  assert.equal(s.linked, false);
  assert.match(formatMyHodlStatus(s), /no linked wallet/);
  assert.match(formatMyHodlStatus(await myHodlStatus({ discordUserId: ME, epoch: null })), /No HODL epoch/);
});

test("it is a forecast, and it says so", async () => {
  const { s } = await run();
  assert.match(formatMyHodlStatus(s), /forecast/);
});

test("/mole hodl is private and registered; !hodl me only points to it", () => {
  const cmds = fs.readFileSync(new URL("../../src/mole/commands.js", import.meta.url), "utf8");
  assert.match(cmds, /setName\("hodl"\)/);
  assert.match(cmds, /path: '\/mole hodl'/);
  const mbot = fs.readFileSync(new URL("../../src/mole/bot.js", import.meta.url), "utf8");
  assert.match(mbot, /deferReply\(\{ ephemeral: true \}\)/);
  const fbot = fs.readFileSync(new URL("../../src/faucet/bot.js", import.meta.url), "utf8");
  assert.match(fbot, /`\/mole hodl` checks privately/);
});
