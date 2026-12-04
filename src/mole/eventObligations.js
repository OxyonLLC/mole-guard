// Publicly promised obligations attached to events, kept apart from technical tasks.
//
// A giveaway carries an optional `obligation` describing what was PROMISED in public:
//   kind   "committed" | "conditional" | "per-participant" | "unspecified"
//   amount, token, trigger (for conditional), dueIso (when it is due), state:
//   "owed" | "scheduled" | "pending-trigger" | "paid" | "unknown"   (+ evidence[] once paid)
//   and `verified`: when and how the state was last established (a trigger is only "pending" if checked).
// and optionally `closingSnapshot: { dueIso, slot, sha256 }` and `drawProcedureUrl`.
//
// Everything here is pure and read-only: it REPORTS what is owed and what is overdue. It never pays,
// selects, or changes anything. Financial actions stay with the owner.
import { EVENT_STATUSES, EVENT_TYPES } from "./eventsData.js";

const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : null; };

/** Advisory findings for one event; empty when nothing needs attention. */
export function lifecycleWarnings(event, nowMs = Date.now()) {
  const w = [];
  if (event?.type !== EVENT_TYPES.GIVEAWAY) return w;
  const o = event.obligation;
  const end = ms(event.endIso);
  const ended = end !== null && nowMs > end;
  if (!o) w.push("unclassified_commitment");
  if (o?.state === "unknown") w.push("historical_status_unknown");
  if (o && o.state !== "paid" && !o.verified) w.push("state_not_verified");
  const snap = event.closingSnapshot;
  if (snap && ms(snap.dueIso) !== null && nowMs > ms(snap.dueIso) && !snap.slot) w.push("closing_snapshot_overdue");
  if (o?.kind === "committed" && o.state !== "paid" && ended && !event.drawProcedureUrl && /draw|random/i.test(`${event.title} ${event.rewards}`)) {
    w.push("draw_procedure_unpublished");
  }
  if (o && o.state !== "paid" && ms(o.dueIso) !== null && nowMs > ms(o.dueIso) + 14 * 86400_000) w.push("obligation_overdue_14d");
  if (o?.state === "paid" && !(event.evidence || []).length) w.push("paid_without_evidence");
  return w;
}

/** Hard errors: states that are always wrong. Used by tests (CI), never at request time. */
export function obligationErrors(event) {
  const e = [];
  const o = event?.obligation;
  if (!o) return e;
  if (o.kind === "committed" && o.state !== "paid" && event.results?.payoutStatus === "not-applicable") {
    e.push("committed_reward_marked_not_applicable");
  }
  if (event.status === EVENT_STATUSES.COMPLETED && o.kind !== "unspecified" && o.state !== "paid") {
    e.push("completed_before_obligation_paid");
  }
  if (o.state === "paid" && !(o.evidence || []).length) e.push("paid_obligation_without_payment_evidence");
  return e;
}

/** Every publicly promised obligation that is not yet paid, with its warnings. */
export function outstandingCommitments(events, nowMs = Date.now()) {
  return events
    .filter((ev) => ev.type === EVENT_TYPES.GIVEAWAY && ev.obligation?.state !== "paid")
    .map((ev) => ({
      id: ev.id, title: ev.title, status: ev.status,
      kind: ev.obligation?.kind || "unclassified", amount: ev.obligation?.amount ?? null, token: ev.obligation?.token ?? null,
      state: ev.obligation?.state || "unclassified", dueIso: ev.obligation?.dueIso || null,
      warnings: lifecycleWarnings(ev, nowMs),
    }));
}
