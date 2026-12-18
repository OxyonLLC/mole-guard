import { test } from "node:test";
import assert from "node:assert/strict";
import { readConfig, parseSummary, decide, runOnce } from "../../src/scripts/hodl-auto.js";

const cfg = (over = {}) => ({ ...readConfig({}), ...over });
const plan = (over = {}) => ({ outcome: "planned", epochId: "E1", week: 6, transfers: 4, total: 9000, pending: 1, confirmed: 0, totalChunks: 1, unresolved: 0, ...over });

test("defaults: dry-run, Tuesday 09:00 Denver, capped; unknown mode is OFF", () => {
  const c = readConfig({});
  assert.equal(c.mode, "dry-run"); assert.equal(c.cron, "0 0 9 * * 2"); assert.equal(c.timezone, "America/Denver");
  assert.equal(c.maxTotal, 25000);
  assert.equal(readConfig({ HODL_AUTO_MODE: "yes" }).mode, "off");
  assert.equal(readConfig({ HODL_AUTO_MODE: " LIVE " }).mode, "live");
});

test("parseSummary reads the last HODL_SUMMARY line only", () => {
  assert.deepEqual(parseSummary("noise\nHODL_SUMMARY {\"outcome\":\"planned\"}\n"), { outcome: "planned" });
  assert.equal(parseSummary("HODL_SUMMARY {broken"), null);
  assert.equal(parseSummary(""), null);
});

test("decide: only a clean plan under the caps may be sent", () => {
  const c = cfg();
  assert.equal(decide(plan(), c).ok, true);
  assert.equal(decide(null, c).reason, "no_summary");
  assert.equal(decide(plan({ outcome: "refused", reason: "active_days_unreadable" }), c).reason, "active_days_unreadable");
  assert.equal(decide(plan({ unresolved: 1 }), c).reason, "unresolved_chunks");
  assert.equal(decide(plan({ total: 25001 }), c).reason, "over_max_total");
  assert.equal(decide(plan({ transfers: 201 }), c).reason, "over_max_transfers");
  assert.equal(decide(plan({ total: "NaN" }), c).ok, false, "an unreadable total is never sent");
  const done = decide(plan({ pending: 0, confirmed: 1 }), c);
  assert.equal(done.ok, false); assert.equal(done.quiet, true); assert.equal(done.alreadyPaid, true);
  assert.equal(decide({ outcome: "skipped", reason: "not_payout_day" }, c).quiet, true);
});

test("dry-run mode never calls --apply and posts the plan", async () => {
  const calls = [], posts = [];
  const r = await runOnce(cfg({ mode: "dry-run" }), { runPay: async (a) => { calls.push(a); return { summary: plan() }; }, post: (e) => posts.push(e) });
  assert.equal(r.stage, "planned"); assert.deepEqual(calls, [[]]);
  assert.equal(posts.length, 1); assert.match(posts[0].title, /planned \(dry run\): 9,000 WinLEW to 4/);
});

test("live mode: dry run first, then --apply; posts paid", async () => {
  const calls = [], posts = [];
  const r = await runOnce(cfg({ mode: "live" }), {
    runPay: async (a) => { calls.push(a); return { summary: a.includes("--apply") ? plan({ outcome: "paid", paidAmount: 9000, confirmed: 1, pending: 0 }) : plan() }; },
    post: (e) => posts.push(e),
  });
  assert.equal(r.stage, "paid"); assert.deepEqual(calls, [[], ["--apply"]]);
  assert.match(posts[0].title, /HODL payout sent: 9,000 WinLEW to 4/);
});

test("live mode refuses over the cap: never applies, posts the reason", async () => {
  const calls = [], posts = [];
  const r = await runOnce(cfg({ mode: "live", maxTotal: 5000 }), { runPay: async (a) => { calls.push(a); return { summary: plan() }; }, post: (e) => posts.push(e) });
  assert.equal(r.stage, "refused"); assert.deepEqual(calls, [[]]);
  assert.match(posts[0].title, /NOT sent automatically: over_max_total/);
});

test("off mode does nothing; a week already paid posts nothing", async () => {
  let called = false;
  assert.equal((await runOnce(cfg({ mode: "off" }), { runPay: async () => { called = true; } })).stage, "off");
  assert.equal(called, false);
  const posts = [];
  const r = await runOnce(cfg({ mode: "live" }), { runPay: async () => ({ summary: plan({ pending: 0, confirmed: 1 }) }), post: (e) => posts.push(e) });
  assert.equal(r.stage, "skipped"); assert.equal(posts.length, 0);
});

test("partial and failed runs are reported; a broken Discord post never throws", async () => {
  const posts = [];
  const r = await runOnce(cfg({ mode: "live" }), {
    runPay: async (a) => ({ summary: a.includes("--apply") ? plan({ outcome: "partial", paidAmount: 3000, confirmed: 1, totalChunks: 3, unresolved: 1 }) : plan() }),
    post: (e) => posts.push(e),
  });
  assert.equal(r.stage, "partial"); assert.match(posts[0].title, /incomplete: 3,000 of 9,000/);
  const r2 = await runOnce(cfg({ mode: "live" }), { runPay: async (a) => ({ summary: a.includes("--apply") ? null : plan() }), post: () => { throw new Error("discord down"); } });
  assert.equal(r2.stage, "error");
});
