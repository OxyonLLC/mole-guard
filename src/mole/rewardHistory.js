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
  for (const row of rows) {
    const game = String(row.game || "unknown");
    byGame[game] ||= { game, claims: 0, payout: 0 };
    byGame[game].claims += 1;
    byGame[game].payout += Number(row.payout || 0);
    total += Number(row.payout || 0);
  }
  return {
    totalClaims: rows.length,
    totalPayout: Number(total.toFixed(2)),
    byGame: Object.values(byGame).sort((a, b) => b.payout - a.payout),
  };
}
