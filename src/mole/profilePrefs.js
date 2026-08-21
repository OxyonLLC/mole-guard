import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, "..", "data");
const FILE_PATH = path.join(DATA_DIR, "profile_prefs.json");

function ensureDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readDb() {
  ensureDir();
  if (!fs.existsSync(FILE_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(FILE_PATH, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeDb(db) {
  ensureDir();
  fs.writeFileSync(FILE_PATH, JSON.stringify(db, null, 2));
}

function sanitize(input = {}) {
  return {
    displayName: String(input.displayName || "").trim().slice(0, 60),
    bio: String(input.bio || "").trim().slice(0, 280),
    avatarUrl: String(input.avatarUrl || "").trim().slice(0, 500),
    updatedAt: new Date().toISOString(),
  };
}

export function getProfilePrefsByUser(discordUserId) {
  const db = readDb();
  return db[String(discordUserId)] || null;
}

export function getProfilePrefsByWallet(wallet) {
  const db = readDb();
  const needle = String(wallet || "").trim();
  if (!needle) return null;
  for (const value of Object.values(db)) {
    if (String(value?.wallet || "").trim() === needle) return value;
  }
  return null;
}

export function saveProfilePrefs({ discordUserId, wallet, displayName, bio, avatarUrl, publicIdentity }) {
  const id = String(discordUserId || "").trim();
  if (!id) throw new Error("missing_discord_user");
  const db = readDb();
  const prev = db[id] || {};
  const next = {
    ...prev,
    ...sanitize({ displayName, bio, avatarUrl }),
    discordUserId: id,
    wallet: String(wallet || prev.wallet || "").trim() || null,
  };
  // PUBLIC IDENTITY IS OPT-IN AND DEFAULTS TO OFF (2026-08-21).
  //
  // People synced Discord or X to unlock payouts. That is not consent to
  // appear on a public page, and reusing it as if it were would quietly change
  // the deal they agreed to. Undefined means "leave whatever they chose
  // before" — only an explicit true or false moves it, so an unrelated profile
  // save can never switch someone's visibility on by omission.
  if (publicIdentity !== undefined) next.publicIdentity = publicIdentity === true;
  db[id] = next;
  writeDb(db);
  return next;
}
