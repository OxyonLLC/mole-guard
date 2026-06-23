import { nanoid } from 'nanoid';
import { readJson, writeJson } from './storage.js';

const SESSION_FILE = 'sessions.json';

function db() { return readJson(SESSION_FILE, {}); }
function save(d) { writeJson(SESSION_FILE, d); }

export function createSession(discordUserId) {
  const d = db();
  const token = nanoid(32);
  const now = Math.floor(Date.now()/1000);
  d[token] = { discordUserId: String(discordUserId), created_at: now, expires_at: now + 15*60 };
  save(d);
  return token;
}

export function getSession(token) {
  const d = db();
  const rec = d[String(token)];
  if (!rec) return null;
  if (rec.expires_at < Math.floor(Date.now()/1000)) return null;
  return rec;
}
