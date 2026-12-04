// Public commitments: classified, never "not-applicable" while owed, never completed before paid.
import test from "node:test";
import assert from "node:assert/strict";
import { EVENTS, EVENT_TYPES, EVENT_STATUSES } from "../../src/mole/eventsData.js";
import { lifecycleWarnings, obligationErrors, outstandingCommitments } from "../../src/mole/eventObligations.js";

const NOW = Date.parse("2026-12-04T22:00:00Z");

test("every giveaway declares what it publicly promised", () => {
  for (const e of EVENTS.filter((x) => x.type === EVENT_TYPES.GIVEAWAY)) assert.ok(e.obligation, `${e.id} has no obligation`);
});

test("no event record has an obligation error", () => {
  for (const e of EVENTS) assert.deepEqual(obligationErrors(e), [], e.id);
});

test("the Aug-Oct draw is reported as owed, with its missed snapshot and unpublished procedure", () => {
  const row = outstandingCommitments(EVENTS, NOW).find((r) => r.id === "buy-hodl-or-lp-campaign-2026");
  assert.equal(row.state, "owed"); assert.equal(row.amount, 1000000);
  assert.ok(row.warnings.includes("closing_snapshot_overdue"));
  assert.ok(row.warnings.includes("draw_procedure_unpublished"));
  assert.ok(row.warnings.includes("obligation_overdue_14d"));
});

const base = { id: "g", title: "Draw", type: EVENT_TYPES.GIVEAWAY, endIso: "2026-10-01T00:00:00Z", rewards: "random draw", evidence: [], results: { payoutStatus: "pending" } };

test("committed but marked not-applicable is an error", () => {
  const e = { ...base, obligation: { kind: "committed", amount: 1, state: "owed" }, results: { payoutStatus: "not-applicable" } };
  assert.ok(obligationErrors(e).includes("committed_reward_marked_not_applicable"));
});

test("completed before the obligation is paid is an error", () => {
  const e = { ...base, status: EVENT_STATUSES.COMPLETED, obligation: { kind: "committed", amount: 1, state: "owed" } };
  assert.ok(obligationErrors(e).includes("completed_before_obligation_paid"));
});

test("paid needs payment evidence", () => {
  assert.ok(obligationErrors({ ...base, obligation: { kind: "committed", state: "paid" } }).includes("paid_obligation_without_payment_evidence"));
  assert.deepEqual(obligationErrors({ ...base, obligation: { kind: "committed", state: "paid", evidence: [{ signature: "x" }] } }), []);
});

test("an unclassified giveaway is flagged", () => {
  assert.deepEqual(lifecycleWarnings({ ...base, endIso: null }, NOW), ["unclassified_commitment"]);
});

test("a scheduled obligation is not overdue before its date plus grace", () => {
  const e = { ...base, endIso: null, obligation: { kind: "per-participant", amount: 10, dueIso: "2026-12-07T00:00:00Z", state: "scheduled", verified: "x" } };
  assert.deepEqual(lifecycleWarnings(e, NOW), []);
  assert.ok(lifecycleWarnings(e, Date.parse("2026-12-30T00:00:00Z")).includes("obligation_overdue_14d"));
});

test("every outstanding commitment says when its state was last verified", () => {
  for (const r of outstandingCommitments(EVENTS, NOW)) assert.ok(!r.warnings.includes("state_not_verified"), r.id);
});

test("an unknown historical status is reported, never assumed paid or unpaid", () => {
  const e = { ...base, endIso: null, obligation: { kind: "committed", amount: 1, state: "unknown", verified: "x" } };
  assert.ok(lifecycleWarnings(e, NOW).includes("historical_status_unknown"));
  assert.deepEqual(obligationErrors({ ...e, results: { payoutStatus: "unknown" } }), []);
});
