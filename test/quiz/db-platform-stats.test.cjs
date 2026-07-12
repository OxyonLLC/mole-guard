'use strict';

// Integration test against the REAL src/quiz/db.js — its data directory is not
// configurable (hardcoded path.join(__dirname, 'data')), so this test backs up
// the real db.json before running and restores it afterward, no matter what
// happens, so it never leaves the dev/production quiz database mutated.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DB_PATH = path.join(__dirname, '..', '..', 'src', 'quiz', 'data', 'db.json');
const LOCK_PATH = `${DB_PATH}.lock`;
const BACKUP_PATH = `${DB_PATH}.test-backup`;

let db;
const TEST_USER = `__test_platform_stats_${Date.now()}_${Math.random().toString(16).slice(2)}__`;

before(() => {
  fs.copyFileSync(DB_PATH, BACKUP_PATH);
  // Fresh require each run so module-level state (none currently, but future-proof).
  delete require.cache[require.resolve(path.join('..', '..', 'src', 'quiz', 'db.js'))];
  db = require(path.join('..', '..', 'src', 'quiz', 'db.js'));
});

after(() => {
  fs.copyFileSync(BACKUP_PATH, DB_PATH);
  fs.unlinkSync(BACKUP_PATH);
  if (fs.existsSync(LOCK_PATH)) fs.unlinkSync(LOCK_PATH);
});

test('recordPlatformAnswer persists and accumulates correctly for one platform', () => {
  const first = db.recordPlatformAnswer(TEST_USER, 'web', { correct: true, points: 100 });
  assert.equal(first.points, 100);
  assert.equal(first.total, 1);
  assert.equal(first.currentStreak, 1);

  const second = db.recordPlatformAnswer(TEST_USER, 'web', { correct: false });
  assert.equal(second.points, 100, 'wrong answer must not add points');
  assert.equal(second.total, 2);
  assert.equal(second.currentStreak, 0, 'streak resets on a wrong answer');
  assert.equal(second.bestStreak, 1);
});

test('discord and web buckets are tracked independently for the same user', () => {
  db.recordPlatformAnswer(TEST_USER, 'discord', { correct: true, points: 225 });
  const stats = db.getUserPlatformStats(TEST_USER);
  assert.equal(stats.discord.points, 225);
  assert.ok(stats.web.points > 0, 'web points from the previous test must still be there');
  assert.notEqual(stats.discord.points, stats.web.points, 'the two platforms must not be merged');
});

test('recordPlatformAnswer rejects an invalid platform name', () => {
  assert.throws(() => db.recordPlatformAnswer(TEST_USER, 'mobile', { correct: true }));
});

test('topUsersByPlatform surfaces the test user with correct rank fields', () => {
  const rows = db.topUsersByPlatform('web', 100);
  const mine = rows.find((r) => r.userId === TEST_USER);
  assert.ok(mine, 'test user must appear in the web leaderboard');
  assert.ok(mine.rank >= 1);
  assert.equal(mine.total, 2);
  assert.equal(mine.correct, 1);
  assert.equal(mine.accuracy, 0.5);
});

test('getPlatformComparisonStats includes the test user in both platform totals', () => {
  const cmp = db.getPlatformComparisonStats();
  assert.ok(cmp.web.participants >= 1);
  assert.ok(cmp.discord.participants >= 1);
  assert.ok(cmp.web.totalPoints >= 100);
  assert.ok(cmp.discord.totalPoints >= 225);
});

test('recordPlatformAnswer never touches the payout-eligible points/cycles fields', () => {
  const before1 = db.getUser(TEST_USER);
  db.recordPlatformAnswer(TEST_USER, 'web', { correct: true, points: 999 });
  const after1 = db.getUser(TEST_USER);
  assert.equal(before1.points, after1.points, 'payout-eligible points must be unaffected by platform tracking');
  assert.equal(before1.lifetimePoints, after1.lifetimePoints);
});

test('recordTierAnswer persists and accumulates correctly for one tier', () => {
  const first = db.recordTierAnswer(TEST_USER, 'easy', { correct: true, points: 100 });
  assert.equal(first.points, 100);
  assert.equal(first.total, 1);
  assert.equal(first.currentStreak, 1);

  const second = db.recordTierAnswer(TEST_USER, 'easy', { correct: false });
  assert.equal(second.points, 100, 'wrong answer must not add points');
  assert.equal(second.total, 2);
  assert.equal(second.currentStreak, 0);
});

test('each tier bucket is tracked independently for the same user', () => {
  db.recordTierAnswer(TEST_USER, 'hard', { correct: true, points: 225 });
  db.recordTierAnswer(TEST_USER, 'sponsor', { correct: true, points: 125 });
  const stats = db.getUserTierStats(TEST_USER);
  assert.equal(stats.easy.total, 2, 'from the previous test');
  assert.equal(stats.hard.points, 225);
  assert.equal(stats.sponsor.points, 125);
  assert.equal(stats.medium.total, 0, 'never answered — must stay zeroed, not undefined');
});

test('recordTierAnswer rejects an invalid tier name', () => {
  assert.throws(() => db.recordTierAnswer(TEST_USER, 'impossible', { correct: true }));
});

test('recordTierAnswer never touches the payout-eligible points/cycles fields', () => {
  const before1 = db.getUser(TEST_USER);
  db.recordTierAnswer(TEST_USER, 'easy', { correct: true, points: 999 });
  const after1 = db.getUser(TEST_USER);
  assert.equal(before1.points, after1.points, 'payout-eligible points must be unaffected by tier tracking');
  assert.equal(before1.lifetimePoints, after1.lifetimePoints);
});

test('addSponsorPoints still credits the same payout-eligible points pool as addPoints', () => {
  const before1 = db.getUser(TEST_USER);
  db.addSponsorPoints(TEST_USER, 'xyo', 125);
  const after1 = db.getUser(TEST_USER);
  assert.equal(after1.points, before1.points + 125, 'sponsor points must count toward the same payout pool');
  assert.equal(after1.sponsor.xyo, 125, 'and also keep the per-sponsor breakdown');
});

test('the real db.json file is restored to its original contents after this suite', () => {
  // Sanity check that the backup mechanism itself is wired correctly — the
  // actual restore happens in the after() hook above.
  assert.ok(fs.existsSync(BACKUP_PATH), 'backup file must exist while suite runs');
});

// getUserRank (Version 2.2 dashboard) — kept in THIS file rather than a
// separate one deliberately: node --test runs test files concurrently by
// default, and a second file doing its own backup/restore dance against
// this same real, non-configurable db.json path raced with this file's
// sequence and corrupted it (proven while building this feature — the
// symptom was "web points from the previous test must still be there"
// failing intermittently). One file, one shared before/after lifecycle,
// distinct synthetic user IDs — no race possible.
const RANK_HIGH_USER = `__test_rank_high_${Date.now()}_${Math.random().toString(16).slice(2)}__`;
const RANK_LOW_USER = `__test_rank_low_${Date.now()}_${Math.random().toString(16).slice(2)}__`;
const RANK_NEVER_PLAYED_USER = `__test_rank_never_${Date.now()}_${Math.random().toString(16).slice(2)}__`;

test('getUserRank: a user with no lifetime points is not ranked (null, not a misleading number)', () => {
  assert.equal(db.getUserRank(RANK_NEVER_PLAYED_USER), null);
});

test('getUserRank: a real playing user gets a rank and a totalRankedPlayers count', () => {
  db.addPoints(RANK_HIGH_USER, 5000);
  const result = db.getUserRank(RANK_HIGH_USER);
  assert.ok(result, 'a user with lifetime points must be ranked');
  assert.ok(result.rank >= 1);
  assert.ok(result.totalRankedPlayers >= 1);
});

test('getUserRank: higher lifetime points ranks better (lower rank number), matching topUsers order', () => {
  db.addPoints(RANK_HIGH_USER, 10_000);
  db.addPoints(RANK_LOW_USER, 10);

  const high = db.getUserRank(RANK_HIGH_USER);
  const low = db.getUserRank(RANK_LOW_USER);
  assert.ok(high.rank < low.rank, 'the higher-scoring user must have a numerically better (lower) rank');

  const top = db.topUsers(1);
  assert.equal(top[0].userId, RANK_HIGH_USER, 'the #1 topUsers entry must agree with rank #1');
});

test('getUserRank: rank agrees exactly with topUsers ordering for both test users', () => {
  const all = db.topUsers(1000);
  const expectedHighRank = all.findIndex((u) => u.userId === RANK_HIGH_USER) + 1;
  const expectedLowRank = all.findIndex((u) => u.userId === RANK_LOW_USER) + 1;
  assert.equal(db.getUserRank(RANK_HIGH_USER).rank, expectedHighRank);
  assert.equal(db.getUserRank(RANK_LOW_USER).rank, expectedLowRank);
});
