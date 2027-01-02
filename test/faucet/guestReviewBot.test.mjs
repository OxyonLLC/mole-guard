// !guestbal through the real bot: the real message handler, permission check and records.
// Only Discord itself is replaced. Runs only in CI's MongoDB job: test and bot are two
// processes, and the plain suite gives each process its own data folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork } from "node:child_process";
import { after, test } from "node:test";
import assert from "node:assert/strict";

if (process.env.RUN_MONGO_INTEGRATION_TESTS !== "1") {
  test("review command in the real bot skipped (set RUN_MONGO_INTEGRATION_TESTS=1 to run)", { skip: true }, () => {});
} else {
assert.match(String(process.env.MONGO_URI), /^mongodb:\/\/127\.0\.0\.1:\d+\//, "only a server on this machine");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "guest-bot-")), ROLE = "910000000000077777", MOD = "910000000000000001", ROLE_HOLDER = "910000000000000002", STRANGER = "910000000000000003";
for (const name of ["DATA_DIR", "FAUCET_DATA_DIR", "QUIZ_DATA_DIR", "LINKED_WALLETS_DIRS", "GAME_PAYOUT_LEDGER_DIR"]) process.env[name] = tmp;
for (const name of ["DISCORD_TOKEN", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET"]) process.env[name] ||= "synthetic";
Object.assign(process.env, { DISCORD_REDIRECT_URI: "http://127.0.0.1/synthetic", WINLEW_MINT: "So11111111111111111111111111111111111111112", MOD_IDS: MOD, QUIZ_REVIEWER_ROLE_IDS: ROLE, COMMAND_PREFIX: "!",
  MONGO_ENABLED: "true", MONGO_DATABASE: `guest_review_test_bot_${Date.now()}_${process.pid}` });
for (const name of Object.keys(process.env)) if (/WEBHOOK|TWITTER|_CHANNEL_ID$/.test(name)) delete process.env[name];

const rewards = await import("../../src/mole/rewardHistory.js");
const { getMongoDb, closeMongo } = await import("../../src/lib/mongo.js");
const bot = fork(new URL("../support/botHarness.mjs", import.meta.url), { stdio: ["ignore", "pipe", "pipe", "ipc"] });
let log = ""; bot.stdout.on("data", (d) => { log += d; }); bot.stderr.on("data", (d) => { log += d; });
await new Promise((resolve, reject) => { bot.once("message", resolve); bot.once("exit", (code) => reject(new Error(`bot ended ${code}: ${log.slice(-800)}`))); });
bot.removeAllListeners("exit");
after(async () => { bot.kill("SIGKILL"); const db = await getMongoDb(); assert.match(db.databaseName, /^guest_review_test_/); await db.dropDatabase(); await closeMongo(); fs.rmSync(tmp, { recursive: true, force: true }); });

let count = 0;
const say = (by, text, more = {}) => new Promise((resolve) => { const id = `t${++count}`; const on = (m) => { if (m.id === (more.id || id)) { bot.off("message", on); resolve(m); } }; bot.on("message", on); bot.send({ id, text, by, ...more }); });
const ask = async (...args) => { const m = await say(...args); assert.deepEqual(m.refused, [], "no connection left this machine"); assert.equal(m.replies.length, 1); return m.replies[0].content; };
const person = () => String(920000000000000000n + BigInt(++count));
const claim = async (who, amount = 60) => { await rewards.recordGuestReviewClaim({ discordUserId: who, guest: `bot-guest-${who}`, amount, gap: amount, meta: { localTotal: amount, guestServerTotal: 0 } }); return rewards.guestReviewId(await row(who)); };
const row = async (who) => (await rewards.listGuestReviewRows(who))[0];
const payable = async (who) => (await rewards.listUnpaidClaims(50000)).filter((r) => r.discordUserId === who).reduce((sum, r) => sum + r.payout, 0);
const EVIDENCE = "Server log 2026-10-20 shows the rounds";

test("only reviewers get in: a listed mod or the reviewer role, never a stranger or a private message", async () => {
  const who = person(), id = await claim(who), before = await row(who);
  for (const more of [{}, { roles: [] }, { roles: ["910000000000066666"] }]) for (const text of ["!guestbal", `!guestbal ${id}`, `!guestbal ${id} release 60 ${EVIDENCE}`, `!guestbal ${id} refuse ${EVIDENCE}`]) {
    const answer = await ask(STRANGER, text, more); assert.match(answer, /not authorized/); assert.equal(answer.includes(id), false);
  }
  assert.deepEqual(await row(who), before);
  assert.match(await ask(MOD, "!guestbal"), new RegExp(id)); assert.match(await ask(ROLE_HOLDER, "!GUESTBAL", { roles: [ROLE] }), new RegExp(id));
});

test("evidence, amount and another person are required, and a mistake changes nothing", async () => {
  const who = person(), id = await claim(who), before = await row(who), own = await claim(MOD), ownBefore = await row(MOD);
  for (const [text, answer] of [[`${id} release 60`, /Write what you checked/], [`${id} release 60 ok`, /Write what you checked/], [`${id} release ${EVIDENCE}`, /amount must be above 0/], [`${id} release 61 ${EVIDENCE}`, /at most 60 WinLEW/],
    [`${id} release -5 ${EVIDENCE}`, /above 0/], [`${id} refuse`, /Write what you checked/], [`${id} approve ${EVIDENCE}`, /Use `release`/], [`0000000000 release 60 ${EVIDENCE}`, /No such claim/], [`${own} release 60 ${EVIDENCE}`, /your own claim/], [`${own} refuse ${EVIDENCE}`, /your own claim/]]) {
    assert.match(await ask(MOD, `!guestbal ${text}`), answer, text);
  }
  assert.deepEqual(await row(who), before); assert.deepEqual(await row(MOD), ownBefore);
});

test("release, refuse, hold: the right balance changes, no other, and the record says who and why", async () => {
  const who = person(), other = person(), id = await claim(who), otherId = await claim(other), otherBefore = await row(other);
  await rewards.recordRewardClaim({ discordUserId: who, game: "diglew", roundKey: "own-round", payout: 7 });
  const answer = await say(ROLE_HOLDER, `!guestbal ${id} release 45 ${EVIDENCE}`, { roles: [ROLE] });
  assert.match(answer.replies[0].content, /Released 45 WinLEW/); assert.deepEqual(answer.replies[0].allowedMentions, { parse: [] }, "nobody is pinged");
  assert.equal(await payable(who), 52); assert.deepEqual(await row(other), otherBefore);
  const last = (await row(who)).review.history.at(-1); assert.deepEqual([last.status, last.by, last.note, last.amount], ["released", ROLE_HOLDER, EVIDENCE, 45]);
  for (const again of ["release 45", "refuse", "hold"]) assert.match(await ask(MOD, `!guestbal ${id} ${again} ${EVIDENCE}`), /already released/);
  assert.match(await ask(MOD, `!guestbal ${otherId} refuse ${EVIDENCE}`), /Refused/); assert.match(await ask(MOD, `!guestbal ${otherId} release 60 ${EVIDENCE}`), /Reopen it/);
  assert.match(await ask(MOD, `!guestbal ${otherId} hold ${EVIDENCE}`), /stays withheld/); assert.equal(await payable(other), 0);
  assert.deepEqual((await row(other)).review.history.map((h) => [h.status, h.by]), [["pending", undefined], ["refused", MOD], ["pending", MOD]]);
  assert.match(await ask(MOD, `!guestbal ${otherId}`), /refused by <@910000000000000001>: Server log/);
  assert.ok(log.includes('[guest-review] {"id":"' + id)); assert.equal(await payable(who), 52);
});

test("two reviewers at once, and one message delivered twice: one release", async () => {
  for (let i = 0; i < 8; i += 1) {
    const who = person(), id = await claim(who);
    const answers = await Promise.all([say(MOD, `!guestbal ${id} release 60 ${EVIDENCE}`), say(ROLE_HOLDER, `!guestbal ${id} release 30 ${EVIDENCE}`, { roles: [ROLE] })]);
    const released = answers.filter((a) => /Released/.test(a.replies[0].content)); assert.ok(released.length <= 1);
    const amount = await payable(who); assert.equal(amount, released[0] ? Number(/Released (\d+)/.exec(released[0].replies[0].content)[1]) : 0);
  }
  const who = person(), id = await claim(who), twice = await say(MOD, `!guestbal ${id} release 60 ${EVIDENCE}`, { times: 2 });
  assert.equal(twice.replies.length, 1); assert.equal(await payable(who), 60);
});

test("a long list still fits one Discord message", async () => {
  for (let i = 0; i < 20; i += 1) await claim(person(), 4500);
  const answer = await ask(MOD, "!guestbal"); assert.ok(answer.length < 2000); assert.match(answer, /Not enough/); assert.match(answer, /release <amount> <evidence>/);
});

test("a database failure is reported plainly and changes nothing", async () => {
  const who = person(), id = await claim(who), before = await row(who), admin = (await getMongoDb()).client.db("admin");
  await admin.command({ configureFailPoint: "failCommand", mode: "alwaysOn", data: { failCommands: ["update"], errorCode: 8000 } });
  let answer; try { answer = await ask(MOD, `!guestbal ${id} release 60 ${EVIDENCE}`); } finally { await admin.command({ configureFailPoint: "failCommand", mode: "off" }); }
  assert.match(answer, /could not be completed/); assert.equal(/mongodb|127\.0\.0\.1|8000/.test(answer), false); assert.deepEqual(await row(who), before);
});
}
