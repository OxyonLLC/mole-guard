'use strict'

import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
await import('./shell.js')
const S = globalThis.XL1Shell
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

// Every internal destination in the navigation must exist in the site.
for (const group of S.NAV) for (const item of group.items) {
  if (item.external) { assert.match(item.href, /^https:\/\//, `${item.label} external link must be https`); continue }
  const target = item.href.split('#')[0]
  const file = path.join(publicDir, target, target.endsWith('/') ? 'index.html' : '')
  assert.ok(fs.existsSync(file), `${item.label} → ${item.href} has no file at ${file}`)
}

// Current-page matching: each page highlights exactly its own entry.
const expect = {
  '/xl1/': 'Overview', '/xl1': 'Overview', '/xl1/index.html': null,
  // The producer pages moved to oxyon.io/xl1 (external links now), so no local page highlights them.
  '/xl1/geohackers/': 'GeoHackers', '/xl1/crypto-spades/': 'CryptoSpades', '/xl1/arcade/': 'Arcade', '/xl1/arcade/play/': 'Arcade',
  '/xl1/verify/': 'Verify', '/mole-hub/': 'Mole Spades',
}
for (const [p, label] of Object.entries(expect)) {
  const hit = S.currentItem(p)
  if (label === null) continue
  assert.equal(hit?.label, label, `${p} should highlight ${label}, got ${hit?.label}`)
}

// Rendered sidebar marks one item current and labels external links.
const html = S.sideHtml('/xl1/geohackers/')
assert.equal((html.match(/aria-current="page"/g) || []).length, 1)
assert.match(html, /GeoHackers<\/span><\/a>/)
assert.match(html, /href="https:\/\/oxyon\.io\/xl1\/race\/"/)
assert.match(html, /target="_blank" rel="noopener"/)
assert.ok(!/undefined/.test(html))

console.log('shell navigation tests passed')
