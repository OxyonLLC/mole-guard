// Single source of truth for "how do PoV and Contribute reward multipliers
// combine, and what's the hard ceiling" — every payout chokepoint (faucet
// service.js, quiz db.js, games rewardRules.js) calls getCombinedRewardMultiplier()
// instead of independently fetching+multiplying+capping, so this policy can
// never drift between the three systems.
//
// Both source multipliers (src/mole/proofOfValue.js's getPovRewardMultiplier,
// src/mole/contributions.js's getContributionRewardMultiplier) are
// individually small and capped (max 1.12 and 1.05 respectively) and already
// fail safe to 1 on error. MAX_COMBINED_REWARD_MULTIPLIER is a second,
// independent ceiling on top of that product — belt-and-suspenders so a
// future change to either source multiplier's own cap can't silently widen
// the combined ceiling without a deliberate change here too.
import { getPovRewardMultiplier } from "../mole/proofOfValue.js";
import { getContributionRewardMultiplier } from "../mole/contributions.js";

export const MAX_COMBINED_REWARD_MULTIPLIER = 1.25;

/**
 * Live, uncached, failure-safe combined multiplier for one user — stacks
 * PoV's tier bonus and Contribute's Clout bonus multiplicatively, then
 * clamps to MAX_COMBINED_REWARD_MULTIPLIER. Never below 1 (no penalty).
 */
export async function getCombinedRewardMultiplier(discordUserId) {
  const [povMultiplier, contributionMultiplier] = await Promise.all([
    getPovRewardMultiplier(discordUserId),
    getContributionRewardMultiplier(discordUserId),
  ]);
  const combined = Math.max(1, povMultiplier) * Math.max(1, contributionMultiplier);
  return Math.min(MAX_COMBINED_REWARD_MULTIPLIER, combined);
}
