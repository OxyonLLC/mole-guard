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

const VALID_SOURCES = ['discord', 'web'];

function redeemQuizPoints({ userId, amount, source }) {
  const uid = String(userId || '').trim();
  if (!uid) return { ok: false, error: 'A signed-in user is required.' };
  if (!VALID_SOURCES.includes(source)) return { ok: false, error: 'Invalid redemption source.' };

  const amt = Number(amount);
  if (!Number.isFinite(amt) || !Number.isInteger(amt) || amt <= 0) {
    return { ok: false, error: 'Amount must be a positive whole number of points.' };
  }

  const result = db.redeemPoints(uid, amt, source);
  if (!result.ok) return result;

  // Read-only preview of the wallet the payout worker will resolve at
  // settlement time (src/quiz/payout-worker.js calls the same
  // getLinkedWallet()). This never influences settlement itself — it is
  // purely informational so the caller can show "this is where it's going"
  // or "link a wallet first" before the worker ever runs.
  const linked = getLinkedWallet(uid, 'payout');

  return {
    ok: true,
    redemption: result.redemption,
    amount: amt,
    estimatedWinlew: db.estimateWinlewForPoints(amt),
    payoutRate: db.getPayoutRate(),
    source,
    linkedWallet: linked ? { address: linked.address, source: linked.source } : null,
  };
}

module.exports = { redeemQuizPoints };
