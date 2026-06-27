import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getMongoDb } from "../lib/mongo.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "..", "data");
const FILE_PATH = path.join(DATA_DIR, "game_reward_history.json");

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readFileDb() {
  ensureDir();
  if (!fs.existsSync(FILE_PATH)) return [];
  try {
    return JSON.parse(fs.readFileSync(FILE_PATH, "utf8")) || [];
  } catch {
    return [];
  }
}

function writeFileDb(rows) {
  ensureDir();
  fs.writeFileSync(FILE_PATH, JSON.stringify(rows, null, 2));
}

function collName() {
  return process.env.MOLE_GAME_REWARD_HISTORY_COLLECTION || "mole_game_reward_history";
}

function normalize(input = {}) {
  return {
    discordUserId: String(input.discordUserId || ""),
    app: String(input.app || "mole"),
    game: String(input.game || ""),
    roundKey: String(input.roundKey || ""),
    roundLabel: String(input.roundLabel || ""),
    baseReward: Number(input.baseReward || 0),
    multiplier: Number(input.multiplier || 1),
    payout: Number(input.payout || 0),
    wallet: input.wallet ? String(input.wallet) : null,
    meta: input.meta && typeof input.meta === "object" ? input.meta : {},
    claimedAt: input.claimedAt || new Date().toISOString(),
  };
}

export async function recordRewardClaim(input) {
  const row = normalize(input);
  if (!row.discordUserId || !row.game || !row.roundKey) {
    return { ok: false, error: "invalid_reward_claim" };
  }

  // Mongo path (only when enabled + reachable). Falls back to the JSON file when
  // Mongo is disabled (db === null) or a query fails — and logs real failures
  // instead of silently masking them.
  const db = await getMongoDb().catch((e) => {
    console.warn("[rewardHistory] mongo unavailable, using file:", e?.message || e);
    return null;
  });
  if (db) {
    try {
      const coll = db.collection(collName());
      const existing = await coll.findOne({
        discordUserId: row.discordUserId,
        app: row.app,
        game: row.game,
        roundKey: row.roundKey,
      });
      if (existing) return { ok: true, duplicate: true, row: existing };
      await coll.insertOne(row);
      return { ok: true, row };
    } catch (e) {
      console.warn("[rewardHistory] mongo write failed, using file:", e?.message || e);
    }
  }

  const rows = readFileDb();
  const exists = rows.find((r) =>
    String(r.discordUserId) === row.discordUserId &&
    String(r.app) === row.app &&
    String(r.game) === row.game &&
    String(r.roundKey) === row.roundKey
  );
  if (exists) return { ok: true, duplicate: true, row: exists };
  rows.push(row);
  writeFileDb(rows);
  return { ok: true, row };
}

export async function listRewardClaims(discordUserId, limit = 25) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit || 25)));
  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const coll = db.collection(collName());
      return await coll.find({ discordUserId: String(discordUserId) })
        .sort({ claimedAt: -1 })
        .limit(safeLimit)
        .toArray();
    } catch (e) {
      console.warn("[rewardHistory] mongo read failed, using file:", e?.message || e);
    }
  }
  return readFileDb()
    .filter((r) => String(r.discordUserId) === String(discordUserId))
    .sort((a, b) => String(b.claimedAt).localeCompare(String(a.claimedAt)))
    .slice(0, safeLimit);
}

/**
 * Rolling per-user totals for throughput caps:
 *   { dailyPayout }  — sum of banked payouts in the last 24h
 *   { hourlyClaims } — number of claims in the last 1h
 * Reads the same store the claims are written to (Mongo, falling back to file).
 */
export async function getRecentClaimStats(discordUserId, now = Date.now()) {
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  const userId = String(discordUserId);

  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const coll = db.collection(collName());
      const rows = await coll
        .find({ discordUserId: userId, claimedAt: { $gte: dayAgo } })
        .project({ payout: 1, claimedAt: 1 })
        .toArray();
      return tallyStats(rows, hourAgo);
    } catch (e) {
      console.warn("[rewardHistory] mongo stats read failed, using file:", e?.message || e);
    }
  }
  const rows = readFileDb().filter(
    (r) => String(r.discordUserId) === userId && String(r.claimedAt) >= dayAgo,
  );
  return tallyStats(rows, hourAgo);
}

function tallyStats(rows, hourAgo) {
  let dailyPayout = 0;
  let hourlyClaims = 0;
  for (const r of rows) {
    dailyPayout += Number(r.payout || 0);
    if (String(r.claimedAt) >= hourAgo) hourlyClaims += 1;
  }
  return { dailyPayout: Number(dailyPayout.toFixed(2)), hourlyClaims };
}

export async function getRewardSummary(discordUserId) {
  const rows = await listRewardClaims(discordUserId, 250);
  const byGame = {};
  let total = 0;
  let paidPayout = 0;
  let pendingPayout = 0;
  let paidClaims = 0;
  let pendingClaims = 0;
  for (const row of rows) {
    const game = String(row.game || "unknown");
    byGame[game] ||= { game, claims: 0, payout: 0 };
    byGame[game].claims += 1;
    byGame[game].payout += Number(row.payout || 0);
    total += Number(row.payout || 0);
    if (row.paid === true) {
      paidPayout += Number(row.payout || 0);
      paidClaims += 1;
    } else {
      pendingPayout += Number(row.payout || 0);
      pendingClaims += 1;
    }
  }
  return {
    totalClaims: rows.length,
    totalPayout: Number(total.toFixed(2)),
    paidClaims,
    paidPayout: Number(paidPayout.toFixed(2)),
    pendingClaims,
    pendingPayout: Number(pendingPayout.toFixed(2)),
    byGame: Object.values(byGame).sort((a, b) => b.payout - a.payout),
  };
}

// ── Payout bookkeeping (for the daily game-payout worker) ──────────────────
// A claim is "unpaid" until the worker sends its WinLEW and marks it paid.
// Marking paid does NOT change getRewardSummary totals (winnings stay counted);
// it only stops the worker from paying the same rows twice.

function parseRowKey(key) {
  const parts = String(key || "").split("|");
  return {
    discordUserId: parts[0] || "",
    app: parts[1] || "mole",
    game: parts[2] || "",
    roundKey: parts.slice(3).join("|"),
  };
}

export async function listUnpaidClaims(limit = 5000) {
  const safeLimit = Math.max(1, Math.min(50000, Number(limit || 5000)));
  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const coll = db.collection(collName());
      return await coll.find({ paid: { $ne: true } }).limit(safeLimit).toArray();
    } catch (e) {
      console.warn("[rewardHistory] mongo unpaid read failed, using file:", e?.message || e);
    }
  }
  return readFileDb().filter((r) => r.paid !== true).slice(0, safeLimit);
}

// Move every claim row from one identity to another (guest -> Discord user on
// connect). Idempotent: once moved, a re-run matches nothing. roundKeys carry
// random tokens so guest/user collisions are effectively impossible.
export async function reassignClaims(fromId, toId) {
  const from = String(fromId || "");
  const to = String(toId || "");
  if (!from || !to || from === to) return { ok: true, moved: 0 };
  const set = { discordUserId: to, reassignedFrom: from, reassignedAt: new Date().toISOString() };

  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const coll = db.collection(collName());
      const res = await coll.updateMany({ discordUserId: from }, { $set: set });
      return { ok: true, moved: res.modifiedCount || 0 };
    } catch (e) {
      console.warn("[rewardHistory] mongo reassign failed, using file:", e?.message || e);
    }
  }
  const rows = readFileDb();
  let moved = 0;
  for (const r of rows) {
    if (String(r.discordUserId) === from) { Object.assign(r, set); moved += 1; }
  }
  if (moved) writeFileDb(rows);
  return { ok: true, moved };
}

export async function markClaimsPaid(rowKeys = [], meta = {}) {
  const ids = (Array.isArray(rowKeys) ? rowKeys : [])
    .map(parseRowKey)
    .filter((p) => p.discordUserId && p.game && p.roundKey);
  if (!ids.length) return { ok: true, updated: 0 };

  const set = {
    paid: true,
    paidAt: meta.paidAt || new Date().toISOString(),
    paidTx: meta.tx || null,
    paidBatch: meta.batchId || null,
  };

  const db = await getMongoDb().catch(() => null);
  if (db) {
    try {
      const coll = db.collection(collName());
      const or = ids.map((p) => ({ discordUserId: p.discordUserId, app: p.app, game: p.game, roundKey: p.roundKey }));
      const res = await coll.updateMany({ $or: or, paid: { $ne: true } }, { $set: set });
      return { ok: true, updated: res.modifiedCount || 0 };
    } catch (e) {
      console.warn("[rewardHistory] mongo markPaid failed, using file:", e?.message || e);
    }
  }

  const rows = readFileDb();
  const idSet = new Set(ids.map((p) => `${p.discordUserId}|${p.app}|${p.game}|${p.roundKey}`));
  let updated = 0;
  for (const r of rows) {
    const k = `${r.discordUserId}|${r.app || "mole"}|${r.game}|${r.roundKey}`;
    if (idSet.has(k) && r.paid !== true) { Object.assign(r, set); updated += 1; }
  }
  if (updated) writeFileDb(rows);
  return { ok: true, updated };
}
