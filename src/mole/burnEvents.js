// Burn Program — verified, structured burn-event records. This is the
// single source of truth the /burn/ page and /api/burn/status read from.
// See docs/burn-program.md for what "verified" means, the exact
// verification method used for each event, and the process for adding a
// future event once it happens.
//
// SAFETY: this file is pure data + pure read functions. It contains no
// signing capability, no private key material, and no ability to execute a
// transaction. Nothing in this module — or anything that imports it — can
// send tokens or sign anything. See docs/burn-program.md's security section.
//
// All amounts are base-unit STRINGS (WinLEW has 6 decimals), never numbers —
// this file must never do floating-point arithmetic on token amounts. Use
// BigInt here, or src/faucet/amount.js's baseUnitsToDecimalString for
// display formatting.

export const WINLEW_MINT = "DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump";
export const WINLEW_DECIMALS = 6;
export const BURN_WALLET_ADDRESS = "EX5nxVKgRKaJVZLfDUinXie6HQ5GPhKwkZ419pRGaZ74";

// Long-term burn goal from the original roadmap: 100,000,000 WinLEW, in base units.
export const BURN_TARGET_BASE_UNITS = "100000000000000";

// The August 1 date has been publicly described as an annual project
// benchmark, not a contractually scheduled transaction — see
// docs/burn-program.md for why this is intentionally not modeled as a
// "scheduled" burn event with a guaranteed amount.
export const BURN_BENCHMARK = Object.freeze({
  label: "August 1 — Annual Project Benchmark",
  description: "A recurring annual point of reference the project has publicly used to talk about burn progress. It is not a guaranteed scheduled transaction with a committed amount — see the burn events below for what has actually been executed on-chain.",
});

export const BURN_EVENT_STATUSES = Object.freeze({
  CONFIRMED_BURN: "confirmed-burn",
  TRANSFERRED_TO_BURN_WALLET: "transferred-to-burn-wallet",
  QUEUED: "queued",
  PENDING_VERIFICATION: "pending-verification",
  DISPUTED: "disputed",
  UNKNOWN: "unknown",
});

// Only "confirmed-burn" counts toward verified progress — see
// computeBurnProgress() below. Every other status represents tokens that
// have moved but have not (yet, or provably) been permanently destroyed.
const PROGRESS_COUNTED_STATUSES = new Set([BURN_EVENT_STATUSES.CONFIRMED_BURN]);
const STAGED_STATUSES = new Set([BURN_EVENT_STATUSES.TRANSFERRED_TO_BURN_WALLET, BURN_EVENT_STATUSES.QUEUED]);

/**
 * Verified burn events. Every entry here was independently confirmed by
 * fetching the transaction from Solana mainnet and inspecting its parsed
 * instructions directly — not transcribed from a narrative claim. Both
 * entries below are a real `spl-token` `burn` instruction (not a transfer),
 * authorized by the burn wallet itself, on the WinLEW mint — i.e. tokens
 * provably destroyed from total supply, not just relocated to an address.
 *
 * The burn wallet's ENTIRE transaction history (all 27 signatures it has
 * ever had, as of the verification date below) was fetched and checked for
 * burn instructions — these two are the only ones found. That doesn't rule
 * out a burn executed through some other mechanism entirely, but there is
 * no unaccounted-for burn transaction on this wallet.
 */
export const BURN_EVENTS = [
  {
    id: "burn-2025-02-22",
    dateIso: "2025-02-22T03:59:00.000Z",
    amountBaseUnits: "1829373210000",
    signature: "3NTpyg1haByfK74zJp8dNnYtRRUZqNHHydaFgDHZkB1hYFCRTSNnKqVHKEmXTSsbgZSMqTs6vFPKBoYePMjTa5Br",
    sourceWallet: BURN_WALLET_ADDRESS,
    destinationWallet: BURN_WALLET_ADDRESS,
    status: BURN_EVENT_STATUSES.CONFIRMED_BURN,
    eventType: "spl-token-burn-instruction",
    notes: "Publicly referenced historically as part of an approximate \"2M burned\" community statement. The independently verified on-chain amount is ~1.83M, not exactly 2M — the earlier figure was a narrative approximation, not a correction to this transaction.",
    evidenceSource: "Solana mainnet (api.mainnet-beta.solana.com), getTransaction jsonParsed instruction data, independently verified 2026-07-16",
    verifiedAtIso: "2026-07-16T00:00:00.000Z",
    explorerUrl: "https://solscan.io/tx/3NTpyg1haByfK74zJp8dNnYtRRUZqNHHydaFgDHZkB1hYFCRTSNnKqVHKEmXTSsbgZSMqTs6vFPKBoYePMjTa5Br",
  },
  {
    id: "burn-2025-08-02",
    dateIso: "2025-08-02T01:07:53.000Z",
    amountBaseUnits: "10077932510911",
    signature: "2KmuXS7CWQskiU6MxyuwfhYfjvyfckQ47u9obQeLpLRWUz4t2eXZwMeU24gNoFp4P4KZDH43FGikhwdWfGspkoNY",
    sourceWallet: BURN_WALLET_ADDRESS,
    destinationWallet: BURN_WALLET_ADDRESS,
    status: BURN_EVENT_STATUSES.CONFIRMED_BURN,
    eventType: "spl-token-burn-instruction",
    notes: "Executed the day after the August 1 project benchmark date (2025-08-01) — consistent with the \"~10M sent to the burn address\" community statement (independently verified on-chain amount: ~10.08M).",
    evidenceSource: "Solana mainnet (api.mainnet-beta.solana.com), getTransaction jsonParsed instruction data, independently verified 2026-07-16",
    verifiedAtIso: "2026-07-16T00:00:00.000Z",
    explorerUrl: "https://solscan.io/tx/2KmuXS7CWQskiU6MxyuwfhYfjvyfckQ47u9obQeLpLRWUz4t2eXZwMeU24gNoFp4P4KZDH43FGikhwdWfGspkoNY",
  },
  {
    // NOT independently verified against a specific transaction — see
    // notes/evidenceSource. status is deliberately PENDING_VERIFICATION so
    // this never counts toward confirmed progress (see
    // PROGRESS_COUNTED_STATUSES) until a real signature is found.
    id: "burn-2026-07-pumpfun-boost",
    dateIso: "2026-07-22T16:06:56.000Z",
    amountBaseUnits: "22921636800396",
    signature: null,
    sourceWallet: null,
    destinationWallet: null,
    status: BURN_EVENT_STATUSES.PENDING_VERIFICATION,
    eventType: "pumpfun-boost-buyback-burn",
    notes: "pump.fun's own \"BOOST\" feature on WinLEW's coin page reports a completed buy-back-and-burn (17.58/17.58 SOL, 100%), stating \"every repurchased token was burned, permanently reducing the circulating supply.\" The WinLEW mint's total supply independently dropped by ~22.92M between a 2026-07-16 audit (987,799,895.134250) and a 2026-07-24 re-check (964,878,258.333854) — consistent with that claim, since supply can only fall via an actual burn instruction (mint authority is renounced, so no offsetting mint is possible). The amount above is that supply delta, not a sum of specific transaction signatures. Checked and ruled out as the source: the July 22 graduation/migration transaction itself (a clean transfer of the 206.9M bonding-curve reserve, no burn) and the bonding-curve reserve token account's entire lifetime history (zero WinLEW burn instructions found). BOOST's actual burn mechanism/vault was not located.",
    evidenceSource: "pump.fun coin page UI (BOOST graduation status, self-reported by pump.fun's platform) for the claim; Solana mainnet getTokenSupply (api.mainnet-beta.solana.com) for the independently-verified supply delta; both checked 2026-07-24. No specific burn signature found despite searching the two most likely on-chain locations.",
    verifiedAtIso: "2026-07-24T00:00:00.000Z",
    explorerUrl: null,
  },
];

/**
 * Pure — sums verified events by status bucket. Never mixes confirmed
 * burns with staged/awaiting-burn tokens (see PROGRESS_COUNTED_STATUSES).
 */
export function summarizeBurnEvents(events = BURN_EVENTS) {
  let confirmedBaseUnits = 0n;
  let stagedBaseUnits = 0n;
  let confirmedEventCount = 0;
  let stagedEventCount = 0;

  for (const event of events) {
    const amount = BigInt(event.amountBaseUnits);
    if (PROGRESS_COUNTED_STATUSES.has(event.status)) {
      confirmedBaseUnits += amount;
      confirmedEventCount += 1;
    } else if (STAGED_STATUSES.has(event.status)) {
      stagedBaseUnits += amount;
      stagedEventCount += 1;
    }
  }

  return {
    eventCount: events.length,
    confirmedEventCount,
    confirmedBurnedBaseUnits: confirmedBaseUnits.toString(),
    stagedEventCount,
    stagedBaseUnits: stagedBaseUnits.toString(),
  };
}

/**
 * Pure — progress toward the long-term target, using ONLY confirmed-burn
 * totals (never staged/awaiting-burn tokens). percentOfTarget is computed
 * via integer BigInt arithmetic (tenths-of-a-percent), then converted to a
 * Number only for the final, already-integer display value — no
 * floating-point division of token amounts happens anywhere in this
 * function.
 */
export function computeBurnProgress(confirmedBurnedBaseUnits, targetBaseUnits = BURN_TARGET_BASE_UNITS) {
  const burned = BigInt(confirmedBurnedBaseUnits);
  const target = BigInt(targetBaseUnits);
  const remaining = target > burned ? target - burned : 0n;
  const percentTenths = target > 0n ? Number((burned * 1000n) / target) : 0;

  return {
    targetBaseUnits: target.toString(),
    confirmedBurnedBaseUnits: burned.toString(),
    remainingBaseUnits: remaining.toString(),
    percentOfTarget: Math.min(100, percentTenths / 10),
  };
}

export function getBurnEventById(id, events = BURN_EVENTS) {
  return events.find((event) => event.id === id) || null;
}
