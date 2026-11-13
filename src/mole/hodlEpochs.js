// HODL Rewards — epochs, eligibility and the weekly split.
//
// Pure. No I/O, no RPC, no database, no clock beyond what is passed in — the
// same shape as participationTrust.js, and for the same reason: everything that
// decides who gets paid, and how much, belongs somewhere it can be tested
// exhaustively before a single token moves.
//
// WHAT THIS IS NOT. Not staking. Nobody deposits anything, nothing is locked,
// there is no yield, no APY, no interest and no return on an investment. A fixed
// community allocation is split among people who qualified that week. Say it
// that way everywhere, including in code.
//
// THE CONSTRAINT THAT SHAPES THE NUMBERS. The owner's brief: "a SLOW GRIND —
// makes drips look like cash drops." A daily faucet claimer earns 10,500/week.
// At the approved 10,000/week pool and today's 9 verified participants, HODL
// pays ~1,111/week — about a tenth of that. If it ever out-earns the faucet,
// the design has failed, whatever the arithmetic says.
//
// AND THE ONE THAT SHAPES THE RULES. Proof of Value, not Proof of Wealth. A
// bigger balance must never mean a bigger share. Balance is a threshold to
// cross, never a multiplier — see qualifies() below, where the balance is
// compared and then deliberately discarded.
//
// EXCEPTION, by owner decision (2026-11-13): an epoch with balanceRatePerWeek
// set pays each qualifier that percentage of their own balance (0.05% -> 500
// on 1,000,000), still capped per person and by the weekly pool. Epochs without
// it keep the equal-share rule above. Governance can change the rate within
// LIMITS.MAX_BALANCE_RATE_PER_WEEK.

export const RULES_VERSION = "hodl-epochs/1.0.0";

/**
 * Hard bounds. Governance may choose values for the next epoch (spec §8) but it
 * can only choose WITHIN these, and they are not themselves votable.
 *
 * The point is blunt: a governance vote must never be able to authorise an
 * unbounded payout, whether by mistake, by a decimal in the wrong place, or by
 * someone getting exactly what they asked for. Every epoch is validated against
 * these before it can be activated.
 */
export const LIMITS = Object.freeze({
  // 25,000/wk is already 2.5x the approved pool and ~2.5% of the funding
  // reserve per 13-week epoch. Beyond that this stops being a slow grind.
  MAX_WEEKLY_POOL: 25_000,
  MIN_WEEKLY_POOL: 0,
  // No single participant may take more than this in one week, regardless of
  // how few qualify. Without it, one qualifying wallet in a quiet week takes
  // the entire pool.
  MAX_PER_PARTICIPANT_WEEK: 2_500,
  // A bonus redistributes within the pool. It never enlarges it.
  MAX_POV_BONUS_MULTIPLIER: 1.15,
  MAX_EPOCH_WEEKS: 15,
  MIN_EPOCH_WEEKS: 1,
  // Upper bound for the balance-rate rule (owner decision 2026-11-13: 0.05%
  // of balance per week). 0.1%/week is the most a vote can set. PROPOSED
  // bound, pending the owner's review.
  MAX_BALANCE_RATE_PER_WEEK: 0.001,
});

/** The approved starting parameters. Epoch 2 onward comes from governance. */
export const DEFAULT_EPOCH_PARAMS = Object.freeze({
  weeklyPool: 10_000,
  // Deliberately low. This program rewards consistency; the holding requirement
  // exists to mean "a holder", not to sort people by wealth.
  minHold: 1_000,
  payoutDay: 2, // Tuesday (JS getDay: 0=Sun). A parameter, never a constant.
  povBonusTiers: Object.freeze([
    { minScore: 0, multiplier: 1.0 },
    { minScore: 40, multiplier: 1.05 },
    { minScore: 70, multiplier: 1.1 },
    { minScore: 90, multiplier: 1.15 },
  ]),
});

export const EPOCH_STATUS = Object.freeze({
  DRAFT: "draft",
  ACTIVE: "active",
  CLOSED: "closed",
});

export const INELIGIBLE = Object.freeze({
  WALLET_ONLY_PROFILE: "wallet_only_profile",
  NOT_VERIFIED: "not_verified",
  VERIFICATION_EXPIRED: "verification_expired",
  NO_PAYOUT_WALLET: "no_payout_wallet",
  BELOW_MIN_HOLD: "below_min_hold",
  BALANCE_UNKNOWN: "balance_unknown",
  BANNED: "banned",
});

/**
 * Is this epoch definition safe to activate?
 *
 * Returns every problem rather than the first, so an admin fixing a proposed
 * epoch sees the whole list instead of playing whack-a-mole.
 */
export function validateEpoch(epoch = {}) {
  const errors = [];
  const pool = Number(epoch.weeklyPool);
  if (!Number.isFinite(pool) || pool < LIMITS.MIN_WEEKLY_POOL) {
    errors.push("weeklyPool must be a number >= 0");
  } else if (pool > LIMITS.MAX_WEEKLY_POOL) {
    errors.push(`weeklyPool ${pool} exceeds MAX_WEEKLY_POOL ${LIMITS.MAX_WEEKLY_POOL}`);
  }

  const start = Number(epoch.startMs);
  const end = Number(epoch.endMs);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    errors.push("startMs/endMs must be finite with end after start");
  } else {
    const weeks = (end - start) / (7 * 24 * 60 * 60 * 1000);
    if (weeks < LIMITS.MIN_EPOCH_WEEKS || weeks > LIMITS.MAX_EPOCH_WEEKS) {
      errors.push(`epoch spans ${weeks.toFixed(1)} weeks, outside ${LIMITS.MIN_EPOCH_WEEKS}-${LIMITS.MAX_EPOCH_WEEKS}`);
    }
  }

  if (!Number.isFinite(Number(epoch.minHold)) || Number(epoch.minHold) < 0) {
    errors.push("minHold must be a number >= 0");
  }

  const day = Number(epoch.payoutDay);
  if (!Number.isInteger(day) || day < 0 || day > 6) errors.push("payoutDay must be 0-6");

  if (epoch.balanceRatePerWeek !== undefined && epoch.balanceRatePerWeek !== null) {
    const rate = Number(epoch.balanceRatePerWeek);
    if (!Number.isFinite(rate) || rate <= 0) errors.push("balanceRatePerWeek must be a number > 0");
    else if (rate > LIMITS.MAX_BALANCE_RATE_PER_WEEK) {
      errors.push(`balanceRatePerWeek ${rate} exceeds MAX_BALANCE_RATE_PER_WEEK ${LIMITS.MAX_BALANCE_RATE_PER_WEEK}`);
    }
  }

  for (const tier of epoch.povBonusTiers || []) {
    if (Number(tier.multiplier) > LIMITS.MAX_POV_BONUS_MULTIPLIER) {
      errors.push(`PoV tier multiplier ${tier.multiplier} exceeds ${LIMITS.MAX_POV_BONUS_MULTIPLIER}`);
    }
    if (Number(tier.multiplier) < 1) errors.push("a PoV tier may not reduce a payout below the base");
  }

  return { ok: errors.length === 0, errors };
}

/** Which payout week a moment falls in, 1-indexed. */
export function weekIndexFor(epoch, atMs) {
  const start = Number(epoch?.startMs || 0);
  if (!start || !Number.isFinite(Number(atMs)) || atMs < start) return null;
  return Math.floor((atMs - start) / (7 * 24 * 60 * 60 * 1000)) + 1;
}

/** Is this the epoch's payout day? Local day-of-week, because "Tuesday" is a
 *  thing people experience where they live, not a UTC boundary. */
export function isPayoutDay(epoch, date) {
  const day = Number(epoch?.payoutDay ?? DEFAULT_EPOCH_PARAMS.payoutDay);
  return date instanceof Date && date.getDay() === day;
}

/**
 * Does one identity qualify for this epoch's week?
 *
 * Takes an IDENTITY, not a wallet. Spec §12 asked for a recommendation and this
 * is it: with an equal split, wallet-level qualification means one person with
 * three wallets takes three shares. That is not hypothetical — a seven-wallet
 * cluster run by one operator was banned here on 2026-08-14.
 *
 * @param {object} identity  `{discordUserId, payoutWallet, verified, verificationExpiresAtSec, balance, banned}`
 */
export function qualifies(identity = {}, epoch = {}, { nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const reasons = [];

  if (identity.banned) reasons.push(INELIGIBLE.BANNED);

  // A wallet-only profile (`wallet:<hash>` id) has NO Discord account behind
  // it — anyone can mint one by signing a message with any wallet they own.
  // Letting those qualify would hand back exactly the Sybil vector that
  // identity-level qualification exists to close: one person, unlimited
  // participants, unlimited shares of a fixed pool.
  //
  // Excluded EXPLICITLY. Today the local mirror happens not to contain them, so
  // they are already absent from the count — but "correct by accident" stops
  // being correct the moment that mirror syncs, and this decides who gets paid.
  if (isWalletOnlyIdentity(identity.discordUserId)) reasons.push(INELIGIBLE.WALLET_ONLY_PROFILE);

  // "Never verified" and "verification lapsed" are different situations with
  // different remedies — one person needs to verify, the other needs to
  // re-verify — so they are reported separately. getWalletVerificationStatus()
  // returns verified:false for BOTH, which is why the expiry is inspected
  // rather than trusted to the boolean: an expiry in the past is proof there
  // WAS a verification, and that is the honest thing to tell an admin reading
  // a snapshot months later.
  const expiresAt = Number(identity.verificationExpiresAtSec || 0);
  if (!identity.verified) {
    reasons.push(expiresAt > 0 ? INELIGIBLE.VERIFICATION_EXPIRED : INELIGIBLE.NOT_VERIFIED);
  } else if (expiresAt <= nowSec) {
    reasons.push(INELIGIBLE.VERIFICATION_EXPIRED);
  }
  if (!identity.payoutWallet) reasons.push(INELIGIBLE.NO_PAYOUT_WALLET);

  // null and undefined are checked BEFORE Number(), because Number(null) is 0 —
  // so a balance we failed to read would otherwise look like a real balance of
  // zero and be reported as "below the minimum" rather than "unknown". Both
  // disqualify, but only one of them is honest about why, and an admin reading
  // a snapshot needs to know the difference between a poor holder and a failed
  // RPC call.
  const balance = identity.balance === null || identity.balance === undefined
    ? NaN
    : Number(identity.balance);
  const minHold = Number(epoch.minHold ?? DEFAULT_EPOCH_PARAMS.minHold);
  if (!Number.isFinite(balance)) {
    // "We could not read it" must never mean "eligible" — the same rule the
    // faucet applies to an unreadable balance. Failing closed here costs one
    // week; failing open pays out on a number nobody has.
    reasons.push(INELIGIBLE.BALANCE_UNKNOWN);
  } else if (balance < minHold) {
    reasons.push(INELIGIBLE.BELOW_MIN_HOLD);
  }

  // NOTE: `balance` is compared and then deliberately dropped. It decides
  // whether you are in, never how much you get. Proof of Value, not Proof of
  // Wealth — if a future change makes the share depend on this number, that is
  // the moment the program becomes the thing it was built not to be.
  return { qualified: reasons.length === 0, reasons };
}

/** Synthetic ids minted by the wallet-only sign-in path, e.g.
 *  `wallet:9fb82d15…`. A real participant is a Discord snowflake. */
export function isWalletOnlyIdentity(discordUserId) {
  return /^(wallet|guest):/i.test(String(discordUserId || ""));
}

/** The PoV multiplier for a score, from the epoch's own tiers. Bounded twice:
 *  by the tier table, and by LIMITS in case a tier table slipped through. */
export function povMultiplierFor(score, epoch = {}) {
  const tiers = epoch.povBonusTiers || DEFAULT_EPOCH_PARAMS.povBonusTiers;
  const s = Number(score);
  let multiplier = 1;
  for (const tier of tiers) {
    if (Number.isFinite(s) && s >= Number(tier.minScore)) multiplier = Number(tier.multiplier) || 1;
  }
  return Math.min(Math.max(multiplier, 1), LIMITS.MAX_POV_BONUS_MULTIPLIER);
}

/**
 * Split one week's pool across the qualified participants.
 *
 * THE POOL IS A CEILING, NOT A TARGET. PoV bonuses redistribute within it and
 * can never enlarge it: everyone's weighted share is computed, then scaled so
 * the total lands on the pool. A bonus therefore means "a larger slice", never
 * "more cake" — which is the only way a bonus system cannot be farmed into an
 * unbounded liability.
 *
 * @param {Array} participants `[{discordUserId, payoutWallet, povScore}]`
 * @returns {{weeklyPool, qualifiedCount, baseShare, allocations, totalAllocated, undistributed}}
 */
export function computeWeeklyAllocation(participants = [], epoch = {}) {
  const weeklyPool = Math.max(0, Number(epoch.weeklyPool ?? DEFAULT_EPOCH_PARAMS.weeklyPool));
  const qualifiedCount = participants.length;

  if (!qualifiedCount || weeklyPool <= 0) {
    return {
      weeklyPool, qualifiedCount, baseShare: 0,
      allocations: [], totalAllocated: 0, undistributed: weeklyPool,
      rulesVersion: RULES_VERSION,
    };
  }

  // Balance-rate rule (owner decision 2026-11-13): each qualifier earns the same
  // percentage of their own balance, e.g. 0.05% -> 500 on 1,000,000. Caps kept:
  // at most MAX_PER_PARTICIPANT_WEEK each, and if the sum exceeds the weekly pool
  // everyone is scaled down by the same factor (the pool stays a ceiling). The
  // same rate for everyone means no PoV multiplier in this mode.
  const rate = Number(epoch.balanceRatePerWeek);
  if (Number.isFinite(rate) && rate > 0) {
    const wanted = participants.map((p) => {
      const balance = Number(p.balance);
      const raw = Number.isFinite(balance) && balance > 0 ? balance * rate : 0;
      return { p, uncapped: raw, capped: Math.min(raw, LIMITS.MAX_PER_PARTICIPANT_WEEK) };
    });
    const sum = wanted.reduce((s, w) => s + w.capped, 0);
    const scale = sum > weeklyPool ? weeklyPool / sum : 1;
    const allocations = wanted.map(({ p, uncapped, capped }) => ({
      discordUserId: p.discordUserId,
      payoutWallet: p.payoutWallet,
      povScore: Number.isFinite(Number(p.povScore)) ? Number(p.povScore) : null,
      multiplier: 1,
      balance: Number(p.balance),
      rateAmount: Math.floor(uncapped),
      amount: Math.floor(capped * scale),
    }));
    const totalAllocated = allocations.reduce((s, a) => s + a.amount, 0);
    return {
      weeklyPool, qualifiedCount, baseShare: null, mode: "balance-rate", balanceRatePerWeek: rate,
      poolScale: scale, allocations, totalAllocated, undistributed: weeklyPool - totalAllocated,
      rulesVersion: RULES_VERSION,
    };
  }

  const weighted = participants.map((p) => {
    const multiplier = povMultiplierFor(p.povScore, epoch);
    return { ...p, multiplier, weight: multiplier };
  });
  const totalWeight = weighted.reduce((sum, p) => sum + p.weight, 0);

  let allocations = weighted.map((p) => {
    const raw = (weeklyPool * p.weight) / totalWeight;
    // Whole tokens only. Dust is not worth a transaction fee, and rounding down
    // guarantees the sum can never exceed the pool.
    const capped = Math.min(raw, LIMITS.MAX_PER_PARTICIPANT_WEEK);
    return {
      discordUserId: p.discordUserId,
      payoutWallet: p.payoutWallet,
      povScore: Number.isFinite(Number(p.povScore)) ? Number(p.povScore) : null,
      multiplier: p.multiplier,
      amount: Math.floor(capped),
    };
  });

  const totalAllocated = allocations.reduce((sum, a) => sum + a.amount, 0);
  return {
    weeklyPool,
    qualifiedCount,
    baseShare: Math.floor(weeklyPool / qualifiedCount),
    allocations,
    totalAllocated,
    // Whatever the per-participant cap and rounding left behind. It stays in the
    // reserve rather than being forced onto someone.
    undistributed: weeklyPool - totalAllocated,
    rulesVersion: RULES_VERSION,
  };
}

/**
 * The full record of one Tuesday, ready to be stored.
 *
 * Epoch parameters are copied BY VALUE. Editing an epoch later must never
 * rewrite what a past week actually paid — the same reasoning as the frozen
 * rulesVersion on a payout receipt. A snapshot has to stay reproducible years
 * later, when the parameters that produced it are long gone.
 */
export function buildWeeklySnapshot({ epoch, participants, takenAtMs = Date.now() } = {}) {
  const allocation = computeWeeklyAllocation(participants, epoch);
  return {
    epochId: epoch?.id || null,
    weekIndex: weekIndexFor(epoch, takenAtMs),
    takenAtIso: new Date(takenAtMs).toISOString(),
    params: {
      weeklyPool: Number(epoch?.weeklyPool ?? DEFAULT_EPOCH_PARAMS.weeklyPool),
      minHold: Number(epoch?.minHold ?? DEFAULT_EPOCH_PARAMS.minHold),
      payoutDay: Number(epoch?.payoutDay ?? DEFAULT_EPOCH_PARAMS.payoutDay),
      povBonusTiers: (epoch?.povBonusTiers || DEFAULT_EPOCH_PARAMS.povBonusTiers).map((t) => ({ ...t })),
      ...(epoch?.balanceRatePerWeek ? { balanceRatePerWeek: Number(epoch.balanceRatePerWeek) } : {}),
    },
    ...allocation,
    status: "pending",
  };
}
