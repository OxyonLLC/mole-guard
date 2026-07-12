// Version 2.2 — Dashboard milestones: deterministic, honest badges derived
// directly from data the platform already tracks (quiz, faucet, games,
// verification, Proof of Value). No new achievements storage was added —
// see docs/unified-dashboard.md for why a broader achievements engine is
// explicitly out of scope here and belongs to a later milestone.
const QUIZ_POINT_THRESHOLDS = [
  { id: "quiz_points_500", label: "Quiz Point Milestone: 500+", threshold: 500 },
  { id: "quiz_points_2000", label: "Quiz Point Milestone: 2,000+", threshold: 2000 },
];

const POV_CONTRIBUTOR_TIERS = ["Contributor", "Pillar", "Legend"];

/**
 * Pure — takes already-fetched aggregate numbers (no I/O), returns an
 * ordered list of `{id, label, achieved}`. Every entry is deterministic:
 * given the same inputs, the same milestones are achieved every time.
 */
export function computeMilestones({
  verified = false,
  questionWins = 0,
  quizLifetimePoints = 0,
  faucetConfirmedClaims = 0,
  gameTotalClaims = 0,
  povTier = null,
} = {}) {
  return [
    { id: "wallet_verified", label: "Wallet Verified", achieved: !!verified },
    { id: "first_quiz_completed", label: "First Quiz Completed", achieved: Number(questionWins) >= 1 },
    { id: "first_faucet_claim", label: "First Faucet Claim", achieved: Number(faucetConfirmedClaims) >= 1 },
    { id: "first_game_reward", label: "First Game Reward", achieved: Number(gameTotalClaims) >= 1 },
    { id: "pov_contributor", label: "Proof of Value: Contributor Tier or above", achieved: POV_CONTRIBUTOR_TIERS.includes(povTier) },
    ...QUIZ_POINT_THRESHOLDS.map((t) => ({
      id: t.id,
      label: t.label,
      achieved: Number(quizLifetimePoints) >= t.threshold,
    })),
  ];
}
