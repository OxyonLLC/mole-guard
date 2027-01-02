// A guest balance only the browser knows is a claim, not a reward. Every rule runs twice:
// on the local file store and on the MongoDB code path. In the plain suite that path runs
// against an in-memory collection that copies the operators used here. In CI's MongoDB job
// (RUN_MONGO_INTEGRATION_TESTS=1) the same rules run against a real server on this machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test, mock } from "node:test";
import assert from "node:assert/strict";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "guest-balance-review-"));
const REAL = process.env.RUN_MONGO_INTEGRATION_TESTS === "1" ? String(process.env.MONGO_URI || "") : "";
if (REAL) { assert.match(REAL, /^mongodb:\/\/127\.0\.0\.1:\d+\//, "only a server on this machine"); process.env.MONGO_DATABASE = `guest_review_test_${Date.now()}_${process.pid}`; }
process.env.MONGO_ENABLED = "false"; process.env.MONGO_URI = "";
for (const name of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "WINLEW_MINT"]) process.env[name] ||= "synthetic";
process.env.DISCORD_REDIRECT_URI ||= "http://127.0.0.1/synthetic";

const { MongoClient } = await import("mongodb");
const collections = new Map();
if (!REAL) mock.method(MongoClient.prototype, "connect", async () => ({ db: () => ({ collection: (name) => {
  if (!collections.has(name)) collections.set(name, memoryCollection());
  return collections.get(name);
} }) }));
const rewards = await import("../../src/mole/rewardHistory.js");
const { getMongoDb, closeMongo } = await import("../../src/lib/mongo.js");
const withMongo = async (fn) => {
  process.env.MONGO_ENABLED = "true"; process.env.MONGO_URI = REAL || "mongodb://127.0.0.1:1/never-contacted";
  try { return await fn(); } finally { process.env.MONGO_ENABLED = "false"; process.env.MONGO_URI = ""; }
};
if (REAL) after(() => withMongo(async () => { const db = await getMongoDb(); assert.match(db.databaseName, /^guest_review_test_/); await db.dropDatabase(); await closeMongo(); }));
const accounts = await import("../../src/mole/userAccounts.js");
const { mergeAccountsWithRewardGuard } = await import("../../src/mole/accountMerge.js");
const { buildPayoutPlan, rowKey } = await import("../../src/games/payoutPlanner.js");
const { makeActiveDaysReader } = await import("../../src/mole/hodlActiveDays.js");
const { runGuestReviewCommand } = await import("../../src/mole/guestReviewCommand.js");

function memoryCollection() {
  const rows = [];
  const at = (row, field) => field.split(".").reduce((value, key) => value?.[key], row);
  const one = (value, rule) => {
    if (rule === null) return value === undefined || value === null;
    if (typeof rule !== "object") return value === rule;
    return Object.entries(rule).every(([op, arg]) => {
      if (op === "$ne") return !one(value, arg);
      if (op === "$in") return arg.some((item) => one(value, item));
      if (op === "$nin") return !arg.some((item) => one(value, item));
      if (op === "$gte") return value >= arg;
      throw new Error(`operator ${op} is not copied`);
    });
  };
  const matches = (row, filter) => Object.entries(filter).every(([field, rule]) => {
    if (field === "$or") return rule.some((part) => matches(row, part));
    if (field === "$nor") return !rule.some((part) => matches(row, part));
    return one(at(row, field), rule);
  });
  const change = (row, { $set = {}, $unset = {} }) => { Object.assign(row, structuredClone($set)); for (const key of Object.keys($unset)) delete row[key]; };
  const cursor = (list) => ({ sort: () => cursor([...list].sort((a, b) => String(b.claimedAt).localeCompare(a.claimedAt))),
    limit: (n) => cursor(list.slice(0, n)), project: () => cursor(list), toArray: async () => structuredClone(list) });
  return { rows, createIndex: async () => "ok",
    find: (filter) => cursor(rows.filter((row) => matches(row, filter))),
    findOne: async (filter) => structuredClone(rows.find((row) => matches(row, filter)) ?? null),
    updateOne: async (filter, update, { upsert } = {}) => {
      const row = rows.find((item) => matches(item, filter));
      if (!row && upsert) { rows.push(structuredClone(update.$setOnInsert)); return { upsertedCount: 1, modifiedCount: 0 }; }
      if (row) change(row, update);
      return { upsertedCount: 0, modifiedCount: row ? 1 : 0 };
    },
    updateMany: async (filter, update) => { const hit = rows.filter((row) => matches(row, filter)); for (const row of hit) change(row, update); return { modifiedCount: hit.length }; } };
}

const REVIEWER = "900000000000000999", NOTE = "Server log of 2026-10-20 shows these rounds.";
let counter = 0;
const person = () => String(900000000000100000n + BigInt(++counter));
const claim = (discordUserId, guest, amount, gap = amount) => rewards.recordGuestReviewClaim({ discordUserId, guest, amount, gap, meta: { localTotal: gap, guestServerTotal: 0 } });
const round = (discordUserId, payout, roundKey = `r${++counter}`) => rewards.recordRewardClaim({ discordUserId, game: "diglew", roundKey, baseReward: payout, payout });
const reviewRow = async (id) => (await rewards.listGuestReviewRows(id))[0];
const idOf = async (id) => rewards.guestReviewId(await reviewRow(id));
const decide = async (who, decision, extra = {}) => rewards.decideGuestReview({ id: await idOf(who), decision, note: NOTE, by: REVIEWER, ...extra });
const payable = async (who) => (await rewards.listUnpaidClaims()).filter((row) => row.discordUserId === who).reduce((sum, row) => sum + row.payout, 0);
const summary = (who) => rewards.getRewardSummary(who);

for (const store of ["file", "mongo"]) describe(`guest balance review, ${store === "mongo" && REAL ? "real mongo" : store} store`, { concurrency: false }, () => {
  const run = (name, fn) => test(name, () => (store === "mongo" ? withMongo(fn) : fn()));

  run("recorded guest rounds move to the account, count and are payable, without a review", async () => {
    const who = person(), guest = `rec-${who}`;
    await round(`guest:${guest}`, 300); await round(`guest:${guest}`, 200);
    assert.equal((await rewards.reassignClaims(`guest:${guest}`, who)).moved, 2);
    assert.equal((await rewards.reassignClaims(`guest:${guest}`, who)).moved, 0);
    assert.equal(await payable(who), 500);
    const s = await summary(who);
    assert.deepEqual([s.totalPayout, s.pendingPayout, s.guestReview.pendingPayout], [500, 500, 0]);
    assert.equal((await rewards.listRecordedGuestRounds(guest)).length, 2);
  });

  run("a browser-only claim counts nowhere: payout, totals, history, limits, activity, leaderboard", async () => {
    const who = person();
    assert.deepEqual(await claim(who, `g-${who}`, 2000), { created: true, status: "pending", amount: 2000, notSaved: 0 });
    await round(who, 1600);
    const s = await summary(who);
    assert.deepEqual([s.totalPayout, s.pendingPayout, s.totalClaims, s.guestReview.pendingPayout], [1600, 1600, 1, 2000]);
    assert.equal(await payable(who), 1600);
    assert.deepEqual((await rewards.listRewardClaims(who, 50)).map((r) => r.game), ["diglew"]);
    assert.deepEqual(await rewards.getRecentClaimStats(who), { dailyPayout: 1600, hourlyClaims: 1 });
    assert.deepEqual(await rewards.getGameLeaderboard({ game: "migration" }), []);
    const plan = buildPayoutPlan((await rewards.listUnpaidClaims()).filter((r) => r.discordUserId === who), () => "wallet", { minPayout: 1500, isBlocked: () => null });
    assert.equal(plan.totalToPay, 1600);
    const only = person(); await claim(only, `g-${only}`, 50);
    const days = makeActiveDaysReader({ snapshotAtMs: Date.now() + 2 * 86400000, readGameClaims: (id) => rewards.listRewardClaims(id, 200) });
    assert.equal((await days(only)).activeDays, 0); assert.equal((await days(who)).activeDays, 1);
  });

  run("repeated and parallel submissions leave one claim, and a second guest is reported as not saved", async () => {
    const who = person(), guest = `rep-${who}`;
    const all = await Promise.all(Array.from({ length: 5 }, () => claim(who, guest, 70)));
    assert.equal(all.filter((r) => r.created).length, 1);
    assert.deepEqual(await claim(who, guest, 70), { created: false, status: "pending", amount: 70, notSaved: 0 });
    assert.equal((await claim(who, guest, 100)).notSaved, 30);
    assert.equal((await claim(who, `other-${who}`, 40)).notSaved, 40);
    assert.equal((await rewards.listGuestReviewRows(who)).length, 1);
    assert.equal((await reviewRow(who)).payout, 70);
  });

  run("the same guest under another account adds no second claim", async () => {
    const a = person(), b = person(), guest = `shared-${a}`;
    await claim(a, guest, 90);
    assert.deepEqual(await claim(b, guest, 90), { status: "other_account", amount: 0, notSaved: 0 });
    assert.equal((await rewards.listGuestReviewRows(b)).length, 0);
  });

  run("a release needs a reason, a supported amount and another person, and pays only that amount", async () => {
    const who = person(); await claim(who, `rel-${who}`, 1000);
    for (const [extra, error] of [[{ amount: 400, note: "ok" }, "reason_required"], [{ amount: 400, by: who }, "own_claim"], [{ amount: 400, by: "" }, "reviewer_required"],
      [{}, "invalid_amount"], [{ amount: 1000.01 }, "invalid_amount"], [{ amount: -1 }, "invalid_amount"], [{ amount: "all" }, "invalid_amount"]]) {
      assert.equal((await decide(who, "release", extra)).error, error, error);
    }
    assert.equal(await payable(who), 0);
    const done = await decide(who, "release", { amount: 400 });
    assert.deepEqual(done, { ok: true, status: "released", amount: 400, discordUserId: who, stillWithheld: null });
    assert.equal(await payable(who), 400);
    const row = await reviewRow(who), s = await summary(who);
    assert.deepEqual(row.review.history.map((h) => h.status), ["pending", "releasing", "released"]);
    assert.deepEqual([row.review.history[2].by, row.review.history[2].note, row.review.claimed], [REVIEWER, NOTE, 1000]);
    assert.deepEqual([s.totalPayout, s.pendingPayout, s.guestReview.pendingPayout], [400, 400, 0]);
    assert.equal(JSON.stringify(await rewards.listRewardClaims(who, 50)).includes(REVIEWER), false, "the player's history never names the reviewer");
    for (const decision of ["release", "refuse", "hold"]) assert.equal((await decide(who, decision, { amount: 400 })).error, "already_released");
    await rewards.markClaimsPaid([rowKey(row)], { tx: "synthetic" });
    assert.equal(await payable(who), 0); assert.equal((await summary(who)).paidPayout, 400);
    assert.equal((await claim(who, `rel-${who}`, 1000)).status, "released"); assert.equal(await payable(who), 0);
  });

  run("a refusal stays unpaid and on record, and only a reopened claim can be released", async () => {
    const who = person(); await claim(who, `ref-${who}`, 60);
    assert.equal((await decide(who, "refuse")).status, "refused");
    assert.equal((await decide(who, "refuse")).error, "already_refused");
    assert.equal((await decide(who, "release", { amount: 60 })).error, "refused_reopen_first");
    assert.deepEqual((await summary(who)).guestReview, { pendingPayout: 0, refusedPayout: 60 });
    assert.equal((await claim(who, `ref-${who}`, 60)).status, "refused"); assert.equal(await payable(who), 0);
    assert.equal((await decide(who, "hold")).status, "pending");
    assert.equal((await decide(who, "release", { amount: 60 })).ok, true); assert.equal(await payable(who), 60);
  });

  run("reviewers acting together complete one decision", async () => {
    const who = person(); await claim(who, `con-${who}`, 80);
    const both = await Promise.all([decide(who, "release", { amount: 80 }), decide(who, "release", { amount: 50, by: "900000000000000998" }), decide(who, "refuse", { by: "900000000000000997" })]);
    assert.ok(both.filter((r) => r.ok).length <= 1, JSON.stringify(both));
    const row = await reviewRow(who), released = both.find((r) => r.status === "released");
    assert.equal(await payable(who), released ? released.amount : 0);
    assert.equal(row.review.history.filter((h) => h.status === "released").length, released ? 1 : 0);
  });

  run("two accounts holding a claim for one guest: never both, not even at the same moment", async () => {
    const a = person(), b = person(), guest = `race-${a}`;
    await Promise.all([claim(a, guest, 75), claim(b, guest, 75)]); // both read before either wrote
    assert.equal((await rewards.listGuestReviewRows(b)).length, 1, "the race exists; the release is what stops it");
    await Promise.all([decide(a, "release", { amount: 75 }), decide(b, "release", { amount: 75 })]);
    assert.ok(await payable(a) + await payable(b) <= 75);
    for (const who of [a, b]) await decide(who, "release", { amount: 75 });
    assert.equal(await payable(a) + await payable(b), 75);
    const open = (await payable(a)) ? b : a;
    assert.equal((await decide(open, "release", { amount: 75 })).error, "already_released_elsewhere");
    assert.equal((await reviewRow(open)).review.status, "pending");
  });

  run("an interrupted release pays nothing and can be finished later", async () => {
    const who = person(); await claim(who, `int-${who}`, 30);
    const id = await idOf(who), start = Date.now(), list = rewards.listGuestReviewRows;
    const row = await reviewRow(who);
    const stuck = { ...row.review, status: "releasing", rev: 2, at: new Date(start).toISOString() };
    if (store === "mongo") await (await getMongoDb()).collection("mole_game_reward_history").updateOne({ discordUserId: who, game: "migration" }, { $set: { review: stuck } });
    else { const file = path.join(process.env.DATA_DIR, "game_reward_history.json"), rows = JSON.parse(fs.readFileSync(file)); rows.find((r) => r.discordUserId === who && r.game === "migration").review = stuck; fs.writeFileSync(file, JSON.stringify(rows)); }
    assert.equal(await payable(who), 0); assert.equal((await list(who)).length, 1);
    const retry = (now) => rewards.decideGuestReview({ id, decision: "release", amount: 30, note: NOTE, by: REVIEWER, now });
    assert.equal((await retry(start + 1000)).error, "being_decided");
    assert.equal((await retry(start + 6 * 60000)).ok, true); assert.equal(await payable(who), 30);
  });

  run("ban and review are separate: neither one lifts the other", async () => {
    const who = person(); await claim(who, `ban-${who}`, 500); await round(who, 100);
    const unpaid = (await rewards.listUnpaidClaims()).filter((r) => r.discordUserId === who);
    await rewards.markClaimsWithheld(unpaid.map(rowKey), { reason: "account_banned" });
    let s = await summary(who);
    assert.deepEqual([s.totalPayout, s.pendingPayout, s.withheldPayout], [100, 0, 100], "withheld is not shown as payable");
    assert.equal((await rewards.releaseWithheldClaims(who)).updated, 1, "lifting the ban frees the round only");
    assert.equal(await payable(who), 100); assert.equal((await reviewRow(who)).withheld, true);
    // The ban reaches the claim itself.
    await rewards.markClaimsWithheld([rowKey(await reviewRow(who))], { reason: "account_banned" });
    const done = await decide(who, "release", { amount: 500 });
    assert.deepEqual([done.ok, done.stillWithheld], [true, "account_banned"]);
    assert.equal(await payable(who), 100, "a release does not lift the ban");
    await rewards.releaseWithheldClaims(who); assert.equal(await payable(who), 600);
    // And the other way round: ban lifted first, claim still unreviewed.
    const other = person(); await claim(other, `ban-${other}`, 500);
    await rewards.markClaimsWithheld([rowKey(await reviewRow(other))], { reason: "account_banned" });
    await rewards.releaseWithheldClaims(other); assert.equal(await payable(other), 0);
  });

  run("rows from before this change: paid stays paid, unpaid now waits for review", async () => {
    const old = (discordUserId, payout) => rewards.recordRewardClaim({ discordUserId, game: "migration", roundKey: "migrate:legacy-local", payout, meta: { migration: { guestId: `old-${discordUserId}`, localTotal: payout, credited: payout } } });
    const paid = person(), unpaid = person();
    await old(paid, 300); await rewards.markClaimsPaid([rowKey(await reviewRow(paid))], { tx: "synthetic" });
    const s = await summary(paid); assert.deepEqual([s.totalPayout, s.paidPayout], [300, 300]);
    assert.equal((await rewards.listRewardClaims(paid)).length, 1);
    assert.equal((await claim(paid, `new-${paid}`, 20)).status, "released"); assert.equal((await summary(paid)).totalPayout, 300);
    await old(unpaid, 300); assert.equal(await payable(unpaid), 0);
    const u = await summary(unpaid); assert.deepEqual([u.totalPayout, u.totalClaims, u.pendingPayout, u.withheldPayout], [300, 1, 0, 300], "still counted as recorded, not shown as payable");
    const banned = person(); await old(banned, 700); await rewards.markClaimsWithheld([rowKey(await reviewRow(banned))], { reason: "wallet_banned" });
    const b = await summary(banned); assert.deepEqual([b.totalPayout, b.withheldPayout, b.pendingPayout], [700, 700, 0]);
    await rewards.releaseWithheldClaims(banned); assert.equal(await payable(banned), 0, "lifting the ban alone does not pay an unproven amount");
    assert.match(await runGuestReviewCommand([], { by: REVIEWER }), new RegExp(await idOf(unpaid)));
    assert.equal((await decide(unpaid, "release", { amount: 300 })).ok, true); assert.equal(await payable(unpaid), 300);
  });

  run("the review command lists, explains and decides", async () => {
    const who = person(), guest = `cmd-${who}`; await claim(who, guest, 45); const id = await idOf(who);
    const list = await runGuestReviewCommand([], { by: REVIEWER }); assert.match(list, new RegExp(id)); assert.match(list, /Not enough/);
    const view = await runGuestReviewCommand([id], { by: REVIEWER });
    assert.match(view, /45 WinLEW/); assert.equal(view.includes(guest), false, "the full guest id is not printed");
    assert.match(await runGuestReviewCommand([id, "release", "45"], { by: REVIEWER }), /Write what you checked/);
    assert.match(await runGuestReviewCommand([id, "release", "45", ...NOTE.split(" ")], { by: REVIEWER }), /Released 45 WinLEW/);
    assert.match(await runGuestReviewCommand([id, "pay"], { by: REVIEWER }), /release/);
    assert.match(await runGuestReviewCommand(["nope"], { by: REVIEWER }), /No such claim/);
  });
});

test("accounts that each hold a claim are not merged silently, and linked accounts get one release", async () => {
  const a = person(), b = person(); await claim(a, `m-${a}`, 10); await claim(b, `m-${b}`, 10);
  await assert.rejects(mergeAccountsWithRewardGuard({ a, b }), /account_merge_review_required/);
  accounts.linkAccounts(a, b);
  const rows = await rewards.listGuestReviewRows(a); assert.equal(rows.length, 2);
  const results = [];
  for (const row of rows) results.push(await rewards.decideGuestReview({ id: rewards.guestReviewId(row), decision: "release", amount: 10, note: NOTE, by: REVIEWER }));
  assert.deepEqual(results.map((r) => r.error || r.status), ["released", "already_released_elsewhere"]);
});
