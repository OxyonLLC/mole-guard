// Watching a service that cannot reach in.
//
// Heartbeats need the watched service to open a connection TO this machine.
// That works for anything sharing the box, and fails for anything that does
// not: the GeoHackers bot runs on the laptop, and every inbound port here is
// closed, so its heartbeats never arrived. Fixing that means firewall rules on
// this machine and a restart of the bot on the other one.
//
// Polling needs neither. This machine already reaches the laptop's API over the
// tailnet, so the guard asks instead of waiting to be told. Nothing changes on
// the watched service -- no restart, no config, no downtime.
//
// A successful probe writes the same `last_ts` a heartbeat would, so the
// existing offline sweep and Discord alerts work unchanged. A failed probe
// writes nothing, which is the point: the record ages out and the sweep raises
// the alarm exactly as it does for a service that stopped calling.

/**
 * Parse WATCHDOG_PROBES: `name=url,name=url`.
 *
 * Malformed entries are skipped rather than thrown, and reported so they are
 * not silent -- a probe nobody notices is missing is the failure this whole
 * feature exists to prevent.
 */
export function parseProbes(raw) {
  const probes = []
  const problems = []
  for (const chunk of String(raw ?? '').split(',')) {
    const entry = chunk.trim()
    if (!entry) continue
    const at = entry.indexOf('=')
    if (at < 1) { problems.push(`${entry} (expected name=url)`); continue }
    const name = entry.slice(0, at).trim()
    const url = entry.slice(at + 1).trim()
    if (!name || !url) { problems.push(`${entry} (expected name=url)`); continue }
    try { new URL(url) } catch { problems.push(`${entry} (not a URL)`); continue }
    probes.push({ name, url })
  }
  return { probes, problems }
}

/**
 * Probe one service. Resolves to true only on a 2xx.
 *
 * A timeout is required, not optional: without one a probe against a machine
 * that is powered off hangs until the OS gives up, which can be minutes, and
 * the service would look alive for the whole of it.
 */
export async function probeOnce(url, { timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, { signal: controller.signal })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Run every probe and report which answered.
 *
 * Returns names only; the caller owns the state file. Probes run together
 * because one unreachable host must not delay the rest -- with several probes
 * and a serial loop, a single dead machine could push the others past their
 * own timeout and report a healthy service as down.
 */
export async function runProbes(probes, options = {}) {
  const results = await Promise.all(
    probes.map(async ({ name, url }) => ({ name, ok: await probeOnce(url, options) })),
  )
  return {
    up: results.filter((r) => r.ok).map((r) => r.name),
    down: results.filter((r) => !r.ok).map((r) => r.name),
  }
}
