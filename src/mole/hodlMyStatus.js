// "Will I qualify for the next HODL payout, and if not, why?" for ONE person, privately.
//
// Reuses the production eligibility code unchanged (hodlEligibility.gatherIdentities -> hodlEpochs.qualifies) with
// the profile list narrowed to the caller, so the answer is the same one the Tuesday snapshot would give right now.
// It is a forecast: balances, activity and verification can still change before the snapshot.
//
// Privacy: the reply is meant for an ephemeral (private) Discord reply. It never contains a wallet address, and it
// reads nothing about anyone else. The public `!hodl me` only points here.
import { gatherIdentities } from "./hodlEligibility.js";
import { INELIGIBLE, nextPayoutDay } from "./hodlEpochs.js";
import { listLinkedProfiles } from "./walletLink.js";

const REASON_TEXT = Object.freeze({
  [INELIGIBLE.NOT_VERIFIED]: (c) => `Your wallet is not verified yet. Verify it here: ${c.verifyUrl}`,
  [INELIGIBLE.VERIFICATION_EXPIRED]: (c) => `Your wallet verification has expired${c.expiry ? ` (${c.expiry})` : ""}. Re-verify the same wallet (about a minute): ${c.verifyUrl}`,
  [INELIGIBLE.NO_PAYOUT_WALLET]: (c) => `No payout wallet is linked. Link one here: ${c.verifyUrl}`,
  [INELIGIBLE.BELOW_MIN_HOLD]: (c) => `Your verified wallets hold less than the ${c.minHold} WinLEW minimum.`,
  [INELIGIBLE.BALANCE_UNKNOWN]: () => "Your balance could not be read just now. This is on our side; try again in a few minutes.",
  [INELIGIBLE.WALLET_ONLY_PROFILE]: () => "This profile is not linked to a Discord account.",
  [INELIGIBLE.BANNED]: () => "This account is not eligible. Contact a moderator if you think that is wrong.",
});

const isoDay = (sec) => (Number(sec) > 0 ? new Date(Number(sec) * 1000).toISOString().slice(0, 10) : null);

/** The caller's verdict, from the production eligibility code. `deps` are those gatherIdentities takes. */
export async function myHodlStatus({ discordUserId, epoch, nowSec = Math.floor(Date.now() / 1000), listProfiles = listLinkedProfiles, ...deps }) {
  if (!epoch) return { epochActive: false };
  const mine = () => listProfiles().filter((p) => String(p.discordUserId) === String(discordUserId));
  const result = await gatherIdentities({ ...deps, epoch, nowSec, listProfiles: mine });
  const next = nextPayoutDay(epoch, nowSec * 1000);
  const profile = mine()[0] || null;
  if (!profile) return { epochActive: true, linked: false, next };
  const q = result.qualified[0];
  const x = result.excluded[0];
  return {
    epochActive: true,
    linked: true,
    next,
    qualified: Boolean(q),
    reasons: x?.reasons || [],
    activeDays: q?.activeDays ?? null,
    degraded: result.degraded.length > 0,
  };
}

/** Private reply text. Never includes a wallet address or anyone else's data. */
export function formatMyHodlStatus(status, { minHold = 1000, verifyUrl = "https://winlew.co/verify/", expiresAtSec = 0, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const head = "💎 **HODL: your next payout (private)**";
  if (!status?.epochActive) return `${head}\nNo HODL epoch is running right now.`;
  if (!status.linked) return `${head}\nYou have no linked wallet yet, so you are not in the HODL snapshot. Start here: ${verifyUrl}`;
  const when = status.next ? `the payout on **${status.next.date}**` : "the next payout";
  const lines = [head];
  if (status.qualified) {
    lines.push(`✅ As things stand you **qualify** for ${when}.`);
    if (status.activeDays !== null) lines.push(`Active days in the current 7-day window: **${status.activeDays}/7** (more days, higher rate).`);
  } else {
    lines.push(`❌ As things stand you **would not qualify** for ${when}:`);
    const ctx = { verifyUrl, minHold: Number(minHold).toLocaleString("en-US"), expiry: isoDay(expiresAtSec) };
    for (const reason of status.reasons) lines.push(`• ${(REASON_TEXT[reason] || (() => reason))(ctx)}`);
  }
  const daysLeft = expiresAtSec > nowSec ? Math.floor((expiresAtSec - nowSec) / 86400) : null;
  if (status.qualified && daysLeft !== null && daysLeft <= 14) {
    lines.push(`⏳ Your verification expires in **${daysLeft} day${daysLeft === 1 ? "" : "s"}** (${isoDay(expiresAtSec)}). Re-verify before then: ${verifyUrl}`);
  }
  if (status.degraded) lines.push("_Some data could not be read just now, so this answer may be incomplete._");
  lines.push("_A forecast: the snapshot is taken Tuesday 00:00 (Denver) and can differ if balances, activity or verification change before then._");
  return lines.join("\n");
}

/** The live dependencies, shared by /mole hodl and the Monday reminder so both give the same answer. */
export async function liveHodlDeps(mint = String(process.env.WINLEW_MINT || "").trim()) {
  const { getSplBalanceUnits } = await import("./solana.js");
  const { isDirectlyBanned } = await import("../faucet/walletBans.js");
  const { isUserBanned } = await import("../faucet/userBans.js");
  const { getProofOfValueScore } = await import("./proofOfValue.js");
  const { makeLiveActiveDaysReader } = await import("./hodlActiveDaysLive.js");
  return {
    getBalance: async (w) => getSplBalanceUnits(w, mint),
    isWalletBanned: async (w) => isDirectlyBanned(w),
    isAccountBanned: async (id) => isUserBanned(id),
    getPovScore: async (id) => (await getProofOfValueScore(id))?.score ?? 0,
    getActiveDays: await makeLiveActiveDaysReader(),
  };
}

