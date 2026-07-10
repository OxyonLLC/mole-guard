// Single source of truth for faucet configuration. Both the Discord bot
// (src/faucet/bot.js) and the website (src/mole/web.js's /api/faucet/*
// routes, via src/faucet/service.js) read faucet policy through this module
// so the two platforms can never silently disagree on the drip amount,
// cooldown length, or holder-check threshold — which matters because they
// share one atomic reservation (src/faucet/claimStore.js).
//
// Same env var names and same defaults as the original src/faucet/bot.js /
// faucet.js, deliberately not renamed, so existing .env files keep working.

import { assertSafeDecimalAmount } from './amount.js';

function parseBoolean(value, fallback = false) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (!normalized) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(normalized);
}

/**
 * Reads current faucet config from process.env. Computed fresh on every
 * call (not cached at module load) so tests can mutate env vars and Discord
 * `.env` reloads take effect without a process restart mattering here.
 */
export function getFaucetConfig() {
  const dripAmountRaw = String(process.env.DRIP_AMOUNT ?? '1000').trim() || '1000';
  assertSafeDecimalAmount(dripAmountRaw); // throws on a catastrophic misconfiguration

  const cooldownHours = Number(process.env.FAUCET_COOLDOWN_HOURS || 24);
  if (!Number.isFinite(cooldownHours) || cooldownHours <= 0) {
    throw new Error(`invalid_FAUCET_COOLDOWN_HOURS:${process.env.FAUCET_COOLDOWN_HOURS}`);
  }

  const minHolderBalance = Number(process.env.FAUCET_MIN_HOLDER_BALANCE || 1);
  if (!Number.isFinite(minHolderBalance) || minHolderBalance < 0) {
    throw new Error(`invalid_FAUCET_MIN_HOLDER_BALANCE:${process.env.FAUCET_MIN_HOLDER_BALANCE}`);
  }

  const winlewMint = String(process.env.WINLEW_MINT || '').trim();
  if (!winlewMint) throw new Error('missing_WINLEW_MINT');

  return {
    dripAmountDecimal: dripAmountRaw,
    tokenSymbol: String(process.env.TOKEN_SYMBOL || 'WinLEW').trim(),
    cooldownHours,
    cooldownMs: Math.round(cooldownHours * 60 * 60 * 1000),
    minHolderBalance,
    holderCheckEnabled: !parseBoolean(process.env.DISABLE_FAUCET_HOLDER_CHECK, false),
    winlewMint,
    rpcUrl: String(process.env.RPC_URL || 'https://solana-rpc.publicnode.com').trim(),
    botKeypairPath: String(process.env.BOT_KEYPAIR_PATH || '').trim(),
    // Faucet-wide kill switch, off by default (unset = enabled). Distinct from
    // the holder-check toggle — this disables claiming entirely.
    enabled: !parseBoolean(process.env.FAUCET_DISABLED, false),
    // Optional. Lets eligibility checks reject "claim to the treasury's own
    // address" WITHOUT the web process ever reading the keypair file (only
    // src/faucet/keypair.js does that, and only bot.js/payout-worker.js call
    // it). Recommended but not required — if unset, that specific check is
    // skipped; every other eligibility/cooldown rule still applies.
    treasuryPubkey: String(process.env.FAUCET_TREASURY_PUBKEY || '').trim() || null,
  };
}
