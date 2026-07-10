// Poll-and-process logic for web-originated faucet claims. Mirrors the
// shape of src/quiz/payout-worker.js: poll on a timer, process a small
// batch, idempotent-by-claim-id, dry-run support.
//
// Discord-originated claims are executed INLINE by src/faucet/bot.js
// (which already legitimately holds the treasury key for other admin
// commands) and are filtered out here by `source` — this worker only ever
// touches 'web' claims, so there is no race between this worker and
// bot.js's own inline processing during the brief 'reserved' window before
// bot.js calls markProcessing().
//
// This module has NO import-time side effects and never auto-starts —
// that's payout-worker-main.js's job (the actual runner.js entry point).
// Keeping this file inert-on-import is what makes scanOnce() safely
// testable in isolation.
import {
  listClaimsByStatus,
  markProcessing,
  markSubmitted,
  markConfirmed,
  markFailed,
  markReconciling,
  releaseReservationAdministratively,
} from './claimStore.js';
import { executeFaucetPayout, categorizeTransferError } from './payoutExecutor.js';

const SCAN_MS = Math.max(1000, Number(process.env.FAUCET_PAYOUT_SCAN_MS || 5000));
const MAX_BATCH = Math.max(1, Number(process.env.FAUCET_PAYOUT_MAX_BATCH || 10));
const DRY_RUN = ['1', 'true', 'yes', 'on'].includes(String(process.env.FAUCET_PAYOUTS_DRY_RUN || '').trim().toLowerCase());

let running = false;

async function processClaim(claim) {
  await markProcessing(claim.id);

  if (DRY_RUN) {
    console.log(`[faucet-payouts] DRY RUN — would send ${claim.amountDisplay} to ${claim.wallet} (claim ${claim.id})`);
    await markSubmitted(claim.id, 'DRY_RUN_NO_SIGNATURE');
    await markConfirmed(claim.id);
    return;
  }

  try {
    const { signature } = await executeFaucetPayout({ recipientAddress: claim.wallet });
    await markSubmitted(claim.id, signature);
    await markConfirmed(claim.id);
    console.log(`[faucet-payouts] confirmed claim ${claim.id} -> ${signature}`);
  } catch (err) {
    const category = categorizeTransferError(err);
    if (category === 'uncertain') {
      await markReconciling(claim.id);
      console.warn(`[faucet-payouts] claim ${claim.id} entered reconciliation (needs admin check):`, err?.message || err);
      return;
    }
    await markFailed(claim.id, category);
    await releaseReservationAdministratively(claim.id, 'payout_failed_pre_submission');
    console.error(`[faucet-payouts] claim ${claim.id} failed pre-submission, cooldown released:`, err?.message || err);
  }
}

export async function scanOnce() {
  if (running) return { skipped: true };
  running = true;
  let processed = 0;
  try {
    const reserved = await listClaimsByStatus('reserved', MAX_BATCH);
    const webClaims = reserved.filter((c) => c.source === 'web');
    for (const claim of webClaims) {
      await processClaim(claim);
      processed += 1;
    }
    return { skipped: false, processed };
  } catch (err) {
    console.error('[faucet-payouts] scan error:', err?.message || err);
    return { skipped: false, processed, error: err?.message || String(err) };
  } finally {
    running = false;
  }
}

export function start() {
  console.log(`[faucet-payouts] starting — scan every ${SCAN_MS}ms, batch ${MAX_BATCH}, dryRun=${DRY_RUN}`);
  scanOnce();
  const interval = setInterval(scanOnce, SCAN_MS);
  return () => clearInterval(interval);
}
