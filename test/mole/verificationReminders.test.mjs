// Opt-in private reminders: off by default, at most once each, stoppable, never repeated, off at deploy.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.MONGO_ENABLED = "false";
delete process.env.MONGO_URI;
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "reminders-"));

const { test, after, beforeEach } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const R = await import("../../src/mole/verificationReminders.js");
const { writeJson } = await import("../../src/mole/storage.js");

after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));
beforeEach(() => writeJson("verification_reminder_prefs.json", {}));

const DAY = 86400;
const SAT = Date.parse("2026-12-05T18:00:00Z") / 1000; // Saturday in Denver
const MON = Date.parse("2026-12-07T18:00:00Z") / 1000; // Monday 11:00 in Denver
const A = "100000000000000001";
const URL_ = "https://x.test/verify/";
const plan = (people, nowSec, forecast) => R.planReminders({ prefs: R.readPrefs(), people, nowSec, verifyUrl: URL_, forecast });

test("off by default: nobody is reminded without opting in", async () => {
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT + 3 * DAY }], SAT), []);
  assert.equal(R.getOptIn(A), false);
});

test("7 days before expiry: one reminder, never twice for the same cycle", async () => {
  R.setOptIn(A, true);
  const p1 = await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT);
  assert.equal(p1.length, 1); assert.match(p1[0].text, /expires in 5 days/); assert.match(p1[0].key, /^pre7:/);
  await R.runReminders({ plan: p1, send: async () => true });
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT + DAY), []);
});

test("not earlier than 7 days", async () => {
  R.setOptIn(A, true);
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT + 10 * DAY }], SAT), []);
});

test("at expiry: one reminder within 7 days after, then never again", async () => {
  R.setOptIn(A, true);
  const exp = SAT - DAY;
  const p = await plan([{ discordUserId: A, expiresAtSec: exp }], SAT);
  assert.equal(p.length, 1); assert.match(p[0].text, /expired on/);
  await R.runReminders({ plan: p, send: async () => true });
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: exp }], SAT + DAY), []);
  assert.deepEqual(await plan([{ discordUserId: "2", expiresAtSec: SAT - 30 * DAY }], SAT), [], "old expiries are not chased");
});

test("a new verification cycle can be reminded again (different expiry)", async () => {
  R.setOptIn(A, true);
  await R.runReminders({ plan: await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT), send: async () => true });
  const next = SAT + 96 * DAY;
  assert.equal((await plan([{ discordUserId: A, expiresAtSec: next }], next - 3 * DAY)).length, 1);
});

test("Monday note only if the forecast says not qualified, once per Monday", async () => {
  R.setOptIn(A, true);
  const far = MON + 60 * DAY;
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: far }], MON, async () => ({ qualified: true })), []);
  const p = await plan([{ discordUserId: A, expiresAtSec: far }], MON, async () => ({ qualified: false, reasons: ["below_min_hold"] }));
  assert.equal(p.length, 1); assert.match(p[0].text, /\/mole hodl/); assert.equal(p[0].key, "monday:2026-12-07");
  await R.runReminders({ plan: p, send: async () => true });
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: far }], MON + 3600, async () => ({ qualified: false })), []);
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: far }], SAT, async () => ({ qualified: false })), [], "only on Monday");
});

test("at most one DM per person per run", async () => {
  R.setOptIn(A, true);
  const p = await plan([{ discordUserId: A, expiresAtSec: MON + 2 * DAY }], MON, async () => ({ qualified: false }));
  assert.equal(p.length, 1);
});

test("opting out stops everything; opting back in does not resend what was sent", async () => {
  R.setOptIn(A, true);
  await R.runReminders({ plan: await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT), send: async () => true });
  R.setOptIn(A, false);
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT - DAY }], SAT), []);
  R.setOptIn(A, true);
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT + DAY), []);
});

test("closed DMs: recorded as not delivered and never retried", async () => {
  R.setOptIn(A, true);
  const p = await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT);
  const res = await R.runReminders({ plan: p, send: async () => { throw new Error("Cannot send messages to this user"); } });
  assert.equal(res[0].delivered, false);
  assert.deepEqual(await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT + 3600), []);
});

test("texts carry no wallet address", async () => {
  R.setOptIn(A, true);
  const p = await plan([{ discordUserId: A, expiresAtSec: SAT + 5 * DAY }], SAT);
  assert.ok(!/[1-9A-HJ-NP-Za-km-z]{32,44}/.test(p[0].text));
});

test("sending is off unless VERIFICATION_REMINDERS_ENABLED=true, and the bot checks it before scheduling", () => {
  assert.equal(R.remindersEnabled({}), false);
  assert.equal(R.remindersEnabled({ VERIFICATION_REMINDERS_ENABLED: "false" }), false);
  assert.equal(R.remindersEnabled({ VERIFICATION_REMINDERS_ENABLED: "true" }), true);
  const bot = fs.readFileSync(new URL("../../src/mole/bot.js", import.meta.url), "utf8");
  const fn = bot.slice(bot.indexOf("async function startVerificationReminders"));
  assert.ok(fn.indexOf("if (!R.remindersEnabled())") < fn.indexOf("setInterval("));
});
