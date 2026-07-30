'use strict';

// Single shared redemption service — the ONLY place that turns quiz points
// into a redemption record, called by BOTH the Discord /redeem command
// (src/quiz/index.js) and the web redemption route (src/mole/web.js's
// POST /api/quiz/redeem). Neither caller duplicates eligibility/amount
// validation, and both go through db.redeemPoints(), which is itself
// serialized by db.js's file lock (acquireLock/mutateDb) — so a Discord
// redeem and a web redeem racing for the same user's balance are resolved
// by the exact same mechanism that already serializes every other quiz db
// write, not a new one. See docs/web-quiz-redemption.md.
const db = require('./db');
const { getLinkedWallet } = require('./wallets');
const { resolvePayoutConfig } = require('./payout-config');

const VALID_SOURCES = ['discord', 'web'];

// Structured rejection codes (mirrors src/faucet/eligibility.js's own
// ELIGIBILITY_REASONS enum) — callers (the Discord command, the web route)
// branch on `code`, never on the human-readable `error` string, to decide
// whether to show "here's how to buy WinLEW" purchase links.
const REDEMPTION_REASONS = Object.freeze({
  NO_USER: 'no_user',
  INVALID_SOURCE: 'invalid_source',
  INVALID_AMOUNT: 'invalid_amount',
  BELOW_MINIMUM: 'below_minimum',
  INSUFFICIENT_POINTS: 'insufficient_points',
  NO_WALLET: 'no_wallet',
  ZERO_BALANCE: 'zero_balance',
  HOLDER_CHECK_UNAVAILABLE: 'holder_check_unavailable',
});

// src/mole/solana.js is ESM; this file is CommonJS, so it's loaded via a
// dynamic import rather than require(). Wrapped in its own function (not
// inlined at the call site) purely so redeemQuizPoints's default parameter
// below stays a plain function reference — same dependency-injection
// pattern src/mole/contributions.js's confirmContribution() uses for its
// getParsedTransaction override, and src/mole/governanceEligibility.js's
// checkLiveWinlewEligibility() uses for its getBalance override: production
// never passes an override and gets the real RPC call; tests always pass
// one and never touch real Solana RPC or real wallet-link files.
async function fetchSplBalance(address) {
  const mint = resolvePayoutConfig().mint;
  if (!mint) throw new Error('winlew_mint_not_configured');
  const { getSplBalance } = await import('../mole/solana.js');
  return getSplBalance(address, mint);
}

async function redeemQuizPoints({
  userId,
  amount,
  source,
  resolveLinkedWallet = getLinkedWallet,
  getBalance = fetchSplBalance,
} = {}) {
  const uid = String(userId || '').trim();
  if (!uid) return { ok: false, error: 'A signed-in user is required.', code: REDEMPTION_REASONS.NO_USER };
  if (!VALID_SOURCES.includes(source)) {
    return { ok: false, error: 'Invalid redemption source.', code: REDEMPTION_REASONS.INVALID_SOURCE };
  }

  const amt = Number(amount);
  if (!Number.isFinite(amt) || !Number.isInteger(amt) || amt <= 0) {
    return { ok: false, error: 'Amount must be a positive whole number of points.', code: REDEMPTION_REASONS.INVALID_AMOUNT };
  }

  // Redemption floor (2026-07-30) — matched to the faucet's drip (1500
  // WinLEW), enforced identically on Discord and web. db.redeemPoints()
  // re-checks this as the backstop; this is the caller-facing rejection with
  // a structured code.
  const minPoints = db.getMinRedemptionPoints();
  if (amt < minPoints) {
    return {
      ok: false,
      error: `Minimum redemption is ${minPoints} points (${db.estimateWinlewForPoints(minPoints)} WinLEW — the same as one faucet drip). Keep stacking points and redeem once you're past the line.`,
      code: REDEMPTION_REASONS.BELOW_MINIMUM,
      minPoints,
    };
  }

  // Cheap, read-only, non-mutating pre-check — same message db.redeemPoints()
  // itself would give, checked here first purely so an ineligible-on-points
  // request never even reaches the holder-check's RPC call. db.redeemPoints()
  // below still re-checks for real (and is what actually enforces this under
  // concurrent requests, via its own file-lock serialization) — this is an
  // optimization, not a replacement for that.
  if (db.getUser(uid).unpaidPoints < amt) {
    return { ok: false, error: 'Not enough points.', code: REDEMPTION_REASONS.INSUFFICIENT_POINTS };
  }

  // Holder-only gate (2026-07-26) — reverted after 2 days of web-open abuse.
  // Mirrors src/faucet/eligibility.js's existing holder check exactly: a
  // redeemer must already hold real WinLEW. Checked BEFORE db.redeemPoints()
  // ever mutates the points ledger, and BEFORE the payout worker would
  // otherwise pay Solana's rent to create a token account for a wallet that
  // turns out to be ineligible anyway (a fresh zero-balance wallet has no
  // existing associated token account; a real holder already does).
  const linked = resolveLinkedWallet(uid, 'payout');
  if (!linked?.address) {
    return {
      ok: false,
      error: 'Link a wallet before redeeming — WinLEW redemption is holder-only right now.',
      code: REDEMPTION_REASONS.NO_WALLET,
    };
  }

  let balance;
  try {
    balance = await getBalance(linked.address);
  } catch {
    // Fail closed: an RPC error (or a missing mint config) is not the same
    // as a zero balance — never treat "couldn't verify" as "eligible."
    return {
      ok: false,
      error: 'Could not verify your WinLEW balance right now — try again in a moment.',
      code: REDEMPTION_REASONS.HOLDER_CHECK_UNAVAILABLE,
    };
  }
  if (!(balance > 0)) {
    return {
      ok: false,
      error: `Redemption is holder-only: your linked wallet (${linked.address}) doesn't hold any WinLEW yet.`,
      code: REDEMPTION_REASONS.ZERO_BALANCE,
      wallet: linked.address,
    };
  }

  const result = await db.redeemPoints(uid, amt, source);
  if (!result.ok) return result;

  return {
    ok: true,
    redemption: result.redemption,
    amount: amt,
    estimatedWinlew: db.estimateWinlewForPoints(amt),
    payoutRate: db.getPayoutRate(),
    source,
    linkedWallet: { address: linked.address, source: linked.source },
  };
}

module.exports = { redeemQuizPoints, REDEMPTION_REASONS };
