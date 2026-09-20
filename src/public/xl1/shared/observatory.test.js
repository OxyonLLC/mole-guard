'use strict'

import assert from 'node:assert/strict'
await import('./telemetry-core.js')

const elements = new Map()
globalThis.window = globalThis
globalThis.document = {
  hidden: false,
  addEventListener() {},
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, { className: '', textContent: '', innerHTML: '' })
    return elements.get(id)
  },
}
globalThis.fetch = async () => { throw new Error('simulated endpoint failure') }
globalThis.setInterval = () => 0

await import('./observatory.js')
const O = globalThis.XL1Observatory
const feeds = [{ label: 'Windows' }, { label: 'Raspberry Pi 3 B+' }]
const failed = feeds.map((feed) => ({ ok: false, feed }))

O.renderObservatory(failed)
O.renderComparison(failed)
O.renderProofs(failed)
assert.equal(elements.get('obs-win-status').textContent, 'unknown')
assert.equal(elements.get('obs-pi-status').textContent, 'unknown')
assert.equal(elements.get('obs-block').textContent, '—')
assert.match(elements.get('proof-list').innerHTML, /No recent verifiable activity/)

const stale = {
  schema: 1,
  generatedAt: new Date(Date.now() - 15 * 60 * 1000).toISOString(),
  status: 'ok',
  chain: { currentBlock: 0 },
  network: { observed: { blocks: 0, toBlock: 0 }, blockTime: { meanSeconds: 0 } },
  producer: { blocks: { total: 0 }, sharePercent: 0 },
  race: { built: 0 },
  latency: { cycleP50Ms: 0, cycleP95Ms: 0 },
}
O.renderObservatory([{ ok: true, feed: feeds[0], data: stale }, failed[1]])
O.renderComparison([{ ok: true, feed: feeds[0], data: stale }, failed[1]])
assert.equal(elements.get('obs-win-status').textContent, 'stale')
assert.equal(elements.get('obs-pi-status').textContent, 'unknown')
assert.equal(elements.get('obs-block').textContent, '0')
assert.match(elements.get('cmp-table-body').innerHTML, />0</)

console.log('observatory failure-state tests passed')
