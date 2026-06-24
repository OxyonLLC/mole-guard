// Pure planning logic for the daily game-payout worker — no I/O, no chain calls,
// so it can be tested exhaustively. Turns a flat list of unpaid reward rows into
// a per-user payout plan, applying the dust threshold and wallet resolution.

function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

/** Stable identity for a reward row (matches the claim dedup key). */
export function rowKey(row) {
  return [
    String(row.discordUserId || ""),
    String(row.app || "mole"),
    String(row.game || ""),
    String(row.roundKey || ""),
  ].join("|");
}

/**
 * @param {Array} rows         unpaid reward rows ({ discordUserId, app, game, roundKey, payout, ... })
 * @param {(discordUserId:string)=>string|null} resolveWallet  maps a user to their payout wallet
 * @param {{ minPayout?: number }} opts
 * @returns {{
 *   entries: Array<{ discordUserId, wallet, amount, rowKeys: string[], claimCount }>,
 *   skipped: Array<{ discordUserId, amount, claimCount, reason }>,
 *   totalToPay: number,
 *   userCount: number,
 *   claimCount: number,
 * }}
 */
export function buildPayoutPlan(rows = [], resolveWallet = () => null, opts = {}) {
  const minPayout = Number.isFinite(Number(opts.minPayout)) ? Number(opts.minPayout) : 100;

  const byUser = new Map();
  for (const row of rows) {
    const id = String(row.discordUserId || "");
    if (!id) continue;
    if (!byUser.has(id)) byUser.set(id, { discordUserId: id, amount: 0, rowKeys: [], claimCount: 0 });
    const u = byUser.get(id);
    u.amount += Number(row.payout || 0);
    u.rowKeys.push(rowKey(row));
    u.claimCount += 1;
  }

  const entries = [];
  const skipped = [];
  for (const u of byUser.values()) {
    const amount = round2(u.amount);
    const base = { discordUserId: u.discordUserId, amount, claimCount: u.claimCount };
    const wallet = resolveWallet(u.discordUserId);
    if (!wallet) {
      skipped.push({ ...base, reason: "no_wallet" }); // rows stay unpaid; retry once linked
      continue;
    }
    if (amount < minPayout) {
      skipped.push({ ...base, reason: "below_min" }); // carry forward to a future night
      continue;
    }
    entries.push({ ...base, wallet, rowKeys: u.rowKeys });
  }

  // Largest payouts first — keeps the most valuable transfers in the earliest bundles.
  entries.sort((a, b) => b.amount - a.amount);

  return {
    entries,
    skipped,
    totalToPay: round2(entries.reduce((sum, e) => sum + e.amount, 0)),
    userCount: entries.length,
    claimCount: entries.reduce((sum, e) => sum + e.claimCount, 0),
  };
}

/** Split plan entries into bundles of at most `size` for per-transaction batching. */
export function chunkBundles(entries = [], size = 6) {
  const n = Math.max(1, Math.floor(Number(size) || 6));
  const out = [];
  for (let i = 0; i < entries.length; i += n) out.push(entries.slice(i, i + n));
  return out;
}
