/**
 * Identity-age gate for wallet verification.
 *
 * WHY THIS EXISTS
 *
 * Before this file, verification proved exactly one thing: "this person has a
 * Discord account." A Discord account is free and takes about fifteen seconds
 * to make — which is the same cost as generating a Solana keypair, the very
 * thing verification is supposed to be a defence against. On 2026-08-16 an
 * operator signed in with 19 freshly generated wallets in under 40 minutes;
 * nothing about requiring a Discord account would have slowed that down, since
 * they could have made 19 Discord accounts just as fast.
 *
 * A sybil gate is worth exactly what a second identity COSTS. So this gate does
 * not ask "do you have an account" — it asks "how long have you had it", which
 * is the one property an attacker cannot manufacture on demand. Aged accounts
 * can be bought, so this raises the price rather than closing the door; that is
 * the honest description of what it buys you.
 *
 * TWO SIGNALS, DELIBERATELY DIFFERENT IN STRENGTH
 *
 *  1. ACCOUNT AGE — derived from the Discord snowflake itself. The creation
 *     timestamp is encoded in the top 42 bits of the id, so this needs no API
 *     call, cannot rate-limit, cannot time out, and cannot be spoofed: the id
 *     IS the account. This check therefore never fails open.
 *
 *  2. GUILD MEMBERSHIP AGE + MEMBERSHIP SCREENING — needs a Discord API call,
 *     so it can fail for reasons that have nothing to do with the user (bot
 *     token missing, Discord down, 429). Those FAIL OPEN, matching the
 *     deliberate precedent in walletBans.js: refusing every honest person
 *     during an outage is a worse outcome than briefly missing a signal. The
 *     result says which checks actually ran so the caller can log it honestly
 *     rather than implying a clean pass.
 *
 * This gate applies at LINK time only. It never retroactively un-verifies
 * anyone: an existing verified wallet is unaffected, and a re-verification
 * after TTL expiry re-runs the gate, which an aged account passes trivially.
 */

import { getConfig } from "./config.js";
import { withAppeal } from "../services/appealContact.js";

/** Discord's epoch (2015-01-01T00:00:00Z) in ms. Snowflake timestamps are
 *  offsets from this, not from the Unix epoch. */
export const DISCORD_EPOCH_MS = 1420070400000;

export const IDENTITY_REASONS = Object.freeze({
  ACCOUNT_TOO_NEW: "account_too_new",
  GUILD_TOO_NEW: "guild_membership_too_new",
  SCREENING_PENDING: "membership_screening_pending",
  NOT_IN_GUILD: "not_in_guild",
});

const DAY_MS = 86400000;

/**
 * Creation time encoded in a Discord snowflake, or null if the value is not a
 * snowflake at all (e.g. our own `wallet:<sha256>` provisional ids).
 *
 * BigInt, not `Number(id) >> 22`. JavaScript's `>>` coerces its operand to
 * INT32 first, so a 19-digit snowflake wraps and the expression returns a
 * timestamp of roughly "Discord's epoch plus a few hundred ms" — a value that
 * is garbage but still looks like a plausible date, which is the dangerous
 * kind of wrong. It would make every account appear ~11 years old and pass any
 * threshold.
 *
 * (Float division by 2^22 would in fact be correct here — the precision Number
 * loses on a 64-bit snowflake is in bits below 22, which the shift discards
 * anyway. BigInt is used because it is exact by construction rather than by a
 * coincidence that needs explaining.)
 */
export function accountCreatedAtMs(discordUserId) {
  const raw = String(discordUserId || "").trim();
  if (!/^\d{17,20}$/.test(raw)) return null;
  try {
    return Number((BigInt(raw) >> 22n) + BigInt(DISCORD_EPOCH_MS));
  } catch {
    return null;
  }
}

/** Whole days between two ms timestamps, floored, never negative. */
export function ageInDays(fromMs, nowMs = Date.now()) {
  if (!Number.isFinite(fromMs) || !Number.isFinite(nowMs)) return null;
  return Math.max(0, Math.floor((nowMs - fromMs) / DAY_MS));
}

export function identityGateConfig(cfg = getConfig()) {
  const num = (value, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const bool = (value, fallback) => {
    if (value == null || value === "") return fallback;
    const v = String(value).trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(v)) return true;
    if (["0", "false", "no", "off"].includes(v)) return false;
    return fallback;
  };
  return {
    enabled: bool(cfg.IDENTITY_GATE_ENABLED ?? process.env.IDENTITY_GATE_ENABLED, true),
    minAccountAgeDays: num(cfg.IDENTITY_MIN_ACCOUNT_AGE_DAYS ?? process.env.IDENTITY_MIN_ACCOUNT_AGE_DAYS, 30),
    minGuildDays: num(cfg.IDENTITY_MIN_GUILD_DAYS ?? process.env.IDENTITY_MIN_GUILD_DAYS, 7),
    requireScreening: bool(cfg.IDENTITY_REQUIRE_SCREENING ?? process.env.IDENTITY_REQUIRE_SCREENING, true),
  };
}

/**
 * Pure decision function — no I/O, so every branch is directly testable.
 *
 * `guildFacts` is null when the membership lookup could not run. That is NOT
 * treated as a refusal (see the fail-open note at the top); it is recorded in
 * `checksRun` so the caller can tell "passed everything" apart from "passed the
 * only check we could make".
 *
 * @param {object} input
 * @param {string} input.discordUserId
 * @param {{joinedAtMs:number|null, pending:boolean, inGuild:boolean}|null} [input.guildFacts]
 * @param {number} [input.now]
 * @param {object} [input.gate]  identityGateConfig() result
 */
export function evaluateIdentityAge({ discordUserId, guildFacts = null, now = Date.now(), gate = identityGateConfig() }) {
  const checksRun = [];
  const details = {};

  if (!gate.enabled) return { ok: true, skipped: "gate_disabled", checksRun, details };

  const createdAt = accountCreatedAtMs(discordUserId);
  // Not a Discord snowflake — this gate has nothing to say about it. Callers
  // must not read "ok" here as "identity verified"; it means "not applicable".
  if (createdAt == null) return { ok: true, skipped: "not_a_discord_id", checksRun, details };

  const accountDays = ageInDays(createdAt, now);
  details.accountCreatedAt = new Date(createdAt).toISOString();
  details.accountAgeDays = accountDays;
  checksRun.push("account_age");

  if (gate.minAccountAgeDays > 0 && accountDays < gate.minAccountAgeDays) {
    return {
      ok: false,
      reason: IDENTITY_REASONS.ACCOUNT_TOO_NEW,
      required: gate.minAccountAgeDays,
      actual: accountDays,
      checksRun,
      details,
    };
  }

  // Everything below needs the Discord API. Absent facts = check did not run.
  if (!guildFacts) {
    return { ok: true, degraded: "guild_lookup_unavailable", checksRun, details };
  }

  if (!guildFacts.inGuild) {
    return { ok: false, reason: IDENTITY_REASONS.NOT_IN_GUILD, checksRun, details };
  }

  if (gate.requireScreening && guildFacts.pending === true) {
    checksRun.push("membership_screening");
    return { ok: false, reason: IDENTITY_REASONS.SCREENING_PENDING, checksRun, details };
  }
  if (gate.requireScreening) checksRun.push("membership_screening");

  if (gate.minGuildDays > 0) {
    // joinedAtMs missing while inGuild is true means Discord returned a member
    // object without joined_at. Treat as unavailable, not as age zero — reading
    // a missing field as "joined just now" would refuse long-standing members.
    if (!Number.isFinite(guildFacts.joinedAtMs)) {
      return { ok: true, degraded: "joined_at_missing", checksRun, details };
    }
    const guildDays = ageInDays(guildFacts.joinedAtMs, now);
    details.joinedAt = new Date(guildFacts.joinedAtMs).toISOString();
    details.guildMembershipDays = guildDays;
    checksRun.push("guild_membership_age");
    if (guildDays < gate.minGuildDays) {
      return {
        ok: false,
        reason: IDENTITY_REASONS.GUILD_TOO_NEW,
        required: gate.minGuildDays,
        actual: guildDays,
        checksRun,
        details,
      };
    }
  }

  return { ok: true, checksRun, details };
}

/** User-facing explanation. Deliberately says what is required and when they
 *  will qualify — a bare "denied" reads as a bug and generates support load —
 *  and always carries the appeal route, because this gate refuses real people
 *  too (someone who genuinely joined Discord last week is indistinguishable
 *  here from someone who made an account to farm the faucet). */
export function explainIdentityRefusal(result) {
  if (!result || result.ok) return null;
  return withAppeal(identityRefusalReason(result));
}

function identityRefusalReason(result) {
  switch (result.reason) {
    case IDENTITY_REASONS.ACCOUNT_TOO_NEW:
      return `Your Discord account is ${result.actual} day(s) old. Verification needs an account at least ${result.required} days old — this keeps automated wallet farms out. You'll qualify in ${Math.max(1, result.required - result.actual)} day(s).`;
    case IDENTITY_REASONS.GUILD_TOO_NEW:
      return `You joined the server ${result.actual} day(s) ago. Verification needs ${result.required} days of membership. You'll qualify in ${Math.max(1, result.required - result.actual)} day(s).`;
    case IDENTITY_REASONS.SCREENING_PENDING:
      return "Please finish Discord's membership screening (accept the server rules) in the server, then verify again.";
    case IDENTITY_REASONS.NOT_IN_GUILD:
      return "Join the WinLEW Discord server before verifying your wallet.";
    default:
      return "Verification is not available for this account yet.";
  }
}
