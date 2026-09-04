import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { unknownWatchdogEnv, nearestKnown, RECOGNISED_WATCHDOG_ENV } from '../../src/watchdog/unknownEnv.js'

const KNOWN = ['WATCHDOG_PORT', 'WATCHDOG_HEARTBEAT_TOKEN', 'WATCHDOG_DATA_DIR', 'WATCHDOG_HOST']

describe('unknownWatchdogEnv', () => {
  test('names a variable nothing reads', () => {
    assert.deepEqual(
      unknownWatchdogEnv({ WATCHDOG_GEOHACKERS_HOST: '0.0.0.0', WATCHDOG_PORT: '8790' }, KNOWN),
      ['WATCHDOG_GEOHACKERS_HOST'],
    )
  })

  test('stays quiet about everything it does read', () => {
    assert.deepEqual(
      unknownWatchdogEnv({ WATCHDOG_PORT: '8790', WATCHDOG_HOST: '0.0.0.0', WATCHDOG_DATA_DIR: './d' }, KNOWN),
      [],
    )
  })

  test('ignores an empty value, which is someone clearing a field', () => {
    assert.deepEqual(unknownWatchdogEnv({ WATCHDOG_MADE_UP: '   ' }, KNOWN), [])
  })

  test('ignores variables that are not WATCHDOG_*', () => {
    assert.deepEqual(unknownWatchdogEnv({ DISCORD_TOKEN: 'x', PORT: '1' }, KNOWN), [])
  })

  test('reports several, sorted, so the list reads the same every start', () => {
    assert.deepEqual(
      unknownWatchdogEnv({ WATCHDOG_ZEBRA: 'a', WATCHDOG_ALPHA: 'b' }, KNOWN),
      ['WATCHDOG_ALPHA', 'WATCHDOG_ZEBRA'],
    )
  })

  test('does not flag variables belonging to sibling services', () => {
    // WATCHDOG_URL is read by src/mole/config.js, not by the watchdog. Warning
    // about it would send someone to delete a setting that is working -- this
    // is exactly what the first version of this check did.
    assert.ok(RECOGNISED_WATCHDOG_ENV.includes('WATCHDOG_URL'))
    assert.deepEqual(unknownWatchdogEnv({ WATCHDOG_URL: 'http://localhost:8790' }), [])
  })
})

describe('nearestKnown', () => {
  test('suggests the variable that was probably meant', () => {
    assert.equal(nearestKnown('WATCHDOG_PORTT', KNOWN), 'WATCHDOG_PORT')
  })

  test('does not mistake a different word for a typo', () => {
    // WATCHDOG_URL is four edits from WATCHDOG_PORT. A looser threshold
    // suggested exactly that, which is confidently wrong.
    assert.equal(nearestKnown('WATCHDOG_URL', ['WATCHDOG_PORT']), null)
  })
})

describe('RECOGNISED_WATCHDOG_ENV', () => {
  test('matches what the source actually reads', () => {
    // Regenerated from src/ on every run: a new env var, or one that stops
    // being read, fails here instead of quietly becoming a false warning.
    const found = new Set()
    const walk = (dir) => {
      for (const entry of readdirSync(dir)) {
        if (entry === 'node_modules' || entry === 'public') continue
        const p = join(dir, entry)
        if (statSync(p).isDirectory()) { walk(p); continue }
        if (!p.endsWith('.js') || p.endsWith('unknownEnv.js')) continue
        const src = readFileSync(p, 'utf8')
        for (const m of src.matchAll(/(?:process\.)?env\.(WATCHDOG_[A-Z_0-9]+)/g)) found.add(m[1])
        // zod schema keys in ANY config module: several services share this
        // .env and declare their own WATCHDOG_* settings.
        for (const m of src.matchAll(/^\s+(WATCHDOG_[A-Z_0-9]+)\s*:\s*z\./gm)) found.add(m[1])
      }
    }
    walk('src')
    assert.deepEqual(
      [...RECOGNISED_WATCHDOG_ENV].sort(),
      [...found].sort(),
      'RECOGNISED_WATCHDOG_ENV has drifted from the source — regenerate it',
    )
  })
})
