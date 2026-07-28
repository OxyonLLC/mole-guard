import { createRequire } from "module";
import { getRewardSummary } from "./rewardHistory.js";
import { getClaimHistoryForUser } from "../faucet/claimStore.js";
import { getLinkedWalletRecord, getWalletVerificationStatus } from "./walletLink.js";

const require = createRequire(import.meta.url);
const quizDb = require("../quiz/db.js");

// Version 2.1 — Proof of Value: a single, unified, INFORMATIONAL participation
// score across Quiz, Faucet, Games, and Wallet Verification. Never touches any
// payout-eligible field (quiz points/cycles, faucet claims, game payouts) —
// it only reads them. Computed on read (no persisted/synced score field), so
// it can never drift out of sync with the systems that feed it.
//
// Weighting confirmed balanced across all four inputs (~25% each), with a
// small streak-based multiplier layered on top. Both are tunable constants
// below, not hardcoded into the scoring logic itself.
export const POV_WEIGHTS = Object.freeze({
  quiz: 0.25,
  faucet: 0.25,
  games: 0.25,
  verification: 0.25,
});

// Diminishing-returns caps: the value at which a component's sub-score hits
// 100. Chosen from what "strong, sustained participation" looks like for
// each system (faucet/games are cooldown- or round-gated, so their caps are
// much smaller numbers than quiz points). Sqrt scaling means the first units
// of participation matter most, and no one is hard-capped out of the score.
//
// Version 2.4 (2026-07-19): caps raised ~5-6x and tier floors lifted after
// the owner reached Legend within the first week of playing — the old caps
// (5000/30/50, Legend at 80) measured "showed up," not sustained value.
// With these numbers, maxing faucet takes ~5 months of daily claims
// (cooldown-gated), and a strong first week lands mid-Contributor. The
// sqrt curve is unchanged on purpose: early participation should still
// feel rewarding — it's the top that needed to move, not the bottom.
const CAPS = Object.freeze({
  quizLifetimePoints: 25000,
  faucetConfirmedClaims: 150,
  gameClaims: 300,
});

// Max bonus a streak can add on top of the base score, and how much streak
// "credit" each consecutive correct answer is worth toward that cap.
// v2.4: halved both — a single good quiz session (15-20 answers) maxing the
// multiplier made the streak a one-day rubber stamp instead of a habit.
const STREAK_MAX_BONUS = 0.10;
const STREAK_PER_POINT = 0.005;

// Exported so consumers (milestones.js) can derive tier floors from the one
// real list instead of re-declaring a number that then drifts.
export const TIERS = Object.freeze([
  { min: 90, label: "Legend" },
  { min: 70, label: "Pillar" },
  { min: 45, label: "Contributor" },
  { min: 20, label: "Participant" },
  { min: 0, label: "Newcomer" },
]);

export function sqrtScale(value, cap) {
  const v = Math.max(0, Number(value) || 0);
  if (!(cap > 0)) return 0;
  return Math.min(100, 100 * Math.sqrt(v / cap));
}

export function tierForScore(score) {
  return TIERS.find((t) => score >= t.min)?.label || "Newcomer";
}

// v3.4 — the one deliberate exception to "PoV never touches a payout-eligible
// field": a small, capped reward multiplier by tier, applied at each
// system's own payout chokepoint (faucet/service.js, quiz/db.js,
// rewardRules.js), never here. Kept at the same order of magnitude as the
// existing quiz streak bonus (STREAK_MAX_BONUS above, +10%) on purpose — a
// participation nudge, not a wealth multiplier. Newcomer/Participant get
// nothing; the bonus only starts once a user is a genuine Contributor.
export const POV_REWARD_MULTIPLIERS = Object.freeze({
  Legend: 1.12,
  Pillar: 1.08,
  Contributor: 1.05,
  Participant: 1,
  Newcomer: 1,
});

export function povRewardMultiplier(tier) {
  return POV_REWARD_MULTIPLIERS[tier] ?? 1;
}

/**
 * Convenience wrapper for payout call sites: computes this user's live PoV
 * score and returns just the reward multiplier for their current tier.
 * Failure-safe — any lookup error falls back to 1 (no bonus, never a
 * penalty) rather than letting a PoV outage block a real claim.
 */
export async function getPovRewardMultiplier(discordUserId) {
  try {
    const { tier } = await getProofOfValueScore(discordUserId);
    return povRewardMultiplier(tier);
  } catch (err) {
    console.warn("[proofOfValue] getPovRewardMultiplier failed, defaulting to 1:", err?.message || err);
    return 1;
  }
}

// Version 2.3 — "progress toward the next tier" reuses these exact TIERS
// thresholds (the same ones tierForScore() already uses), so it can never
// drift out of sync with what tier a score actually lands in. No second
// set of thresholds, no second scoring notion.
export function tierProgress(score) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  const ascending = [...TIERS].sort((a, b) => a.min - b.min);
  const next = ascending.find((t) => t.min > s) || null;
  return {
    tier: tierForScore(s),
    nextTier: next ? next.label : null,
    pointsToNextTier: next ? Number((next.min - s).toFixed(2)) : 0,
  };
}

// verified: full credit. previously verified but now expired: partial credit
// (they did the work once; the signal isn't worth zero just because their
// 90-day cycle lapsed). never linked: zero — nothing to reward yet.
export function verificationSubScore(status) {
  if (status?.verified) return 100;
  if (status?.wallet) return 40;
  return 0;
}

// currentStreak is only tracked by the quiz system today (see
// src/quiz/platform-stats.js) — no other system records a consecutive-
// participation streak yet. Using it as the sole source for the overall
// multiplier is a deliberate v1 scope choice, not an oversight: it's the
// only genuine streak signal that exists anywhere in the platform.
export function computeStreakMultiplier(quizCurrentStreak) {
  const streak = Math.max(0, Number(quizCurrentStreak) || 0);
  const bonus = Math.min(STREAK_MAX_BONUS, streak * STREAK_PER_POINT);
  return 1 + bonus;
}

/**
 * Pure combination step — takes already-fetched raw signals and returns the
 * full score breakdown. No I/O in here, so it's directly unit-testable
 * without touching quiz/faucet/games/verification storage.
 */
export function combineProofOfValue({ quiz, faucet, games, verification }) {
  const quizSubScore = sqrtScale(quiz?.lifetimePoints, CAPS.quizLifetimePoints);
  const faucetSubScore = sqrtScale(faucet?.confirmedClaims, CAPS.faucetConfirmedClaims);
  const gamesSubScore = sqrtScale(games?.totalClaims, CAPS.gameClaims);
  const verificationSub = verificationSubScore(verification);

  const baseScore =
    quizSubScore * POV_WEIGHTS.quiz +
    faucetSubScore * POV_WEIGHTS.faucet +
    gamesSubScore * POV_WEIGHTS.games +
    verificationSub * POV_WEIGHTS.verification;

  const streakMultiplier = computeStreakMultiplier(quiz?.currentStreak);
  const score = Math.round(Math.min(100, baseScore * streakMultiplier));

  return {
    score,
    tier: tierForScore(score),
    baseScore: Number(baseScore.toFixed(2)),
    streakMultiplier: Number(streakMultiplier.toFixed(3)),
    streakSource: "quiz_current_streak",
    weights: POV_WEIGHTS,
    breakdown: {
      quiz: { subScore: Number(quizSubScore.toFixed(2)), ...quiz },
      faucet: { subScore: Number(faucetSubScore.toFixed(2)), ...faucet },
      games: { subScore: Number(gamesSubScore.toFixed(2)), ...games },
      verification: { subScore: verificationSub, ...verification },
    },
  };
}

export function quizSignalsForUser(discordUserId) {
  const userId = String(discordUserId);
  const user = quizDb.getUser(userId);
  const platforms = quizDb.getUserPlatformStats(userId);
  const currentStreak = Math.max(
    Number(platforms?.discord?.currentStreak || 0),
    Number(platforms?.web?.currentStreak || 0)
  );
  const bestStreak = Math.max(
    Number(platforms?.discord?.bestStreak || 0),
    Number(platforms?.web?.bestStreak || 0)
  );
  return {
    lifetimePoints: Number(user?.lifetimePoints || 0),
    currentStreak,
    bestStreak,
  };
}

/**
 * Fetches this user's live signals from all four systems and returns the
 * combined Proof of Value score. Safe to call for a user with no history in
 * any system — every underlying lookup already returns a sane empty shape.
 */
export async function getProofOfValueScore(discordUserId) {
  const userId = String(discordUserId);

  const [faucetHistory, gameSummary] = await Promise.all([
    getClaimHistoryForUser(userId),
    getRewardSummary(userId),
  ]);

  const quiz = quizSignalsForUser(userId);
  const linked = getLinkedWalletRecord(userId);
  const verificationStatus = getWalletVerificationStatus(linked);

  return combineProofOfValue({
    quiz,
    faucet: {
      confirmedClaims: faucetHistory.confirmedCount,
      totalClaims: faucetHistory.count,
      lastClaimAt: faucetHistory.lastConfirmedAt,
    },
    games: {
      totalClaims: gameSummary.totalClaims,
      totalPayout: gameSummary.totalPayout,
    },
    verification: {
      verified: verificationStatus.verified,
      wallet: verificationStatus.wallet,
      verifiedAt: verificationStatus.verified_at,
      expiresAt: verificationStatus.expires_at,
    },
  });
}
