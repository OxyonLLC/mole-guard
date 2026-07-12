// Pure-function tests for the Version 2.2 dashboard milestone derivation.
// No I/O — matches the test convention already used for platform-stats.js
// and proofOfValue.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeMilestones } from '../../src/mole/milestones.js';

const NONE = {
  verified: false,
  questionWins: 0,
  quizLifetimePoints: 0,
  faucetConfirmedClaims: 0,
  gameTotalClaims: 0,
  povTier: 'Newcomer',
};

function findMilestone(items, id) {
  return items.find((m) => m.id === id);
}

describe('milestones: computeMilestones', () => {
  test('a brand-new user has every milestone unachieved', () => {
    const items = computeMilestones(NONE);
    assert.ok(items.length > 0);
    assert.ok(items.every((m) => m.achieved === false));
  });

  test('each milestone flips independently based on its own signal', () => {
    assert.equal(findMilestone(computeMilestones({ ...NONE, verified: true }), 'wallet_verified').achieved, true);
    assert.equal(findMilestone(computeMilestones({ ...NONE, questionWins: 1 }), 'first_quiz_completed').achieved, true);
    assert.equal(findMilestone(computeMilestones({ ...NONE, faucetConfirmedClaims: 1 }), 'first_faucet_claim').achieved, true);
    assert.equal(findMilestone(computeMilestones({ ...NONE, gameTotalClaims: 1 }), 'first_game_reward').achieved, true);
  });

  test('unrelated signals do not cross-trigger other milestones', () => {
    const items = computeMilestones({ ...NONE, verified: true });
    assert.equal(findMilestone(items, 'first_quiz_completed').achieved, false);
    assert.equal(findMilestone(items, 'first_faucet_claim').achieved, false);
    assert.equal(findMilestone(items, 'first_game_reward').achieved, false);
  });

  test('pov_contributor is achieved for Contributor, Pillar, and Legend tiers, not Newcomer/Participant', () => {
    assert.equal(findMilestone(computeMilestones({ ...NONE, povTier: 'Newcomer' }), 'pov_contributor').achieved, false);
    assert.equal(findMilestone(computeMilestones({ ...NONE, povTier: 'Participant' }), 'pov_contributor').achieved, false);
    assert.equal(findMilestone(computeMilestones({ ...NONE, povTier: 'Contributor' }), 'pov_contributor').achieved, true);
    assert.equal(findMilestone(computeMilestones({ ...NONE, povTier: 'Pillar' }), 'pov_contributor').achieved, true);
    assert.equal(findMilestone(computeMilestones({ ...NONE, povTier: 'Legend' }), 'pov_contributor').achieved, true);
  });

  test('quiz point thresholds are independently achieved as lifetime points cross each one', () => {
    const under = computeMilestones({ ...NONE, quizLifetimePoints: 499 });
    assert.equal(findMilestone(under, 'quiz_points_500').achieved, false);
    assert.equal(findMilestone(under, 'quiz_points_2000').achieved, false);

    const mid = computeMilestones({ ...NONE, quizLifetimePoints: 500 });
    assert.equal(findMilestone(mid, 'quiz_points_500').achieved, true);
    assert.equal(findMilestone(mid, 'quiz_points_2000').achieved, false);

    const high = computeMilestones({ ...NONE, quizLifetimePoints: 2000 });
    assert.equal(findMilestone(high, 'quiz_points_500').achieved, true);
    assert.equal(findMilestone(high, 'quiz_points_2000').achieved, true);
  });

  test('a heavy long-term user has every milestone achieved', () => {
    const items = computeMilestones({
      verified: true,
      questionWins: 500,
      quizLifetimePoints: 50_000,
      faucetConfirmedClaims: 200,
      gameTotalClaims: 300,
      povTier: 'Legend',
    });
    assert.ok(items.every((m) => m.achieved === true));
  });

  test('missing input fields default safely instead of throwing', () => {
    assert.doesNotThrow(() => computeMilestones());
    assert.doesNotThrow(() => computeMilestones({}));
  });

  test('every milestone has a stable id and a human label', () => {
    const items = computeMilestones(NONE);
    const ids = new Set();
    for (const m of items) {
      assert.equal(typeof m.id, 'string');
      assert.ok(m.id.length > 0);
      assert.equal(ids.has(m.id), false, `duplicate milestone id: ${m.id}`);
      ids.add(m.id);
      assert.equal(typeof m.label, 'string');
      assert.ok(m.label.length > 0);
    }
  });
});
