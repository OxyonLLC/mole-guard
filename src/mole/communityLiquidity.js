// Community Liquidity Providers — verified, structured records of holders
// who added WinLEW + SOL liquidity to a project-tracked pool from their own
// wallet. Single source of truth for /transparency/'s "Community Liquidity
// Providers" section. Same evidence standard as src/mole/burnEvents.js:
// every entry here was independently confirmed by fetching the transaction
// from Solana mainnet and reading its own instruction data/token-balance
// deltas — never transcribed from a screenshot or narrative claim.
//
// This is NOT the same thing as CONTRIBUTION_CAUSES in contributions.js —
// those are transfers to a project-owned reserve wallet we can re-verify a
// balance against at any time. A liquidity deposit goes to a third-party
// AMM program (Raydium), so there is no reserve balance to check — instead
// each entry below is anchored to its own on-chain deposit transaction.
//
// SAFETY: pure data + pure read functions. No signing capability, no
// private key material, nothing here can send tokens or sign a transaction.

export const WINLEW_MINT = "DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump";
export const WINLEW_DECIMALS = 6;
export const TRACKED_POOL_ADDRESS = "5nTz6Cq7U54TArLEFMgFUatcZXh5NG9BVrecqMrJ92Lx";
export const RAYDIUM_CPMM_PROGRAM_ID = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";

/**
 * Verified community liquidity-add events. winlewAmountBaseUnits is the
 * exact pre/post token-balance delta read off the transaction itself
 * (getTransaction, jsonParsed) — not the rounded figure a block explorer's
 * UI shows. solAmountLamports is the depositor wallet's own lamport balance
 * delta for the transaction, which includes the ~5,000-lamport network fee
 * alongside the SOL actually deposited (the fee is negligible at the
 * decimal precision this renders at, but the field is not a pure pool-side
 * balance read the way winlewAmountBaseUnits is).
 */
export const COMMUNITY_LIQUIDITY_EVENTS = [
  {
    id: "lp-2026-01-31-millerknoll",
    discordHandle: "millerknoll",
    wallet: "D8oJSdqoYk6heQsf36217mDm3Yf95umjnXaJiLYA5ZEz",
    dateIso: "2026-01-31T23:06:29.000Z",
    winlewAmountBaseUnits: "1199423937244",
    solAmountLamports: "184126506",
    lpTokensReceived: "14.807655832",
    signature: "4dDCxchvowedTyZMorWoweDGXneFy4rw5n1gvBRwSooRM4o2Jvt3wutXAPCP4TSiuM3uNsPgcF6BycHiLyuFbCrj",
    poolAddress: TRACKED_POOL_ADDRESS,
    evidenceSource: "Solana mainnet (api.mainnet-beta.solana.com), getTransaction jsonParsed — Raydium CPMM 'Deposit' instruction, token-balance delta on the depositor's own wallet, independently verified 2026-07-24",
    verifiedAtIso: "2026-07-24T00:00:00.000Z",
    explorerUrl: "https://solscan.io/tx/4dDCxchvowedTyZMorWoweDGXneFy4rw5n1gvBRwSooRM4o2Jvt3wutXAPCP4TSiuM3uNsPgcF6BycHiLyuFbCrj",
  },
  {
    id: "lp-2026-02-02-millerknoll",
    discordHandle: "millerknoll",
    wallet: "D8oJSdqoYk6heQsf36217mDm3Yf95umjnXaJiLYA5ZEz",
    dateIso: "2026-02-02T13:53:27.000Z",
    winlewAmountBaseUnits: "1080098292295",
    solAmountLamports: "165815000",
    lpTokensReceived: "13.334504407",
    signature: "5yHpuCSGPHQHoY1vW36HQykwKgYwsCfXPeSgvuJiJDEk1wdygL7osExsuvvvw8z4oDw4vDAG1XC7pSLFCE4xSJMh",
    poolAddress: TRACKED_POOL_ADDRESS,
    evidenceSource: "Solana mainnet (api.mainnet-beta.solana.com), getTransaction jsonParsed — Raydium CPMM 'Deposit' instruction, token-balance delta on the depositor's own wallet, independently verified 2026-07-24",
    verifiedAtIso: "2026-07-24T00:00:00.000Z",
    explorerUrl: "https://solscan.io/tx/5yHpuCSGPHQHoY1vW36HQykwKgYwsCfXPeSgvuJiJDEk1wdygL7osExsuvvvw8z4oDw4vDAG1XC7pSLFCE4xSJMh",
  },
];

/** Per-wallet totals, ranked — mirrors getContributionLeaderboard()'s shape. */
export function summarizeCommunityLiquidity(events = COMMUNITY_LIQUIDITY_EVENTS) {
  const byWallet = new Map();
  for (const event of events) {
    const entry = byWallet.get(event.wallet) || {
      wallet: event.wallet,
      discordHandle: event.discordHandle,
      totalWinlewBaseUnits: 0n,
      totalSolLamports: 0n,
      deposits: 0,
    };
    entry.totalWinlewBaseUnits += BigInt(event.winlewAmountBaseUnits);
    entry.totalSolLamports += BigInt(event.solAmountLamports);
    entry.deposits += 1;
    byWallet.set(event.wallet, entry);
  }
  return [...byWallet.values()]
    .map((e) => ({
      ...e,
      totalWinlewBaseUnits: e.totalWinlewBaseUnits.toString(),
      totalSolLamports: e.totalSolLamports.toString(),
    }))
    .sort((a, b) => (BigInt(b.totalWinlewBaseUnits) > BigInt(a.totalWinlewBaseUnits) ? 1 : -1));
}
