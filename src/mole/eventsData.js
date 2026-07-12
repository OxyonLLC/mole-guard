// Community Events — structured historical/upcoming event records. Single
// source of truth for the /events/ page. See docs/community-events.md for
// the event model, status lifecycle, and evidence rules every record here
// is expected to meet. Static data (no live RPC dependency) — event
// scheduling/results are editorial facts, not derivable from chain state.
//
// Real historical events only — see docs/community-events.md's inspection
// notes for what was searched and what was NOT found (no verified quiz
// tournament, AMA, or hackathon exists yet). Nothing here is invented.

export const EVENT_TYPES = Object.freeze({
  QUIZ_TOURNAMENT: "quiz-tournament",
  AMA: "ama",
  COMMUNITY_MEETUP: "community-meetup",
  GAME_COMPETITION: "game-competition",
  GIVEAWAY: "giveaway",
  SPONSORED_TRIVIA: "sponsored-trivia",
  HACKATHON: "hackathon",
  PARTNERSHIP_EVENT: "partnership-event",
  ANNOUNCEMENT: "announcement",
  // Not in the original minimum list — added because the one real completed
  // "event" this project has evidence for (the Raydium farm) is a liquidity
  // staking program, not a giveaway (giveaway implies unconditional
  // distribution; a farm requires staking LP tokens to earn). Mislabeling it
  // as a "giveaway" would misrepresent how it worked. This is the kind of
  // extension the event model explicitly allows ("may be extensible, but do
  // not over-engineer it") — one type, not a redesign.
  LIQUIDITY_PROGRAM: "liquidity-program",
});

export const EVENT_STATUSES = Object.freeze({
  UPCOMING: "upcoming",
  LIVE: "live",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  POSTPONED: "postponed",
});

/**
 * Quiz tournaments reuse the existing quiz engine's scoring/points entirely —
 * this sub-object is descriptive metadata only (what a tournament's rules
 * ARE), never a second scoring/leaderboard implementation. See
 * docs/community-events.md's "Quiz tournament integration" section for why
 * a true event-scoped leaderboard isn't built this sprint (the quiz system
 * doesn't track per-answer timestamps, only aggregate counters, so
 * date-range-filtered standings aren't derivable from existing data without
 * a real schema change).
 */
function quizTournamentShape(overrides = {}) {
  return {
    eligibleLevels: [],
    scoringRule: "Standard quiz points (no separate tournament scoring engine).",
    leaderboardScope: "cycle",
    rewardRule: "",
    participantEligibility: "",
    resultsStatus: "not-started",
    payoutStatus: "not-applicable",
    ...overrides,
  };
}

/**
 * Real event records only. Every COMPLETED event must carry at least one
 * evidence link (enforced by validateEventRecord) — the same
 * no-unsupported-claim rule partnersData.js already applies to ACTIVE
 * partner status.
 */
export const EVENTS = [
  {
    id: "raydium-farm-2025",
    title: "WinLEW/SOL Raydium Liquidity Farm",
    type: EVENT_TYPES.LIQUIDITY_PROGRAM,
    status: EVENT_STATUSES.COMPLETED,
    startIso: "2025-03-10T00:00:00Z",
    endIso: "2025-06-08T00:00:00Z",
    timezone: "UTC",
    host: "WinLEW",
    partnerId: null,
    description:
      "A 90-day WinLEW/SOL LP staking farm on Raydium. LP providers earned ordinary pool trading fees, and staking LP tokens in the farm additionally shared a scheduled WinLEW reward pool.",
    eligibility: "Anyone who provided WinLEW/SOL liquidity and staked the resulting LP tokens in the farm.",
    rewards: "Owner-supplied historical terms: weekly rewards 290,000 WinLEW, total rewards locked 3,737,386.66 WinLEW over the 90-day duration — not independently re-verified on-chain this sprint (matches the existing ecosystem-support record in src/mole/partnersData.js).",
    rules: "Standard Raydium farm mechanics — reward accrual proportional to staked LP share, for the program's fixed 90-day window.",
    participationUrl: null,
    evidence: [
      { label: "Raydium farm", url: "https://raydium.io/farms/?farmId=5DAWnkAg2FE8Ws9ZbRdSXunc1SupJeaxBid1hX5qXjG9" },
    ],
    results: {
      summary: "Program concluded on schedule at the end of its 90-day window.",
      standingsUrl: null,
      winners: null,
      payoutStatus: "paid",
    },
    quizTournament: null,
    lastUpdatedIso: "2026-07-16",
  },
  {
    id: "2brz-partnership-announcement-2025",
    title: "2BRZ / 2 Brotherz Community Partnership Announcement",
    type: EVENT_TYPES.PARTNERSHIP_EVENT,
    status: EVENT_STATUSES.COMPLETED,
    startIso: "2025-04-01T00:00:00Z",
    endIso: null,
    timezone: "UTC",
    host: "WinLEW",
    partnerId: "2brz",
    description:
      "Public announcement of a community collaboration between WinLEW and 2BRZ (2 Brotherz) — see the linked partner record for the full evidence/claims boundary.",
    eligibility: "N/A — announcement, not a participation event.",
    rewards: "N/A",
    rules: "N/A",
    participationUrl: null,
    evidence: [
      { label: "Partnership announcement (X, April 2025)", url: "https://x.com/LewSales/status/1907618750523736507" },
    ],
    results: {
      summary: "Announcement published; see the linked partner record (src/mole/partnersData.js, id: 2brz) for current status.",
      standingsUrl: null,
      winners: null,
      payoutStatus: "not-applicable",
    },
    quizTournament: null,
    lastUpdatedIso: "2026-07-16",
  },
];

function toMs(iso) {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Pure — required fields, valid enum values, sane date ordering, and the
 * core anti-unsupported-claim rule: a COMPLETED event must have at least
 * one evidence link (an event can't be "confirmed to have happened" on
 * this site with zero public evidence, the same standard partnersData.js
 * already applies to ACTIVE partner status).
 */
export function validateEventRecord(event) {
  const errors = [];
  if (!event?.id) errors.push("missing_id");
  if (!event?.title) errors.push("missing_title");
  if (!Object.values(EVENT_TYPES).includes(event?.type)) errors.push("invalid_type");
  if (!Object.values(EVENT_STATUSES).includes(event?.status)) errors.push("invalid_status");
  if (event?.startIso && event?.endIso && toMs(event.endIso) < toMs(event.startIso)) {
    errors.push("end_before_start");
  }
  const evidenceCount = (event?.evidence || []).length;
  if (event?.status === EVENT_STATUSES.COMPLETED && evidenceCount === 0) {
    errors.push("completed_status_requires_evidence");
  }
  return { ok: errors.length === 0, errors };
}

/** Pure — returns any event ids that appear more than once. */
export function findDuplicateEventIds(events = EVENTS) {
  const seen = new Set();
  const duplicates = new Set();
  for (const event of events) {
    if (seen.has(event.id)) duplicates.add(event.id);
    seen.add(event.id);
  }
  return Array.from(duplicates);
}

export function getEventById(id, events = EVENTS) {
  return events.find((event) => event.id === id) || null;
}

/**
 * Pure — buckets an event into one of the four page sections. An explicit
 * CANCELLED/POSTPONED/COMPLETED status always wins (an organizer's own
 * record of what happened is authoritative). Otherwise the bucket is
 * derived from real time against startIso/endIso, so an event that was
 * marked UPCOMING doesn't keep showing as upcoming forever after its own
 * end date has quietly passed.
 */
export function classifyEventBucket(event, nowMs = Date.now()) {
  if (event?.status === EVENT_STATUSES.CANCELLED) return "cancelled";
  if (event?.status === EVENT_STATUSES.POSTPONED) return "postponed";
  if (event?.status === EVENT_STATUSES.COMPLETED) return "completed";

  const start = toMs(event?.startIso);
  const end = toMs(event?.endIso) || start;
  if (!start) return "upcoming"; // announced but no date set yet — still "coming"
  if (nowMs < start) return "upcoming";
  if (nowMs <= end) return "live";
  return "completed";
}

/** Pure — groups a list of events into the four display buckets. */
export function groupEventsByBucket(events = EVENTS, nowMs = Date.now()) {
  const groups = { upcoming: [], live: [], completed: [], cancelledOrPostponed: [] };
  for (const event of events) {
    const bucket = classifyEventBucket(event, nowMs);
    if (bucket === "cancelled" || bucket === "postponed") groups.cancelledOrPostponed.push(event);
    else groups[bucket].push(event);
  }
  return groups;
}

/** Pure — events referencing a given partner id (for cross-linking, never duplicating partner data). */
export function getEventsForPartner(partnerId, events = EVENTS) {
  return events.filter((event) => event.partnerId === partnerId);
}

export { quizTournamentShape };
