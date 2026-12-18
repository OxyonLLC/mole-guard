// Failure visibility for the XL1 arcade payout worker (winlew-arcade-payouts).
// Before this, every failed cycle logged the same fixed line and nothing reached Discord, so a failing
// worker was invisible (12-15..12-17: dozens of failed cycles, no reason anywhere).
// Same rules as the Blitz bridge (src/xl1-blitz/notify.js): only a short [a-z0-9_] reason code is ever
// printed or posted. Never SDK error text, URLs, hosts or tokens.
import { logSiteEvent } from '../mole/siteLog.js';

/** A short, credential-free reason code for an error: its message reduced to [a-z0-9_], else its name. */
export function safeReason(error) {
  const clean = value => String(value || '').replace(/[^a-z0-9_]/gi, '').slice(0, 60);
  return clean(error?.code) || clean(error?.message) || clean(error?.name) || 'unknown';
}

/**
 * Tracks consecutive failed cycles and posts to the Discord site log: once when `threshold` failures in a row
 * are reached, and once when a cycle next succeeds after that. Posting is fire-and-forget and never throws.
 */
export function createFailureAlerts({ network = 'mainnet', threshold = 3, post = logSiteEvent } = {}) {
  let inARow = 0, alerted = false, lastReason = null;
  const send = event => { try { Promise.resolve(post({ source: 'ARCADE', ...event })).catch(() => {}); } catch {} };
  return {
    failed(reason) {
      inARow += 1; lastReason = reason;
      if (inARow === threshold) {
        alerted = true;
        send({ type: 'arcade-payouts-failing', outcome: 'fail',
          title: `XL1 Arcade payouts are failing (${threshold} cycles in a row)`,
          fields: { Reason: reason, Network: network, Worker: 'winlew-arcade-payouts' } });
      }
      return inARow;
    },
    ok() {
      if (alerted) send({ type: 'arcade-payouts-recovered', icon: '✅',
        title: 'XL1 Arcade payouts recovered', fields: { 'Failed cycles': String(inARow), 'Last reason': lastReason, Network: network } });
      inARow = 0; alerted = false; lastReason = null;
    },
    get inARow() { return inARow; },
  };
}
