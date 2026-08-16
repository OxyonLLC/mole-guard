/**
 * The single blocklist check that every fund-release path must pass.
 *
 * WHY THIS EXISTS
 *
 * The ban lists were being enforced in some places and not others, which meant
 * "banned" quietly meant different things depending on which system was paying:
 *
 *   faucet claims  — account ban + wallet ban + funding-cluster walk  ✅
 *   HODL rewards   — account ban + direct wallet ban                  ✅
 *   game payouts   — NOTHING                                          ❌
 *
 * Verified 2026-08-16: src/games/payoutPlanner.js skipped a user for exactly
 * two reasons, `no_wallet` and `below_min`. A wallet banned from the faucet for
 * sybil abuse was still paid its game winnings on the nightly run, by a worker
 * that signs real transactions. Nothing about that was visible from inside
 * either file — you only see it by listing the payout paths side by side.
 *
 * One gate, imported by all of them, so adding a wallet to the list stops
 * every kind of payment rather than whichever ones someone remembered.
 *
 * FAIL CLOSED — AND WHY THAT DIFFERS FROM THE FAUCET
 *
 * walletBans.js deliberately fails OPEN when its cluster walk cannot reach the
 * chain: a live claimant standing in front of a broken RPC should not be
 * refused for something that is our fault. That reasoning does NOT transfer to
 * a batch payout. Here the money is already accrued and paying it out one night
 * later costs the user nothing, while paying a banned wallet is an irreversible
 * on-chain transfer. So if the blocklist cannot be read, this refuses to
 * release funds and says so.
 *
 * Direct bans only — no cluster walk. The walk needs an RPC round trip per
 * wallet (~1-2.5s, see walletBans.js) which a nightly batch cannot absorb, and
 * a direct ban is decided from local state so it can never fail open. The
 * cluster walk still runs on the faucet claim path, where it belongs: that is
 * the interactive path, and it is where new cluster members are DISCOVERED and
 * then added here.
 */

import { isDirectlyBanned, listBans } from "../faucet/walletBans.js";
import { isUserBanned, listUserBans } from "../faucet/userBans.js";

export const PAYOUT_BLOCK_REASONS = Object.freeze({
  WALLET_BANNED: "wallet_banned",
  ACCOUNT_BANNED: "account_banned",
  BLOCKLIST_UNAVAILABLE: "blocklist_unavailable",
});

/**
 * Snapshot both ban lists once, for a batch that will test many rows.
 *
 * Returns `{ ok: false }` rather than an empty blocklist when the stores cannot
 * be read. An empty set is indistinguishable from "nobody is banned", and a
 * caller that treated the two the same would pay everyone during exactly the
 * failure this is meant to catch. That is not hypothetical here: the ban list
 * was silently emptied once already (2026-08-15, see src/faucet/storage.js's
 * hasRecords note), and every consumer carried on as if the list were simply
 * clean.
 */
export function loadPayoutBlocklist() {
  try {
    // listBans()/listUserBans() include review-only records. Those are recorded
    // for observation and explicitly DO NOT refuse anything — see walletBans.js
    // line 109. Filtering them here keeps "review-only" meaning the same thing
    // on the payout path as it does on the claim path.
    const wallets = new Set(
      (listBans() || []).filter((b) => b && !b.reviewOnly).map((b) => String(b.wallet || "").trim()).filter(Boolean)
    );
    const users = new Set(
      (listUserBans() || []).filter((b) => b && !b.reviewOnly).map((b) => String(b.userId || b.user || "").trim()).filter(Boolean)
    );
    return { ok: true, wallets, users, loadedAt: new Date().toISOString() };
  } catch (error) {
    return { ok: false, error: error?.message || String(error), wallets: null, users: null };
  }
}

/**
 * Sync predicate for a preloaded blocklist. Returns a block reason, or null to
 * allow.
 *
 * Kept synchronous so pure planners (src/games/payoutPlanner.js) can call it
 * inline without becoming async and losing their testability.
 */
export function checkAgainstBlocklist({ wallet, discordUserId } = {}, blocklist) {
  if (!blocklist || blocklist.ok !== true) return PAYOUT_BLOCK_REASONS.BLOCKLIST_UNAVAILABLE;
  const w = String(wallet || "").trim();
  const u = String(discordUserId || "").trim();
  if (u && blocklist.users.has(u)) return PAYOUT_BLOCK_REASONS.ACCOUNT_BANNED;
  if (w && blocklist.wallets.has(w)) return PAYOUT_BLOCK_REASONS.WALLET_BANNED;
  return null;
}

/**
 * One-off check that reads the stores directly. For single payments where the
 * per-call cost does not matter; batches should use loadPayoutBlocklist() once
 * and then checkAgainstBlocklist() per row.
 */
export function checkPayoutAllowed({ wallet, discordUserId } = {}) {
  try {
    const u = String(discordUserId || "").trim();
    if (u && isUserBanned(u)) return { allowed: false, reason: PAYOUT_BLOCK_REASONS.ACCOUNT_BANNED };
    const w = String(wallet || "").trim();
    if (w && isDirectlyBanned(w)) return { allowed: false, reason: PAYOUT_BLOCK_REASONS.WALLET_BANNED };
    return { allowed: true, reason: null };
  } catch (error) {
    // Same fail-closed reasoning as above: an unreadable list must not read as
    // an empty one.
    return { allowed: false, reason: PAYOUT_BLOCK_REASONS.BLOCKLIST_UNAVAILABLE, error: error?.message || String(error) };
  }
}

/** Human-readable line for a hold record or a moderator log. */
export function describePayoutBlock(reason) {
  switch (reason) {
    case PAYOUT_BLOCK_REASONS.WALLET_BANNED:
      return "payout wallet is on the faucet ban list";
    case PAYOUT_BLOCK_REASONS.ACCOUNT_BANNED:
      return "Discord account is banned";
    case PAYOUT_BLOCK_REASONS.BLOCKLIST_UNAVAILABLE:
      return "the ban list could not be read — funds held rather than released unchecked";
    default:
      return "payout blocked";
  }
}
