// Opt-in private reminders about wallet verification and HODL eligibility (owner-approved 2026-12-05).
//
// Rules, all enforced here and tested:
//   - OFF by default. Nobody gets a DM unless they ran `/mole remind on`. `/mole remind off` stops everything.
//   - At most three kinds, each at most ONCE per verification cycle (keyed by the expiry) or per payout week:
//       pre7      7 days or less before the payout wallet's verification expires
//       expired   within 7 days after it expired (never again for that cycle)
//       monday    on Monday (America/Denver), if the forecast says you would not qualify on Tuesday
//   - No repetition: a reminder is recorded after it is sent, or after it is refused (DMs closed), so a closed
//     inbox is never retried in a loop.
//   - Nothing public, and no wallet address is ever in the text.
//   - Sending is a separate switch (VERIFICATION_REMINDERS_ENABLED, default off) so deploying this code sends nothing.
// The 91-day policy is only reported, never changed.
import { readJson, writeJson } from "./storage.js";

const PREFS_FILE = "verification_reminder_prefs.json";
const DAY = 86400;

export function readPrefs() { return readJson(PREFS_FILE, {}); }

/** Opt in or out. Returns the new state. Opting out keeps the record of what was sent (no re-sends on opt-in). */
export function setOptIn(discordUserId, on, nowIso = new Date().toISOString()) {
  const prefs = readPrefs();
  const id = String(discordUserId);
  prefs[id] = { ...(prefs[id] || { sent: {} }), optedIn: Boolean(on), updatedAt: nowIso };
  writeJson(PREFS_FILE, prefs);
  return prefs[id];
}

export function getOptIn(discordUserId) {
  return Boolean(readPrefs()[String(discordUserId)]?.optedIn);
}

/** Monday on the epoch's calendar (America/Denver), as YYYY-MM-DD, or null if it is not Monday there. */
export function denverMonday(nowSec) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(nowSec * 1000));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return get("weekday") === "Mon" ? `${get("year")}-${get("month")}-${get("day")}` : null;
}

const fmtDay = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

/**
 * What to send now. Pure: `people` = [{ discordUserId, expiresAtSec }] for opted-in users (payout wallet's expiry);
 * `forecast(discordUserId)` = async () => { qualified, reasons } (the /mole hodl forecast), only used on Mondays.
 */
export async function planReminders({ prefs, people, nowSec, verifyUrl, forecast }) {
  const out = [];
  const monday = denverMonday(nowSec);
  for (const { discordUserId, expiresAtSec } of people) {
    const pref = prefs[String(discordUserId)];
    if (!pref?.optedIn) continue; // default off, and off means off
    const sent = pref.sent || {};
    const exp = Number(expiresAtSec || 0);
    if (exp > 0) {
      const days = Math.floor((exp - nowSec) / DAY);
      const preKey = `pre7:${exp}`;
      const expKey = `expired:${exp}`;
      if (exp > nowSec && days <= 7 && !sent[preKey]) {
        out.push({ discordUserId, key: preKey, text: `⏳ Your WinLEW wallet verification expires in ${days} day${days === 1 ? "" : "s"} (${fmtDay(exp)}). Re-verify the same wallet before then to keep HODL rewards: ${verifyUrl}` });
        continue; // one DM per person per run
      }
      if (exp <= nowSec && nowSec - exp <= 7 * DAY && !sent[expKey]) {
        out.push({ discordUserId, key: expKey, text: `🔒 Your WinLEW wallet verification expired on ${fmtDay(exp)}, so HODL rewards are paused. Re-verify the same wallet (about a minute): ${verifyUrl}` });
        continue;
      }
    }
    if (monday && !sent[`monday:${monday}`] && typeof forecast === "function") {
      const f = await forecast(discordUserId);
      if (f && f.qualified === false) {
        out.push({ discordUserId, key: `monday:${monday}`, text: `💎 HODL pays tomorrow. As things stand you would not qualify. Run \`/mole hodl\` for the reason and the fix (only you see it).` });
      }
    }
  }
  return out;
}

/**
 * Send what planReminders returns. `send(discordUserId, text)` must resolve true when delivered and false when
 * refused (DMs closed). Either way the key is recorded, so nothing repeats.
 */
export async function runReminders({ plan, send, nowIso = new Date().toISOString() }) {
  const prefs = readPrefs();
  const results = [];
  for (const item of plan) {
    let delivered = false;
    try { delivered = Boolean(await send(item.discordUserId, item.text)); } catch { delivered = false; }
    const id = String(item.discordUserId);
    prefs[id] = prefs[id] || { optedIn: true, sent: {} };
    prefs[id].sent = { ...(prefs[id].sent || {}), [item.key]: { at: nowIso, delivered } };
    results.push({ discordUserId: id, key: item.key, delivered });
  }
  if (plan.length) writeJson(PREFS_FILE, prefs);
  return results;
}

export function remindersEnabled(env = process.env) {
  return String(env.VERIFICATION_REMINDERS_ENABLED || "").trim().toLowerCase() === "true";
}
