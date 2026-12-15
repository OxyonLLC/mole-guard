// HODL eligibility AS OF a week's published boundary, so evaluation and payment can happen at different times.
//
// The published rule evaluates each week at its payout boundary: Tuesday 00:00 on the epoch's local calendar,
// which for E1 is America/Denver (07:00 UTC; no DST change Nov–Feb). hodl-pay used to evaluate at whatever moment
// it ran, so a run after the 00:10 Tuesday reboot read balances and verification hours late, and a missed week
// could not be evaluated at all. With these helpers the same eligibility code (hodlEligibility.gatherIdentities,
// buildWeeklySnapshot) runs with the boundary as its clock:
//   - verification status  -> nowSec = boundary
//   - active days          -> makeLiveActiveDaysReader({ snapshotAtMs: boundary })
//   - balances             -> makeBalanceAtReader: each wallet's WinLEW token accounts, as of the last successful
//                             transaction at or before the boundary (from chain history, not today's balance)
//   - snapshot time        -> buildWeeklySnapshot({ takenAtMs: boundary })
// First used to reconstruct E1 weeks 2 and 3 (2026-12-05); see HODL-CATCHUP-PREVIEW-E1-W2-W3.md.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The published evaluation boundary of week N: the epoch start plus (N-1) weeks. */
export function weekBoundaryMs(epoch, weekIndex) {
  const start = Number(epoch?.startMs);
  const n = Number(weekIndex);
  if (!Number.isFinite(start) || !Number.isInteger(n) || n < 1) throw new Error("weekBoundaryMs: needs an epoch with startMs and a week >= 1");
  const at = start + (n - 1) * WEEK_MS;
  if (Number.isFinite(Number(epoch?.endMs)) && at >= Number(epoch.endMs)) throw new Error(`week ${n} is past the end of epoch ${epoch?.id}`);
  return at;
}

/**
 * Balance reader as of `atMs`, with the same return shape as solana.getSplBalanceUnits ({ units, decimals }).
 * `rpc(method, params)` is injected (tests pass a stub; callers pass a JSON-RPC function for their endpoint).
 * Token accounts are those the owner holds for the mint today; an account closed before today is not seen
 * (recorded as a limitation, and `evidence` lists what was read).
 */
export function makeBalanceAtReader({ rpc, mint, atMs, maxPages = 10 }) {
  if (typeof rpc !== "function" || !mint || !Number.isFinite(Number(atMs))) throw new Error("makeBalanceAtReader: rpc, mint and atMs are required");
  const cache = new Map();
  return async function balanceAt(owner) {
    if (cache.has(owner)) return cache.get(owner);
    const accounts = (await rpc("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]))?.value ?? [];
    let units = 0n;
    let decimals = 6;
    const evidence = [];
    for (const acct of accounts) {
      const ata = acct.pubkey;
      let before;
      let found = null;
      for (let page = 0; page < maxPages && !found; page += 1) {
        const sigs = await rpc("getSignaturesForAddress", [ata, { limit: 1000, ...(before ? { before } : {}) }]);
        if (!sigs?.length) break;
        found = sigs.find((s) => s.blockTime != null && s.blockTime * 1000 <= atMs && !s.err) ?? null;
        before = sigs[sigs.length - 1].signature;
        if (sigs.length < 1000) break;
      }
      if (!found) { evidence.push({ account: ata, at: "no successful transaction at or before the boundary" }); continue; }
      const tx = await rpc("getTransaction", [found.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
      const keys = (tx?.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === "string" ? k : k.pubkey));
      const index = keys.indexOf(ata);
      const post = (tx?.meta?.postTokenBalances ?? []).find((b) => b.accountIndex === index && b.mint === mint);
      if (!post) throw new Error(`no post-balance for ${ata} in ${found.signature}`);
      units += BigInt(post.uiTokenAmount.amount);
      decimals = Number(post.uiTokenAmount.decimals);
      evidence.push({ account: ata, signature: found.signature, slot: found.slot, blockTime: found.blockTime });
    }
    const out = { units: units.toString(), decimals, evidence };
    cache.set(owner, out);
    return out;
  };
}

/** A plain JSON-RPC caller for makeBalanceAtReader (retries transient failures; never sends transactions). */
export function jsonRpc(url, { fetchImpl = fetch, retries = 4 } = {}) {
  return async (method, params) => {
    // Read-only by construction: anything that could submit or simulate a transaction is refused.
    if (!/^get[A-Z]/.test(String(method))) throw new Error(`jsonRpc: ${method} is not a read method`);
    let last;
    for (let i = 0; i <= retries; i += 1) {
      try {
        const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
        const body = await res.json();
        if (!body.error) return body.result;
        last = new Error(`${method}: ${JSON.stringify(body.error).slice(0, 160)}`);
      } catch (error) { last = error; }
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
    throw last;
  };
}

/**
 * Endpoint for the history reads. It needs getTokenAccountsByOwner and getSignaturesForAddress, which some
 * providers refuse (PublicNode refuses "indexed" calls), so it is separate from the payout RPC. Default: Solana's
 * public mainnet RPC, which served the 2026-12-05 reconstruction. Override with HODL_HISTORY_RPC_URL.
 */
export function historyRpcUrl(env = process.env) {
  return String(env.HODL_HISTORY_RPC_URL || "https://api.mainnet-beta.solana.com").trim();
}

