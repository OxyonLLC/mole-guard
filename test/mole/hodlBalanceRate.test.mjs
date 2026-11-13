// HODL balance-rate rule (owner decision 2026-11-13): 0.05% of each qualifier's
// balance per week, per-person cap and weekly-pool ceiling kept. Synthetic
// holders only; no store, no chain.
import test from "node:test";
import assert from "node:assert/strict";
import { computeWeeklyAllocation, validateEpoch, buildWeeklySnapshot, LIMITS, DEFAULT_EPOCH_PARAMS } from "../../src/mole/hodlEpochs.js";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const START = Date.UTC(2026, 10, 17);
const epoch = (over = {}) => ({ id: "E1", startMs: START, endMs: START + 13 * WEEK, ...DEFAULT_EPOCH_PARAMS, balanceRatePerWeek: 0.0005, ...over });
const holder = (id, balance, povScore = 50) => ({ discordUserId: `10000000000000000${id}`, payoutWallet: `Wallet${id}`, balance, povScore });

test("0.05% of 1,000,000 is 500 (the owner's example)", () => {
  const r = computeWeeklyAllocation([holder(1, 1_000_000)], epoch());
  assert.equal(r.mode, "balance-rate");
  assert.equal(r.allocations[0].amount, 500);
});

test("same rate for everyone: amounts follow balance, PoV score does not change them", () => {
  const r = computeWeeklyAllocation([holder(1, 10_000, 0), holder(2, 100_000, 95), holder(3, 2_000_000, 40)], epoch());
  assert.deepEqual(r.allocations.map((a) => a.amount), [5, 50, 1000]);
  assert.ok(r.allocations.every((a) => a.multiplier === 1));
});

test("per-person weekly cap still applies (5,000,000 -> 2,500; 50,000,000 -> 2,500)", () => {
  const r = computeWeeklyAllocation([holder(1, 5_000_000), holder(2, 50_000_000)], epoch());
  assert.deepEqual(r.allocations.map((a) => a.amount), [2500, 2500]);
  assert.equal(r.allocations[1].rateAmount, 25_000, "the uncapped figure is recorded for transparency");
});

test("the weekly pool is a ceiling: when the sum exceeds it, everyone scales down equally", () => {
  // 6 holders at the cap = 15,000 wanted vs a 10,000 pool -> each gets 2/3.
  const many = [1, 2, 3, 4, 5, 6].map((i) => holder(i, 5_000_000));
  const r = computeWeeklyAllocation(many, epoch());
  assert.ok(r.totalAllocated <= 10_000);
  assert.ok(r.allocations.every((a) => a.amount === 1666));
  assert.equal(Math.round(r.poolScale * 1000) / 1000, 0.667);
});

test("whole tokens, rounded down; a tiny balance can earn 0", () => {
  const r = computeWeeklyAllocation([holder(1, 1_999)], epoch());
  assert.equal(r.allocations[0].amount, 0);
});

test("an unknown balance earns nothing rather than being guessed", () => {
  const r = computeWeeklyAllocation([holder(1, null)], epoch());
  assert.equal(r.allocations[0].amount, 0);
});

test("validation: the rate must be > 0 and within the governance bound", () => {
  assert.equal(validateEpoch(epoch()).ok, true);
  assert.equal(validateEpoch(epoch({ balanceRatePerWeek: 0 })).ok, false);
  assert.equal(validateEpoch(epoch({ balanceRatePerWeek: -0.001 })).ok, false);
  assert.equal(validateEpoch(epoch({ balanceRatePerWeek: LIMITS.MAX_BALANCE_RATE_PER_WEEK * 2 })).ok, false);
  assert.equal(validateEpoch(epoch({ balanceRatePerWeek: LIMITS.MAX_BALANCE_RATE_PER_WEEK })).ok, true);
});

test("epochs without a rate keep the equal-share rule unchanged", () => {
  const { balanceRatePerWeek, ...equal } = epoch();
  const r = computeWeeklyAllocation([holder(1, 1_000_000), holder(2, 5_000)], equal);
  assert.notEqual(r.mode, "balance-rate");
  assert.equal(r.allocations[0].amount, r.allocations[1].amount, "balance must not affect equal shares");
});

test("the snapshot records the rate, so a past week stays reproducible", () => {
  const s = buildWeeklySnapshot({ epoch: epoch(), participants: [holder(1, 1_000_000)], takenAtMs: START + 1000 });
  assert.equal(s.params.balanceRatePerWeek, 0.0005);
});
