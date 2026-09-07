// Config here is read by exact name, and a name nobody reads is silent.
//
// That silence has cost real time. WATCHDOG_GEOHACKER_URL and
// WATCHDOG_GEOHACKERS_HOST were both set correctly, spelled plausibly, and read
// by nothing; so was XL1_Sender in the GeoHackers repo. The failure is invisible
// in the config file and invisible in the logs -- the service starts, behaves
// exactly as before, and the only clue is that the thing you were changing did
// not change.
//
// So say so at startup. One line naming the variable turns an afternoon of
// firewall archaeology into something read on the way past.

/**
 * Every WATCHDOG_* name this repository actually reads from the environment.
 *
 * Generated from the source rather than curated: entries are the zod schema
 * keys plus every `env.WATCHDOG_*` read anywhere under src/. That matters
 * because several belong to OTHER services sharing this .env -- WATCHDOG_URL is
 * read by src/mole/config.js, not by the watchdog -- and a list built only from
 * the watchdog's own schema would report them as unknown, sending someone to
 * delete a setting that was working.
 *
 * test/watchdog/unknownEnv.test.mjs rescans the source and fails if this drifts,
 * so a new variable cannot quietly start being reported as unrecognised.
 */
export const RECOGNISED_WATCHDOG_ENV = [
  'WATCHDOG_ALERT_CHANNEL_ID',
  'WATCHDOG_AUDIT_BOT_TAGS',
  'WATCHDOG_AUDIT_BOT_USER_IDS',
  'WATCHDOG_AUDIT_CHANNEL_ID',
  'WATCHDOG_AUDIT_ENABLED',
  'WATCHDOG_AUDIT_INTERVAL_SEC',
  'WATCHDOG_CHAT_ALLOWED_ROLE_IDS',
  'WATCHDOG_CHAT_ALLOWED_USER_IDS',
  'WATCHDOG_DATA_DIR',
  'WATCHDOG_DISCORD_TOKEN',
  'WATCHDOG_HEARTBEAT_TOKEN',
  'WATCHDOG_HOST',
  'WATCHDOG_IMPERSONATION_BAN_NAMES',
  'WATCHDOG_IMPERSONATION_ENABLED',
  'WATCHDOG_IMPERSONATION_FLAG_NAMES',
  'WATCHDOG_LOCAL_URL',
  'WATCHDOG_PORT',
  'WATCHDOG_PRESENCE_GUILD_ID',
  'WATCHDOG_PRESENCE_LOG_CHANNEL_ID',
  'WATCHDOG_PRESENCE_USER_ID',
  'WATCHDOG_PRESENCE_USER_IDS',
  'WATCHDOG_PRESENCE_USER_TAG',
  'WATCHDOG_PRESENCE_USER_TAGS',
  'WATCHDOG_PROBES',
  'WATCHDOG_SECURITY_ALLOWED_DOMAINS',
  'WATCHDOG_SECURITY_ENABLED',
  'WATCHDOG_SECURITY_LOG_CHANNEL_ID',
  'WATCHDOG_SECURITY_MIN_ACCOUNT_AGE_DAYS',
  'WATCHDOG_SECURITY_NEW_MEMBER_WINDOW_MINUTES',
  'WATCHDOG_SECURITY_TIMEOUT_MINUTES',
  'WATCHDOG_SECURITY_TRUSTED_ROLE_IDS',
  'WATCHDOG_URL',
  'WATCHDOG_UTILITY_BOT_WALLET',
]

/**
 * WATCHDOG_* names present in `env` that nothing reads.
 *
 * `known` defaults to the generated list; pass an explicit one only in tests.
 */
export function unknownWatchdogEnv(env = process.env, known = RECOGNISED_WATCHDOG_ENV) {
  const recognised = new Set(known)
  return Object.keys(env)
    .filter((key) => key.startsWith('WATCHDOG_'))
    .filter((key) => !recognised.has(key))
    // Only names carrying a value. An empty WATCHDOG_FOO= is someone clearing a
    // field, not someone expecting it to do something.
    .filter((key) => String(env[key] ?? '').trim() !== '')
    .sort()
}

/**
 * Nearest recognised name, for "did you mean".
 *
 * Two edits, not five. At five, WATCHDOG_URL suggests WATCHDOG_PORT -- which is
 * confidently wrong and points at a variable that was already correct. A typo is
 * worth catching; a different word is not a typo.
 */
export function nearestKnown(name, known = RECOGNISED_WATCHDOG_ENV) {
  let best = null
  let bestScore = Infinity
  for (const candidate of known) {
    const score = distance(name, candidate)
    if (score < bestScore) { bestScore = score; best = candidate }
  }
  return bestScore <= 2 ? best : null
}

function distance(a, b) {
  const cols = b.length + 1
  let prev = Array.from({ length: cols }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const curr = [i]
    for (let j = 1; j < cols; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = curr
  }
  return prev[cols - 1]
}
