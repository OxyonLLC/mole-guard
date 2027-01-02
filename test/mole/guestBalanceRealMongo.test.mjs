// Guest balance claims against a real MongoDB server, from separate processes with separate
// connections: what holds here is held by the database, not by the order of one event loop.
// Runs only in CI's MongoDB job, against a server on the same machine. Synthetic data only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork } from "node:child_process";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

if (process.env.RUN_MONGO_INTEGRATION_TESTS !== "1") {
  test("real MongoDB guest balance tests skipped (set RUN_MONGO_INTEGRATION_TESTS=1 to run)", { skip: true }, () => {});
} else {
  assert.match(String(process.env.MONGO_URI), /^mongodb:\/\/127\.0\.0\.1:\d+\//, "only a server on this machine");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "guest-real-mongo-"));
  for (const name of ["DATA_DIR", "FAUCET_DATA_DIR", "QUIZ_DATA_DIR", "LINKED_WALLETS_DIRS", "GAME_PAYOUT_LEDGER_DIR"]) process.env[name] = tmp;
  for (const name of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"]) process.env[name] ||= "synthetic";
  process.env.DISCORD_REDIRECT_URI ||= "http://127.0.0.1/synthetic"; process.env.WINLEW_MINT ||= "So11111111111111111111111111111111111111112";
  process.env.MONGO_ENABLED = "true"; process.env.MONGO_DATABASE = `guest_review_test_${Date.now()}_${process.pid}`;
  process.env.GAME_PAYOUTS_DRY_RUN = "true"; process.env.GAME_PAYOUT_RPC_URL = "http://127.0.0.1:1"; process.env.GAME_PAYOUT_LOG_WEBHOOK_URL = "";

  const rewards = await import("../../src/mole/rewardHistory.js");
  const { getMongoDb, getMongoClient, closeMongo } = await import("../../src/lib/mongo.js");
  const { rowKey } = await import("../../src/games/payoutPlanner.js");
  const db = await getMongoDb(), client = await getMongoClient(), rows = db.collection("mole_game_reward_history");
  const workers = [], NOTE = "Synthetic evidence for this test.";
  const spawn = () => new Promise((resolve, reject) => {
    const child = fork(new URL("../support/guestReviewWorker.mjs", import.meta.url), { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    child.once("message", () => resolve(child)); child.once("exit", (code) => reject(new Error("worker ended " + code)));
  });
  const next = (child) => new Promise((resolve) => {
    const done = (value) => { child.off("message", onMessage); child.off("exit", onExit); resolve(value); };
    const onMessage = (message) => done(message), onExit = (_code, signal) => done({ killed: signal });
    child.on("message", onMessage); child.on("exit", onExit);
  });
  const send = (child, call, args, more = {}) => { const answer = next(child); child.send({ call, args, ...more }); return answer; };
  const together = async (jobs, gap = 0) => { const at = Date.now() + 15; return (await Promise.all(jobs.map(([call, ...args], i) => send(workers[i], call, args, { at: at + i * gap })))).map((m) => m.result); };
  let n = 0;
  const person = () => String(910000000000000000n + BigInt(++n));
  const submit = (discordUserId, guest, amount = 75) => ["recordGuestReviewClaim", { discordUserId, guest, amount, gap: amount, meta: { localTotal: amount, guestServerTotal: 0 } }];
  const row = (who) => rows.findOne({ discordUserId: who, game: "migration" });
  const decide = (id, decision, amount, by = "910000000000099999", now) => ["decideGuestReview", { id, decision, amount, note: NOTE, by, ...(now ? { now } : {}) }];
  const payable = async (...who) => (await rewards.listUnpaidClaims(50000)).filter((r) => who.includes(r.discordUserId)).reduce((sum, r) => sum + r.payout, 0);
  // Two accounts that both hold a claim for one guest, as a submission race would leave them.
  const twins = async () => {
    const a = person(), b = person(), guest = `twin-${a}`; await rewards.recordGuestReviewClaim(submit(a, guest)[1]);
    const copy = await row(a); delete copy._id; await rows.insertOne({ ...copy, discordUserId: b, canonicalAccountId: b, eventId: `twin-${b}` });
    return { a, b, ids: [rewards.guestReviewId(await row(a)), rewards.guestReviewId(await row(b))] };
  };

  before(async () => {
    const info = await db.command({ buildInfo: 1 }), driver = JSON.parse(fs.readFileSync("node_modules/mongodb/package.json")).version;
    console.error(`[real-mongo] server ${info.version}, replica set ${(await db.command({ hello: 1 })).setName || "none"}, driver ${driver}, node ${process.version}`);
    workers.push(...await Promise.all(Array.from({ length: 6 }, spawn)));
  });
  after(async () => {
    for (const child of workers) child.kill();
    assert.match(db.databaseName, /^guest_review_test_/); await db.dropDatabase(); await closeMongo(); fs.rmSync(tmp, { recursive: true, force: true });
  });

  test("six processes submitting the same claim, 30 rounds: one row each time", async () => {
    for (let i = 0; i < 30; i += 1) {
      const who = person(), results = await together(workers.map(() => submit(who, `sub-${who}`)));
      assert.deepEqual(results.map((r) => r.status), Array(6).fill("pending")); assert.equal(results.filter((r) => r.created).length, 1);
      assert.equal(await rows.countDocuments({ discordUserId: who }), 1);
    }
  });

  test("the database itself refuses a second row for the same claim", async () => {
    const who = person(); await rewards.recordGuestReviewClaim(submit(who, `idx-${who}`)[1]);
    const copy = await row(who); delete copy._id;
    await assert.rejects(rows.insertOne(copy), { code: 11000 });
  });

  test("six accounts submitting for one guest: whatever is saved, one release at most", async () => {
    for (let i = 0; i < 15; i += 1) {
      const people = workers.map(person), guest = `many-${people[0]}`;
      await together(people.map((who) => submit(who, guest)));
      const saved = await rows.find({ "meta.migration.guestId": guest }).toArray(); assert.ok(saved.length >= 1);
      const ids = saved.map(rewards.guestReviewId);
      await together(ids.map((id) => decide(id, "release", 75)));
      for (const id of ids) await rewards.decideGuestReview(decide(id, "release", 75)[1]);
      assert.equal(await payable(...people), 75);
    }
  });

  test("six reviewers deciding one claim at once, 30 rounds: one decision, and the row says which", async () => {
    let completed = 0;
    for (let i = 0; i < 30; i += 1) {
      const who = person(); await rewards.recordGuestReviewClaim(submit(who, `rev-${who}`)[1]); const id = rewards.guestReviewId(await row(who));
      const results = await together([10, 20, 30, 40].map((amount, k) => decide(id, "release", amount, `91000000000008000${k}`)).concat([decide(id, "refuse", undefined, "910000000000080005"), decide(id, "refuse", undefined, "910000000000080006")]));
      const ok = results.filter((r) => r.ok), final = (await row(who)).review; assert.ok(ok.length <= 1, JSON.stringify(results)); completed += ok.length;
      assert.equal(await payable(who), ok[0]?.status === "released" ? ok[0].amount : 0);
      assert.equal(final.history.filter((h) => ["released", "refused"].includes(h.status)).length, ok.length);
      assert.equal(final.rev, final.history.length, "no decision overwrote another");
    }
    assert.ok(completed > 0);
  });

  test("two accounts, one guest, released from two processes 0 to 9 ms apart, 60 rounds: never both", async () => {
    const outcomes = {};
    for (let i = 0; i < 60; i += 1) {
      const { a, b, ids } = await twins(), results = await together(ids.map((id) => decide(id, "release", 75)), i % 10);
      const released = results.filter((r) => r.ok).length; outcomes[released] = (outcomes[released] || 0) + 1;
      assert.ok(released <= 1); assert.equal(await payable(a, b), released * 75);
    }
    console.error("[real-mongo] releases per round:", JSON.stringify(outcomes)); assert.ok(outcomes[1] > 0, "some rounds must complete");
  });

  test("the same race in its two worst orders, forced", async () => {
    const pause = { stop: { afterWrite: 1, action: "pause" } };
    const go = (child) => { const answer = next(child); child.send({ go: true }); return answer; };
    // Both marked before either looks.
    let t = await twins();
    for (const k of [0, 1]) assert.deepEqual(await send(workers[k], "decideGuestReview", decide(t.ids[k], "release", 75).slice(1), pause), { paused: true });
    assert.equal(await payable(t.a, t.b), 0, "marked is not payable");
    const both = [(await go(workers[0])).result, (await go(workers[1])).result];
    assert.equal(both[0].error, "already_released_elsewhere"); assert.ok(await payable(t.a, t.b) <= 75);
    await rewards.decideGuestReview(decide(t.ids[0], "release", 75)[1]); await rewards.decideGuestReview(decide(t.ids[1], "release", 75)[1]);
    assert.equal(await payable(t.a, t.b), 75);
    // One marked and slow, the other runs completely in between.
    t = await twins();
    assert.deepEqual(await send(workers[0], "decideGuestReview", decide(t.ids[0], "release", 75).slice(1), pause), { paused: true });
    assert.equal((await rewards.decideGuestReview(decide(t.ids[1], "release", 75)[1])).error, "already_released_elsewhere");
    assert.equal((await go(workers[0])).result.ok, true); assert.equal(await payable(t.a, t.b), 75);
    // A stalled release that someone else took over must not finish on top of it.
    const who = person(); await rewards.recordGuestReviewClaim(submit(who, `slow-${who}`)[1]); const id = rewards.guestReviewId(await row(who));
    await send(workers[0], "decideGuestReview", decide(id, "release", 75).slice(1), pause);
    assert.equal((await rewards.decideGuestReview(decide(id, "release", 20, undefined, Date.now() + 6 * 60000)[1])).ok, true);
    assert.equal((await go(workers[0])).result.error, "changed_meanwhile"); assert.equal(await payable(who), 20);
  });

  test("a process killed after any write leaves nothing payable twice, and the work can be finished", async () => {
    const crash = (afterWrite) => ({ stop: { afterWrite, action: "crash" } }), who = person(), guest = `kill-${who}`;
    const killAt = async (call, args, afterWrite) => { const child = await spawn(); child.removeAllListeners("exit"); assert.deepEqual(await send(child, call, args, crash(afterWrite)), { killed: "SIGKILL" }); };
    await killAt("recordGuestReviewClaim", submit(who, guest).slice(1), 1); // saved, answer lost
    assert.equal((await rewards.recordGuestReviewClaim(submit(who, guest)[1])).created, false); assert.equal(await rows.countDocuments({ discordUserId: who }), 1);
    const id = rewards.guestReviewId(await row(who));
    await killAt("decideGuestReview", decide(id, "release", 75).slice(1), 1); // marked, not released
    assert.equal((await row(who)).review.status, "releasing"); assert.equal(await payable(who), 0); assert.equal((await row(who)).withheld, true);
    assert.equal((await rewards.decideGuestReview(decide(id, "release", 75)[1])).error, "being_decided");
    await killAt("decideGuestReview", decide(id, "release", 75, undefined, Date.now() + 6 * 60000).slice(1), 2); // released, answer lost
    assert.equal(await payable(who), 75); assert.equal((await rewards.decideGuestReview(decide(id, "release", 75)[1])).error, "already_released");
    assert.equal(await payable(who), 75);
  });

  test("a server that refuses writes changes nothing and reports it", async () => {
    const who = person(); await rewards.recordGuestReviewClaim(submit(who, `err-${who}`)[1]); const before = await row(who), id = rewards.guestReviewId(before);
    const fail = (mode, data) => client.db("admin").command({ configureFailPoint: "failCommand", mode, ...(data ? { data: { failCommands: ["update"], ...data } } : {}) });
    for (const data of [{ errorCode: 8000 }, { closeConnection: true }]) {
      await fail("alwaysOn", data);
      try { await assert.rejects(rewards.decideGuestReview(decide(id, "release", 75)[1])); await assert.rejects(rewards.recordGuestReviewClaim(submit(person(), `err2-${n}`)[1])); } finally { await fail("off"); }
      assert.deepEqual(await row(who), before); assert.equal(await payable(who), 0);
    }
    // Refused only at the second write: marked, still not payable, and finished later.
    await fail({ skip: 1 }, { errorCode: 8000 });
    try { await assert.rejects(rewards.decideGuestReview(decide(id, "release", 75)[1])); } finally { await fail("off"); }
    assert.equal((await row(who)).review.status, "releasing"); assert.equal(await payable(who), 0);
    assert.equal((await rewards.decideGuestReview(decide(id, "release", 75, undefined, Date.now() + 6 * 60000)[1])).ok, true); assert.equal(await payable(who), 75);
  });

  test("a ban arriving during a release always wins, 30 rounds", async () => {
    for (let i = 0; i < 30; i += 1) {
      const who = person(); await rewards.recordGuestReviewClaim(submit(who, `ban-${who}`)[1]); const item = await row(who);
      await together([decide(rewards.guestReviewId(item), "release", 75), ["markClaimsWithheld", [rowKey(item)], { reason: "account_banned" }]]);
      const now = await row(who); assert.deepEqual([now.withheld, now.withheldReason], [true, "account_banned"]); assert.equal(await payable(who), 0);
    }
  });

  test("score, daily limit, activity days and the payout worker's own plan ignore an unreviewed claim", async () => {
    const { getProofOfValueScore } = await import("../../src/mole/proofOfValue.js"), { makeActiveDaysReader } = await import("../../src/mole/hodlActiveDays.js");
    const { validateRewardClaim } = await import("../../src/mole/rewardRules.js"), { runPayoutBatch } = await import("../../src/games/payout-worker.js");
    const who = person(), view = async () => { const recentStats = await rewards.getRecentClaimStats(who); return {
      score: await getProofOfValueScore(who), recentStats, limit: validateRewardClaim({ game: "diglew", baseReward: 100, multiplier: 1, payout: 100, recentStats }),
      days: await makeActiveDaysReader({ snapshotAtMs: Date.now() + 864e5, readGameClaims: (id) => rewards.listRewardClaims(id, 200) })(who), unpaid: await payable(who) }; };
    await rewards.recordRewardClaim({ discordUserId: who, game: "diglew", roundKey: "one", baseReward: 1600, payout: 1600 });
    const before = await view(); await rewards.recordGuestReviewClaim(submit(who, `view-${who}`, 4500)[1]);
    assert.deepEqual(await view(), before);
    const { plan } = await runPayoutBatch(), mine = [...plan.entries, ...plan.skipped, ...plan.held].filter((e) => e.discordUserId === who);
    assert.deepEqual(mine.map((e) => e.amount), [1600]);
  });

  test("historical records: shape and bytes stay as they are, whatever is read, sent or refused", async () => {
    const old = (who, roundKey, payout, more) => ({ discordUserId: who, app: "mole", game: "migration", roundKey, payout, baseReward: payout, multiplier: 1, claimedAt: "2026-08-14T00:00:00.000Z", meta: { migration: { guestId: `hist-${who}-${roundKey}`, localTotal: payout, credited: payout, flagged: true } }, ...more });
    const a = person(), b = person(), paid = { paid: true, paidAt: "2026-08-15T00:00:00.000Z", paidTx: "synthetic" };
    await rows.insertMany([old(a, "migrate:one", 100, paid), old(a, "migrate:legacy-local", 400, paid), old(b, "migrate:legacy-local", 700, { withheld: true, withheldReason: "wallet_banned", withheldAt: "2026-08-16T00:00:00.000Z" })]);
    const raw = () => rows.find({ discordUserId: { $in: [a, b] } }, { raw: true }).sort({ _id: 1 }).toArray(), before = await raw();
    const [sa, sb] = [await rewards.getRewardSummary(a), await rewards.getRewardSummary(b)];
    assert.deepEqual([sa.totalPayout, sa.paidPayout, sa.totalClaims], [500, 500, 2]); assert.deepEqual([sb.totalPayout, sb.withheldPayout, sb.pendingPayout], [700, 700, 0]);
    assert.equal((await rewards.recordGuestReviewClaim(submit(a, `later-${a}`)[1])).created, false); assert.equal((await rewards.recordGuestReviewClaim(submit(b, `later-${b}`)[1])).created, false);
    for (const item of await rewards.listGuestReviewRows(a)) assert.equal((await rewards.decideGuestReview(decide(rewards.guestReviewId(item), "refuse")[1])).error, "already_released");
    assert.equal(await payable(a, b), 0);
    const now = await raw(); assert.equal(now.length, before.length); now.forEach((doc, i) => assert.ok(Buffer.from(doc).equals(Buffer.from(before[i]))));
  });
}
