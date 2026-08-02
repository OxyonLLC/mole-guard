/**
 * Faucet ban list, and the cluster walk that makes a ban survive a wallet
 * switch.
 *
 * The point of banning by cluster: banning a single address accomplishes
 * nothing against someone who can generate a new keypair in a second. But a
 * new wallet still has to be funded, and if it is funded from the banned
 * wallet — or from something the banned wallet funded — the chain records
 * that edge permanently. Walking those edges is what turns "banned this
 * address" into "stopped this person".
 *
 * Two deliberate asymmetries:
 *
 *  1. A DIRECT ban is enforced from local state alone and can never be
 *     bypassed by an RPC outage. Cluster expansion needs the chain, so when
 *     the RPC is unreachable it degrades to the direct check and says so.
 *     Failing open there is the deliberate choice: the faucet had a real RPC
 *     outage the same day this was written, and blocking every honest claimer
 *     during one is a worse outcome than briefly missing a cluster match.
 *
 *  2. Reverse edges (wallets this one is already known to have funded) come
 *     from the local cache, so they keep working with no RPC at all.
 *
 * A cluster match is a strong signal, not a proof of identity — two people
 * who share a funder look identical to one person with two wallets. See the
 * limitations listed in walletLinkage.js. `reviewOnly` exists so a ban can be
 * recorded and observed before it starts refusing claims.
 */

import { PublicKey } from '@solana/web3.js';
import { loadManagedJson, writeManagedJson } from './storage.js';
import { getFundersCached, knownFundedBy, readLinkageRecord } from './walletLinkage.js';

const BANS_FILE = 'wallet_bans.json';

/** How many funding hops out from the claiming wallet to look. 2 catches
 *  "banned wallet -> fresh wallet -> another fresh wallet", which is the
 *  realistic evasion; going deeper widens the blast radius of a false match
 *  faster than it catches anyone. */
export const DEFAULT_MAX_DEPTH = 2;

function emptyDb() {
  return { version: 1, bans: {} };
}

function db() {
  const raw = loadManagedJson(BANS_FILE, emptyDb());
  if (!raw || typeof raw !== 'object' || !raw.bans) return emptyDb();
  return raw;
}

function save(d) {
  writeManagedJson(BANS_FILE, d);
}

function normalize(wallet) {
  return new PublicKey(String(wallet || '').trim()).toBase58();
}

export function banWallet(wallet, { reason = '', bannedBy = '', reviewOnly = false } = {}) {
  const address = normalize(wallet);
  const d = db();
  const existing = d.bans[address];
  d.bans[address] = {
    wallet: address,
    reason: String(reason || '').slice(0, 500),
    bannedBy: String(bannedBy || '').slice(0, 100),
    reviewOnly: Boolean(reviewOnly),
    bannedAt: existing?.bannedAt || Date.now(),
    updatedAt: Date.now(),
  };
  save(d);
  return d.bans[address];
}

export function unbanWallet(wallet) {
  const address = normalize(wallet);
  const d = db();
  if (!d.bans[address]) return false;
  delete d.bans[address];
  save(d);
  return true;
}

export function getBan(wallet) {
  try {
    return db().bans[normalize(wallet)] || null;
  } catch {
    return null; // not a valid address: cannot be banned
  }
}

export function listBans() {
  return Object.values(db().bans).sort((a, b) => Number(b.bannedAt || 0) - Number(a.bannedAt || 0));
}

export function isDirectlyBanned(wallet) {
  const ban = getBan(wallet);
  return Boolean(ban && !ban.reviewOnly);
}

/**
 * Walks funding edges out from `wallet` looking for a banned address.
 *
 * Returns `{ banned, ban, path, degraded, checked }`:
 *  - `path` is the chain of addresses from the claiming wallet to the banned
 *    one, so a human can audit *why* something was refused rather than being
 *    told "computer says no".
 *  - `degraded` means the chain could not be reached, so only local knowledge
 *    (direct bans and cached edges) was consulted.
 */
export async function findBannedLink(wallet, { maxDepth = DEFAULT_MAX_DEPTH, force = false } = {}) {
  let address;
  try {
    address = normalize(wallet);
  } catch {
    return { banned: false, ban: null, path: [], degraded: false, checked: 0 };
  }

  const direct = getBan(address);
  if (direct && !direct.reviewOnly) {
    return { banned: true, ban: direct, path: [address], degraded: false, checked: 1 };
  }

  const seen = new Set([address]);
  let frontier = [[address]];
  let degraded = false;
  let checked = 1;

  for (let depth = 0; depth < maxDepth; depth += 1) {
    const next = [];
    for (const path of frontier) {
      const current = path[path.length - 1];

      const linkage = await getFundersCached(current, { force: force && depth === 0 });
      if (linkage.error) degraded = true;

      // Forward: who funded this wallet. Reverse: who this wallet funded,
      // from local cache only — that half keeps working with no RPC.
      const neighbours = [...new Set([...(linkage.funders || []), ...knownFundedBy(current)])];

      for (const neighbour of neighbours) {
        if (seen.has(neighbour)) continue;
        seen.add(neighbour);
        checked += 1;
        const ban = getBan(neighbour);
        if (ban && !ban.reviewOnly) {
          return { banned: true, ban, path: [...path, neighbour], degraded, checked };
        }
        next.push([...path, neighbour]);
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }

  return { banned: false, ban: null, path: [], degraded, checked };
}

/**
 * Everything known to be connected to `wallet`, for an admin to look at
 * before deciding anything. Read-only, and marks which members are banned.
 */
export async function describeCluster(wallet, { maxDepth = DEFAULT_MAX_DEPTH } = {}) {
  const address = normalize(wallet);
  const members = new Map([[address, { wallet: address, depth: 0, via: 'self' }]]);
  let frontier = [address];
  let degraded = false;

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const next = [];
    for (const current of frontier) {
      const linkage = await getFundersCached(current);
      if (linkage.error) degraded = true;
      for (const funder of linkage.funders || []) {
        if (members.has(funder)) continue;
        members.set(funder, { wallet: funder, depth, via: `funded ${current}` });
        next.push(funder);
      }
      for (const child of knownFundedBy(current)) {
        if (members.has(child)) continue;
        members.set(child, { wallet: child, depth, via: `funded by ${current}` });
        next.push(child);
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }

  return {
    wallet: address,
    degraded,
    members: [...members.values()].map((m) => {
      const ban = getBan(m.wallet);
      const record = readLinkageRecord(m.wallet);
      return {
        ...m,
        banned: Boolean(ban),
        reviewOnly: Boolean(ban?.reviewOnly),
        banReason: ban?.reason || null,
        scanTruncated: Boolean(record?.truncated),
      };
    }),
  };
}

export const __testing = { BANS_FILE };
