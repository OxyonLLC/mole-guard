// Site activity log — a Discord record of what happens on the website.
//
// The reason, in the owner's words: Discord has eyes on it, and abuse there is
// witnessed. The website has nobody watching. Actions that would be noticed in
// a channel — claiming, redeeming, linking a wallet, changing a profile, buying
// merch — happen on the site in silence. This puts them where people can see
// them.
//
// THREE RULES, and they are not negotiable:
//
//   1. Never log a secret. No session tokens, no signatures, no API keys, no
//      request bodies. Everything posted here is either public on-chain data or
//      a fact about an action, never the credential that authorised it.
//   2. Never log a vote choice. Governance deliberately posts "a vote was cast"
//      and nothing more (src/mole/web.js sendGovernanceVoteMessage). A general
//      activity log must not become the leak that undoes it.
//   3. Never break the request. Every call is fire-and-forget. A Discord outage,
//      a bad webhook or a rate limit must not fail a faucet claim.

// The channel the owner nominated for site activity. A webhook is preferred —
// it needs no bot permissions and cannot read anything — but a webhook URL is a
// secret that has to be created by hand, so the bot-token path exists as a
// fallback that works with credentials already configured.
export const DEFAULT_SITE_LOG_CHANNEL_ID = "1350969543480180817";

// Discord hard-limits messages to 2000 characters. Truncating at the boundary
// would silently drop the end of a line; this leaves a visible marker instead.
const MAX_CONTENT = 1900;

// Per-event-type throttle. Without it a script hammering /api/faucet/claim turns
// the channel into the abuse rather than the record of it. Suppressed events are
// counted and reported on the next post through, so a burst is visible as a
// burst instead of vanishing.
const THROTTLE_MS = 3_000;
const _lastSent = new Map();
const _suppressed = new Map();

let _queue = Promise.resolve();

function maskWallet(value) {
  const s = String(value || "").trim();
  if (!s) return "—";
  return s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s;
}

/** A Discord mention when we have an id, never a raw id in prose. */
function mention(discordUserId) {
  const id = String(discordUserId || "").trim();
  return /^\d{5,25}$/.test(id) ? `<@${id}>` : "—";
}

function truncate(text) {
  const s = String(text || "");
  return s.length <= MAX_CONTENT ? s : `${s.slice(0, MAX_CONTENT)}\n… (truncated)`;
}

async function deliver(content) {
  // Read straight from process.env rather than getConfig(). getConfig()
  // validates the WHOLE schema and throws if anything unrelated is missing, so
  // routing logging through it would mean one bad env var silently disables the
  // audit trail — and worse, would have made the "never breaks the request"
  // tests below pass for the wrong reason. These four values are optional
  // strings that need no validation.
  const webhookUrl = process.env.SITE_LOG_WEBHOOK_URL;
  const body = {
    content: truncate(content),
    // Nothing this log posts should ever ping anyone. A channel that pings on
    // every faucet claim gets muted, and a muted channel is not oversight.
    allowed_mentions: { parse: [] },
  };

  if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`site_log_webhook_${res.status}`);
    return;
  }

  const token = process.env.MOLE_DISCORD_BOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.SITE_LOG_CHANNEL_ID || DEFAULT_SITE_LOG_CHANNEL_ID;
  if (!token || !channelId) return; // not configured — silently inert, by design

  const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bot ${token}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`site_log_channel_${res.status}`);
}

/**
 * Record something that happened on the website.
 *
 * Fire-and-forget: callers use `void logSiteEvent(...)` and never await it.
 * Returns a promise only so tests can.
 *
 * @param {object} event
 * @param {string} event.type   short machine-ish key, used for throttling
 * @param {string} event.icon   one emoji
 * @param {string} event.title  what happened, in plain words
 * @param {object} [event.fields] label -> value; values are printed as-is, so
 *                                the CALLER is responsible for never putting a
 *                                secret in one
 * @param {string} [event.discordUserId]
 * @param {string} [event.wallet] masked before sending
 */
export function logSiteEvent({ type, icon = "•", title, fields = {}, discordUserId, wallet } = {}) {
  const key = String(type || "unknown");
  const now = Date.now();
  const last = _lastSent.get(key) || 0;

  if (now - last < THROTTLE_MS) {
    _suppressed.set(key, (_suppressed.get(key) || 0) + 1);
    return Promise.resolve({ ok: true, throttled: true });
  }
  _lastSent.set(key, now);

  const held = _suppressed.get(key) || 0;
  _suppressed.delete(key);

  const lines = [`${icon} **${title}**`];
  if (discordUserId) lines.push(`• User: ${mention(discordUserId)}`);
  if (wallet) lines.push(`• Wallet: \`${maskWallet(wallet)}\``);
  for (const [label, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue;
    lines.push(`• ${label}: ${value}`);
  }
  if (held > 0) lines.push(`• _${held} similar event${held === 1 ? "" : "s"} in the last few seconds not shown_`);

  const content = lines.join("\n");

  // Serialised so a burst cannot interleave or exceed Discord's rate limit, and
  // chained off the previous send so ordering in the channel matches ordering on
  // the site.
  _queue = _queue
    .then(() => deliver(content))
    .catch((error) => {
      // Logged locally and swallowed. A failure to RECORD an action must never
      // become a failure to PERFORM it.
      console.warn("[site-log] delivery failed:", error?.message || error);
    });
  return _queue.then(() => ({ ok: true }));
}

/** Test seam — clears throttle state between cases. */
export function _resetSiteLogThrottle() {
  _lastSent.clear();
  _suppressed.clear();
}
