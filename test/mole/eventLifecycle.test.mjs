// Lifecycle guards: a stale LIVE status, an unpaid "completed" giveaway, or an ended giveaway
// with no results note must fail here instead of reaching the events page.
import test from "node:test";
import assert from "node:assert/strict";
import { EVENTS, EVENT_STATUSES, EVENT_TYPES, validateEventRecord } from "../../src/mole/eventsData.js";

const NOW = Date.parse("2026-12-04T00:00:00Z");
const base = { id: "x", title: "X", type: EVENT_TYPES.GIVEAWAY, startIso: "2026-08-01T00:00:00Z", endIso: "2026-10-01T00:00:00Z", evidence: [], results: { summary: "", winners: null, payoutStatus: "not-applicable" } };

test("every real event record passes the lifecycle guards today", () => {
  for (const e of EVENTS) assert.deepEqual(validateEventRecord(e).errors, [], e.id);
});

test("a LIVE event past its end is an error (the Aug-Oct 2026 draw)", () => {
  assert.ok(validateEventRecord({ ...base, status: EVENT_STATUSES.LIVE }, NOW).errors.includes("live_after_end"));
  assert.ok(!validateEventRecord({ ...base, status: EVENT_STATUSES.LIVE }, Date.parse("2026-09-01T00:00:00Z")).errors.includes("live_after_end"));
});

test("a completed giveaway needs winners and a paid payout", () => {
  const done = { ...base, status: EVENT_STATUSES.COMPLETED, evidence: [{ label: "draw", url: "https://example.invalid" }] };
  assert.ok(validateEventRecord(done, NOW).errors.includes("completed_giveaway_requires_winners_and_payment"));
  const paid = { ...done, results: { summary: "drawn", winners: ["w"], payoutStatus: "paid" } };
  assert.deepEqual(validateEventRecord(paid, NOW).errors, []);
});

test("an ended giveaway that is not completed must say what happened", () => {
  assert.ok(validateEventRecord({ ...base, status: EVENT_STATUSES.POSTPONED }, NOW).errors.includes("ended_giveaway_requires_results_note"));
  assert.deepEqual(validateEventRecord({ ...base, status: EVENT_STATUSES.POSTPONED, results: { ...base.results, summary: "Closed, draw pending." } }, NOW).errors, []);
});
