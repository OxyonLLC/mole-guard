// Pure-function tests for the Version 2.1 Proof of Value engine. These only
// exercise combineProofOfValue/sqrtScale/etc — no quiz/faucet/games/wallet
// storage is touched, matching src/quiz/platform-stats.js's test convention
// of testing the scoring math independent of I/O.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  combineProofOfValue,
  sqrtScale,
  tierForScore,
  tierProgress,
  verificationSubScore,
  computeStreakMultiplier,
  POV_WEIGHTS,
} from '../../src/mole/proofOfValue.js';

const EMPTY_SIGNALS = {
  quiz: { lifetimePoints: 0, currentStreak: 0, bestStreak: 0 },
  faucet: { confirmedClaims: 0, totalClaims: 0 },
  games: { totalClaims: 0, totalPayout: 0 },
  verification: { verified: false, wallet: null },
};

describe('proofOfValue: sqrtScale', () => {
  test('zero value is zero', () => {
    assert.equal(sqrtScale(0, 100), 0);
  });

  test('value at the cap is exactly 100', () => {
    assert.equal(sqrtScale(100, 100), 100);
  });

  test('a value beyond the cap is clamped to 100, never over', () => {
    assert.equal(sqrtScale(10_000, 100), 100);
  });

  test('diminishing returns: doubling a small value less than doubles the score', () => {
    const a = sqrtScale(10, 1000);
    const b = sqrtScale(20, 1000);
    assert.ok(b > a);
    assert.ok(b < a * 2);
  });

  test('a non-positive cap never divides by zero or returns NaN/Infinity', () => {
    assert.equal(sqrtScale(50, 0), 0);
    assert.equal(sqrtScale(50, -10), 0);
  });

  test('negative or garbage input is treated as zero, never a negative score', () => {
    assert.equal(sqrtScale(-50, 100), 0);
    assert.equal(sqrtScale(NaN, 100), 0);
    assert.equal(sqrtScale(undefined, 100), 0);
  });
});

describe('proofOfValue: tierForScore', () => {
  test('bands are contiguous from 0 to 100 with no gaps', () => {
    assert.equal(tierForScore(0), 'Newcomer');
    assert.equal(tierForScore(19), 'Newcomer');
    assert.equal(tierForScore(20), 'Participant');
    assert.equal(tierForScore(44), 'Participant');
    assert.equal(tierForScore(45), 'Contributor');
    assert.equal(tierForScore(69), 'Contributor');
    assert.equal(tierForScore(70), 'Pillar');
    assert.equal(tierForScore(89), 'Pillar');
    assert.equal(tierForScore(90), 'Legend');
    assert.equal(tierForScore(100), 'Legend');
  });
});

describe('proofOfValue: verificationSubScore', () => {
  test('currently verified gets full credit', () => {
    assert.equal(verificationSubScore({ verified: true, wallet: 'abc' }), 100);
  });

  test('a wallet on file but expired gets partial credit, not zero', () => {
    assert.equal(verificationSubScore({ verified: false, wallet: 'abc' }), 40);
  });

  test('never linked gets zero', () => {
    assert.equal(verificationSubScore({ verified: false, wallet: null }), 0);
    assert.equal(verificationSubScore(undefined), 0);
  });
});

describe('proofOfValue: computeStreakMultiplier', () => {
  test('no streak is a 1.0x (no-op) multiplier', () => {
    assert.equal(computeStreakMultiplier(0), 1);
    assert.equal(computeStreakMultiplier(undefined), 1);
  });

  test('a small streak adds a proportional small bonus', () => {
    assert.equal(computeStreakMultiplier(5), 1.025);
  });

  test('the bonus is capped so a huge streak cannot dominate the score', () => {
    assert.equal(computeStreakMultiplier(1000), 1.10);
  });
});

describe('proofOfValue: combineProofOfValue', () => {
  test('a brand-new user with zero activity anywhere scores 0, tier Newcomer', () => {
    const result = combineProofOfValue(EMPTY_SIGNALS);
    assert.equal(result.score, 0);
    assert.equal(result.tier, 'Newcomer');
    assert.equal(result.streakMultiplier, 1);
  });

  test('the four weights sum to 1 (balanced ~25% each, per confirmed product decision)', () => {
    const sum = Object.values(POV_WEIGHTS).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    assert.equal(POV_WEIGHTS.quiz, 0.25);
    assert.equal(POV_WEIGHTS.faucet, 0.25);
    assert.equal(POV_WEIGHTS.games, 0.25);
    assert.equal(POV_WEIGHTS.verification, 0.25);
  });

  test('a user maxed out on every input scores 100 regardless of streak (clamped, never over 100)', () => {
    const result = combineProofOfValue({
      quiz: { lifetimePoints: 999_999, currentStreak: 999, bestStreak: 999 },
      faucet: { confirmedClaims: 999, totalClaims: 999 },
      games: { totalClaims: 999, totalPayout: 999 },
      verification: { verified: true, wallet: 'abc' },
    });
    assert.equal(result.score, 100);
    assert.equal(result.tier, 'Legend');
  });

  test('activity in only one of the four systems still produces a nonzero, proportionate score', () => {
    const result = combineProofOfValue({
      ...EMPTY_SIGNALS,
      verification: { verified: true, wallet: 'abc' },
    });
    // verification alone contributes its full 25% weight, nothing else does.
    assert.equal(result.baseScore, 25);
    assert.equal(result.score, 25);
  });

  test('the breakdown surfaces a sub-score plus the raw signal for every component', () => {
    const result = combineProofOfValue({
      quiz: { lifetimePoints: 1000, currentStreak: 3, bestStreak: 10 },
      faucet: { confirmedClaims: 5, totalClaims: 6 },
      games: { totalClaims: 10, totalPayout: 42.5 },
      verification: { verified: true, wallet: 'abc' },
    });
    assert.ok(result.breakdown.quiz.subScore > 0);
    assert.equal(result.breakdown.quiz.lifetimePoints, 1000);
    assert.ok(result.breakdown.faucet.subScore > 0);
    assert.equal(result.breakdown.faucet.confirmedClaims, 5);
    assert.ok(result.breakdown.games.subScore > 0);
    assert.equal(result.breakdown.games.totalPayout, 42.5);
    assert.equal(result.breakdown.verification.subScore, 100);
  });

  test('a real streak nudges the final score above the unmultiplied base, without changing the base itself', () => {
    const noStreak = combineProofOfValue({
      ...EMPTY_SIGNALS,
      quiz: { lifetimePoints: 1000, currentStreak: 0, bestStreak: 0 },
    });
    const withStreak = combineProofOfValue({
      ...EMPTY_SIGNALS,
      quiz: { lifetimePoints: 1000, currentStreak: 10, bestStreak: 10 },
    });
    assert.equal(noStreak.baseScore, withStreak.baseScore);
    assert.ok(withStreak.score >= noStreak.score);
    assert.equal(withStreak.streakMultiplier, 1.05);
  });

  test('is pure — the same input always produces the same output, no shared mutable state', () => {
    const input = {
      quiz: { lifetimePoints: 250, currentStreak: 2, bestStreak: 4 },
      faucet: { confirmedClaims: 3, totalClaims: 3 },
      games: { totalClaims: 1, totalPayout: 5 },
      verification: { verified: false, wallet: 'abc' },
    };
    const a = combineProofOfValue(input);
    const b = combineProofOfValue(input);
    assert.deepEqual(a, b);
  });
});

describe('proofOfValue: tierProgress (Version 2.3)', () => {
  test('reuses the exact same tier bands tierForScore() uses — no second threshold set', () => {
    assert.equal(tierProgress(0).tier, tierForScore(0));
    assert.equal(tierProgress(55).tier, tierForScore(55));
    assert.equal(tierProgress(100).tier, tierForScore(100));
  });

  test('reports the next tier and exact points remaining', () => {
    const result = tierProgress(30);
    assert.equal(result.tier, 'Participant');
    assert.equal(result.nextTier, 'Contributor');
    assert.equal(result.pointsToNextTier, 15);
  });

  test('at the top tier (Legend), there is no next tier and 0 points remaining', () => {
    const result = tierProgress(95);
    assert.equal(result.tier, 'Legend');
    assert.equal(result.nextTier, null);
    assert.equal(result.pointsToNextTier, 0);
  });

  test('exactly at a tier boundary counts as already in that tier, not "0 points from itself"', () => {
    const result = tierProgress(45);
    assert.equal(result.tier, 'Contributor');
    assert.equal(result.nextTier, 'Pillar');
    assert.equal(result.pointsToNextTier, 25);
  });

  test('out-of-range/garbage scores are clamped, never negative or NaN', () => {
    assert.equal(tierProgress(-50).tier, 'Newcomer');
    assert.equal(tierProgress(-50).pointsToNextTier, 20);
    assert.equal(tierProgress(500).tier, 'Legend');
    assert.equal(tierProgress(NaN).tier, 'Newcomer');
  });
});
