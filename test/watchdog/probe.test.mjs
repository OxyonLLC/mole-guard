import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { parseProbes, probeOnce, runProbes } from '../../src/watchdog/probe.js'

describe('parseProbes', () => {
  test('reads name=url pairs', () => {
    const { probes, problems } = parseProbes(
      'geohackers-api=http://100.113.183.126:8791/health,geohackers-bot=http://100.113.183.126:8791/public')
    assert.deepEqual(probes.map(p => p.name), ['geohackers-api', 'geohackers-bot'])
    assert.deepEqual(problems, [])
  })

  test('reports a malformed entry instead of dropping it silently', () => {
    // A probe nobody notices is missing is the exact failure this feature is
    // for, so a typo has to be loud.
    const { probes, problems } = parseProbes('good=http://x.test/health,broken,also=notaurl')
    assert.deepEqual(probes.map(p => p.name), ['good'])
    assert.equal(problems.length, 2)
  })

  test('an empty setting yields no probes and no complaints', () => {
    assert.deepEqual(parseProbes(''), { probes: [], problems: [] })
    assert.deepEqual(parseProbes(undefined), { probes: [], problems: [] })
  })
})

describe('probeOnce', () => {
  test('true only on a 2xx', async () => {
    assert.equal(await probeOnce('http://x.test', { fetchImpl: async () => ({ ok: true }) }), true)
    assert.equal(await probeOnce('http://x.test', { fetchImpl: async () => ({ ok: false }) }), false)
  })

  test('false when the request throws', async () => {
    assert.equal(await probeOnce('http://x.test', {
      fetchImpl: async () => { throw new Error('ECONNREFUSED') },
    }), false)
  })

  test('gives up rather than hanging on a machine that is powered off', async () => {
    // Without a timeout the probe waits for the OS, which can be minutes, and
    // the service looks alive for the whole of it.
    const started = Date.now()
    const ok = await probeOnce('http://x.test', {
      timeoutMs: 40,
      fetchImpl: (_u, { signal }) => new Promise((_res, rej) =>
        signal.addEventListener('abort', () => rej(new Error('aborted')))),
    })
    assert.equal(ok, false)
    assert.ok(Date.now() - started < 2000, 'should abort quickly, not hang')
  })
})

describe('runProbes', () => {
  test('separates what answered from what did not', async () => {
    const fetchImpl = async (url) => ({ ok: url.includes('alive') })
    const { up, down } = await runProbes(
      [{ name: 'a', url: 'http://alive.test' }, { name: 'b', url: 'http://dead.test' }],
      { fetchImpl })
    assert.deepEqual(up, ['a'])
    assert.deepEqual(down, ['b'])
  })

  test('one dead host does not delay the others', async () => {
    // Serially, a dead machine burns its full timeout before the next probe
    // starts, which can push a healthy service past its own and report it down.
    const fetchImpl = (url, { signal }) => url.includes('slow')
      ? new Promise((_r, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))))
      : Promise.resolve({ ok: true })
    const started = Date.now()
    const { up } = await runProbes(
      [{ name: 'slow', url: 'http://slow.test' }, { name: 'fast', url: 'http://fast.test' }],
      { fetchImpl, timeoutMs: 60 })
    assert.deepEqual(up, ['fast'])
    assert.ok(Date.now() - started < 2000, 'probes must run together')
  })
})
