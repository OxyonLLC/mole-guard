// Governance v1.2: per-proposal ballot rules, decided outcomes and a rules lock.
//
// This extends the existing system (governanceData.js records, governanceStore.js votes). It is not a second
// voting system. Every field is optional and defaults to the v1 behaviour, so existing proposals are unchanged:
//   decisionRule        "approval-threshold" (v1: top choice must exceed the approval threshold) | "plurality"
//   allowPurchasedWeight true (v1: Vote Fund weight counts) | false (one eligible participant, one vote)
//   quorumRule          { minVotes, extension?: { days, max } }  + extensionsApplied: [{ endIso, reason }]
//   tieRule             { type: "report" } (v1 default: a tie is reported, never resolved silently)
//                       | { type: "runoff", days }  -> a runoff proposal (runoffOf) between the tied leaders
//   rulesHash / rulesPublishedIso  -> required for any proposal with a voting window: the fingerprint of the rules
//                       above, published BEFORE voting opens. If the rules are edited later, the hash no longer
//                       matches and validation fails, so rules cannot change silently after a ballot opens.
// Server-only (node:crypto). Pure apart from the hash; never touches storage.
import { createHash } from "node:crypto";

export const DECISION_RULES = Object.freeze({ APPROVAL_THRESHOLD: "approval-threshold", PLURALITY: "plurality" });
export const TIE_RULES = Object.freeze({ REPORT: "report", RUNOFF: "runoff" });
export const OUTCOMES = Object.freeze({
  NOT_A_BALLOT: "not-a-ballot",
  NO_VOTES: "no-votes",
  QUORUM_NOT_MET: "quorum-not-met",
  TIE: "tie",
  WINNER: "winner",
  PASSED: "passed",
  NOT_PASSED: "not-passed",
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** The rules a proposal votes under, with v1 defaults filled in. */
export function resolveBallotRules(proposal) {
  const ext = proposal?.quorumRule?.extension;
  return {
    governanceMode: proposal?.governanceMode ?? null,
    decisionRule: proposal?.decisionRule || DECISION_RULES.APPROVAL_THRESHOLD,
    allowPurchasedWeight: proposal?.allowPurchasedWeight !== false,
    countBasis: proposal?.allowPurchasedWeight === false ? "votes" : "weight",
    quorumMinVotes: Number(proposal?.quorumRule?.minVotes || 0),
    quorumExtension: ext ? { days: Number(ext.days), max: Number(ext.max ?? 1) } : null,
    tieRule: proposal?.tieRule?.type === TIE_RULES.RUNOFF
      ? { type: TIE_RULES.RUNOFF, days: Number(proposal.tieRule.days) }
      : { type: TIE_RULES.REPORT },
    approvalThresholdOverride: proposal?.approvalThresholdOverride ?? null,
    runoffOf: proposal?.runoffOf ?? null,
  };
}

export function allowsPurchasedWeight(proposal) {
  return resolveBallotRules(proposal).allowPurchasedWeight;
}

/** The end of voting including any applied quorum extensions (each must follow the declared policy). */
export function effectiveVotingEndIso(proposal) {
  const applied = Array.isArray(proposal?.quorumRule?.extensionsApplied) ? proposal.quorumRule.extensionsApplied : [];
  return applied.length ? applied[applied.length - 1].endIso : (proposal?.votingEndIso ?? null);
}

/** The fields the rules hash covers: everything a voter relies on when deciding to vote. */
function lockedFields(proposal) {
  return {
    id: proposal?.id ?? null,
    title: proposal?.title ?? null,
    category: proposal?.category ?? null,
    choices: proposal?.choices ?? null,
    votingStartIso: proposal?.votingStartIso ?? null,
    votingEndIso: proposal?.votingEndIso ?? null,
    snapshotAtIso: proposal?.snapshotAtIso ?? null,
    eligibilityRule: proposal?.eligibilityRule ?? null,
    rules: resolveBallotRules(proposal),
  };
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The exact text the fingerprint is computed from. Published by the API so ANYONE can recompute the fingerprint
 * (sha256 of this UTF-8 string) and compare it with the copy posted publicly before voting opened. Detection inside
 * the code alone is not enough: whoever edits the rules can also edit the stored hash. The independent check is the
 * public copy, which a later edit cannot change.
 */
export function ballotRulesCanonical(proposal) {
  return canonical(lockedFields(proposal));
}

export function ballotRulesFingerprint(proposal) {
  return `sha256:${createHash("sha256").update(ballotRulesCanonical(proposal), "utf8").digest("hex")}`;
}

/** Plain-language rules for the public page and API, shown before voting begins. */
export function describeBallotRules(proposal) {
  const r = resolveBallotRules(proposal);
  const lines = [];
  lines.push(r.allowPurchasedWeight
    ? "Each eligible participant has one free vote; Vote Fund weight applies under the standard governance rules."
    : "One eligible participant, one vote. Vote Fund weighting does not apply to this ballot.");
  lines.push(r.decisionRule === DECISION_RULES.PLURALITY
    ? "The option with the most valid votes wins."
    : "The leading option must exceed the approval threshold to pass.");
  if (r.quorumMinVotes > 0) lines.push(`At least ${r.quorumMinVotes} unique eligible voters are required.`);
  if (r.quorumExtension) {
    lines.push(`If turnout is below the minimum, voting is extended once by ${r.quorumExtension.days} days; if it is still below, the result is published as advisory feedback, not a community decision.`);
  }
  lines.push(r.tieRule.type === TIE_RULES.RUNOFF
    ? `An exact tie for first place goes to a ${r.tieRule.days}-day runoff between the tied options.`
    : "An exact tie for first place is reported as a tie; no option is chosen automatically.");
  if (r.governanceMode === "advisory") lines.push("This ballot is advisory: it guides what we prioritise; it does not execute anything.");
  return lines;
}

/**
 * The decided outcome from tallies. Never picks among tied leaders.
 * `counts` = votes (one per voter) or weight, per the proposal's countBasis.
 */
export function decideOutcome({ proposal, votesByChoice, weightByChoice, voters, threshold, nowMs = Date.now() }) {
  const rules = resolveBallotRules(proposal);
  const end = effectiveVotingEndIso(proposal);
  const final = end ? nowMs > Date.parse(end) : false;
  const base = { decisionRule: rules.decisionRule, countBasis: rules.countBasis, final, effectiveVotingEndIso: end };
  if (!Array.isArray(proposal?.choices) || proposal.choices.length < 2) return { ...base, status: OUTCOMES.NOT_A_BALLOT, leaders: [], tied: false };

  const counts = rules.countBasis === "votes" ? votesByChoice : weightByChoice;
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  const top = Math.max(0, ...proposal.choices.map((c) => counts[c] || 0));
  const leaders = top > 0 ? proposal.choices.filter((c) => (counts[c] || 0) === top) : [];
  const tied = leaders.length > 1;
  const quorumMet = voters >= rules.quorumMinVotes;
  const out = { ...base, leaders, tied, topCount: top, totalCounted: total, quorumMet, quorumMinVotes: rules.quorumMinVotes };

  if (voters === 0) return { ...out, status: OUTCOMES.NO_VOTES };
  if (!quorumMet) {
    const used = Array.isArray(proposal?.quorumRule?.extensionsApplied) ? proposal.quorumRule.extensionsApplied.length : 0;
    const canExtend = !!rules.quorumExtension && used < rules.quorumExtension.max;
    return {
      ...out,
      status: OUTCOMES.QUORUM_NOT_MET,
      nextStep: canExtend ? { action: "extend", days: rules.quorumExtension.days } : { action: "publish-as-advisory-feedback" },
    };
  }
  if (rules.decisionRule === DECISION_RULES.PLURALITY) {
    if (tied) {
      return {
        ...out,
        status: OUTCOMES.TIE,
        nextStep: rules.tieRule.type === TIE_RULES.RUNOFF
          ? { action: "runoff", choices: leaders, days: rules.tieRule.days }
          : { action: "report-tie" },
      };
    }
    return { ...out, status: OUTCOMES.WINNER, winner: leaders[0] };
  }
  // v1 approval threshold. A tie can never pass (each tied leader has at most half), and is reported as such.
  const passed = !tied && total > 0 && top / total > threshold;
  return { ...out, status: passed ? OUTCOMES.PASSED : OUTCOMES.NOT_PASSED, winner: passed ? leaders[0] : null, threshold };
}

/** Rule-level validation, in addition to governanceData.validateProposalRecord. */
export function validateBallotRules(proposal, proposals = []) {
  const errors = [];
  const r = resolveBallotRules(proposal);
  if (!Object.values(DECISION_RULES).includes(r.decisionRule)) errors.push("invalid_decision_rule");
  if (proposal?.tieRule && !Object.values(TIE_RULES).includes(proposal.tieRule.type)) errors.push("invalid_tie_rule");
  if (r.tieRule.type === TIE_RULES.RUNOFF && !(r.tieRule.days > 0)) errors.push("runoff_needs_days");
  if (r.quorumExtension && !(r.quorumExtension.days > 0 && r.quorumExtension.max >= 1)) errors.push("invalid_quorum_extension");

  // Extensions must follow the declared policy exactly: allowed, within the maximum, each one `days` long.
  const applied = Array.isArray(proposal?.quorumRule?.extensionsApplied) ? proposal.quorumRule.extensionsApplied : [];
  if (applied.length) {
    if (!r.quorumExtension) errors.push("extension_not_declared");
    else if (applied.length > r.quorumExtension.max) errors.push("too_many_extensions");
    let prev = Date.parse(proposal?.votingEndIso);
    for (const e of applied) {
      const at = Date.parse(e?.endIso);
      if (r.quorumExtension && at - prev !== r.quorumExtension.days * DAY_MS) errors.push("extension_length_mismatch");
      prev = at;
    }
  }

  // Rules lock: a proposal with a voting window must carry the fingerprint of its rules, published before voting.
  if (proposal?.votingStartIso) {
    if (!proposal.rulesHash) errors.push("rules_hash_required");
    else if (proposal.rulesHash !== ballotRulesFingerprint(proposal)) errors.push("rules_changed_after_publication");
    if (!proposal.rulesPublishedIso) errors.push("rules_published_iso_required");
    else if (Date.parse(proposal.rulesPublishedIso) > Date.parse(proposal.votingStartIso)) errors.push("rules_published_after_voting_opened");
  }

  // Runoffs: only between options of the parent, which must declare a runoff tie rule, after the parent closes.
  if (proposal?.runoffOf) {
    const parent = proposals.find((p) => p.id === proposal.runoffOf);
    if (!parent) errors.push("runoff_parent_missing");
    else {
      const pr = resolveBallotRules(parent);
      if (pr.tieRule.type !== TIE_RULES.RUNOFF) errors.push("parent_has_no_runoff_rule");
      if (!(Array.isArray(proposal.choices) && proposal.choices.every((c) => (parent.choices || []).includes(c)))) errors.push("runoff_choices_not_from_parent");
      const parentEnd = Date.parse(effectiveVotingEndIso(parent));
      if (Date.parse(proposal.votingStartIso) < parentEnd) errors.push("runoff_starts_before_parent_closes");
      if (pr.tieRule.type === TIE_RULES.RUNOFF && Date.parse(proposal.votingEndIso) - Date.parse(proposal.votingStartIso) !== pr.tieRule.days * DAY_MS) {
        errors.push("runoff_length_mismatch");
      }
      if (proposal.allowPurchasedWeight !== parent.allowPurchasedWeight) errors.push("runoff_weighting_differs_from_parent");
      // Owner decisions 2026-12-05: a runoff needs the same minimum turnout as its parent; a runoff is never extended
      // (short turnout -> advisory feedback); a tied runoff is reported; there is no runoff of a runoff. No random
      // selection or maintainer tiebreak exists anywhere in this module.
      if (r.quorumMinVotes !== pr.quorumMinVotes) errors.push("runoff_quorum_differs_from_parent");
      if (r.quorumExtension) errors.push("runoff_cannot_be_extended");
      if (r.tieRule.type !== TIE_RULES.REPORT) errors.push("runoff_ties_must_be_reported");
      if (parent.runoffOf) errors.push("runoff_of_a_runoff_not_allowed");
    }
  }
  return { ok: errors.length === 0, errors };
}
