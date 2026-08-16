import { loadManagedJson, refreshManagedJson, writeManagedJson } from '../faucet/storage.js';
import { isIpLiteral, normalizeIp } from '../mole/clientIp.js';

const BANS_FILE = 'ip_bans.json';
const REFRESH_MAX_AGE_MS = 10_000;
const MAX_REASON_LEN = 500;
const MAX_BANNED_BY_LEN = 120;

let lastRefreshAt = 0;

function emptyDb() {
  return { version: 1, bans: {} };
}

function db() {
  const raw = loadManagedJson(BANS_FILE, emptyDb());
  if (!raw || typeof raw !== 'object' || !raw.bans || typeof raw.bans !== 'object') return emptyDb();
  return raw;
}

function save(next) {
  writeManagedJson(BANS_FILE, next);
}

export function normalizeIpBanTarget(input) {
  const value = normalizeIp(input);
  if (!isIpLiteral(value)) throw new Error(`not_an_ip_address:${String(input || '').trim().slice(0, 64)}`);
  return value;
}

export function parseIpBanTtl(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return null;
  const match = /^(\d+)([smhdw])$/.exec(raw);
  if (!match) throw new Error(`invalid_ttl:${raw.slice(0, 32)}`);
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`invalid_ttl:${raw.slice(0, 32)}`);

  const unitMs = {
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
    w: 604_800_000,
  }[match[2]];

  return amount * unitMs;
}

function isExpired(entry, now = Date.now()) {
  return Number(entry?.expiresAt || 0) > 0 && Number(entry.expiresAt) <= now;
}

function purgeExpired(state, now = Date.now()) {
  let changed = false;
  for (const [ip, entry] of Object.entries(state?.bans || {})) {
    if (!isExpired(entry, now)) continue;
    delete state.bans[ip];
    changed = true;
  }
  return changed;
}

function activeBanRecord(input, now = Date.now()) {
  let ip;
  try {
    ip = normalizeIpBanTarget(input);
  } catch {
    return null;
  }
  const entry = db().bans[ip];
  if (!entry || isExpired(entry, now)) return null;
  return entry;
}

export function addIpBan(ip, { reason = '', bannedBy = '', ttlMs = null } = {}) {
  const address = normalizeIpBanTarget(ip);
  const now = Date.now();
  const state = db();
  purgeExpired(state, now);

  const existing = state.bans[address];
  state.bans[address] = {
    ip: address,
    reason: String(reason || '').slice(0, MAX_REASON_LEN),
    bannedBy: String(bannedBy || '').slice(0, MAX_BANNED_BY_LEN),
    bannedAt: existing?.bannedAt || now,
    updatedAt: now,
    expiresAt: Number(ttlMs) > 0 ? now + Number(ttlMs) : null,
  };
  save(state);
  return state.bans[address];
}

export function removeIpBan(ip) {
  const address = normalizeIpBanTarget(ip);
  const state = db();
  purgeExpired(state);
  if (!state.bans[address]) return false;
  delete state.bans[address];
  save(state);
  return true;
}

export function listIpBans() {
  const now = Date.now();
  const state = db();
  const changed = purgeExpired(state, now);
  if (changed) save(state);
  return Object.values(state.bans).sort((a, b) => Number(b.bannedAt || 0) - Number(a.bannedAt || 0));
}

export function getIpBan(ip) {
  return activeBanRecord(ip);
}

export async function refreshIpDenylist({ maxAgeMs = REFRESH_MAX_AGE_MS } = {}) {
  const now = Date.now();
  if (now - lastRefreshAt < maxAgeMs) return false;
  lastRefreshAt = now;
  return refreshManagedJson(BANS_FILE).catch(() => false);
}

export async function checkIpBan(ip, { maxAgeMs = REFRESH_MAX_AGE_MS } = {}) {
  try {
    await refreshIpDenylist({ maxAgeMs });
  } catch {
    return { blocked: false, ban: null };
  }
  const ban = activeBanRecord(ip);
  return ban ? { blocked: true, ban } : { blocked: false, ban: null };
}

export const __testing = {
  BANS_FILE,
  REFRESH_MAX_AGE_MS,
  emptyDb,
  isExpired,
  purgeExpired,
};
