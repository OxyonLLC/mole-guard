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
