import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { draw, entriesText, ENTRIES, ENTRIES_SHA256, journalState, memoFor, TARGET_SLOT, PRIZE_RAW } from '../../src/scripts/draw-prize-send.mjs'
import crypto from 'node:crypto'

const vectors = JSON.parse(fs.readFileSync(new URL('./fixtures/draw-test-vectors.json', import.meta.url), 'utf8')).vectors

test('matches every published test vector (same method as verify_draw.py)', () => {
  assert.ok(vectors.length >= 4)
  for (const v of vectors) {
    const r = draw(v.event_id, v.entries, v.slot, v.blockhash)
    assert.equal(r.entries_sha256, v.expect.entries_sha256, v.name)
    assert.equal(r.sha256, v.expect.sha256, v.name)
    assert.equal(r.winner_index, v.expect.winner_index, v.name)
  }
})

test('embedded entries are the published entries', () => {
  assert.equal(crypto.createHash('sha256').update(entriesText(ENTRIES)).digest('hex'), ENTRIES_SHA256)
  assert.equal(TARGET_SLOT, 481423899)
  assert.equal(PRIZE_RAW, 1_000_000_000_000n)
})

test('memo names the draw, slot and entry', () => {
  assert.equal(memoFor({ slot: 5, winner_index: 2 }), 'winlew-draw:buy-hodl-or-lp-campaign-2026:slot:5:entry:2')
})

test('journal: finalized wins, submitted is unknown', () => {
  assert.equal(journalState([{ signature: 'a', status: 'submitted' }]).unknown.length, 1)
  const s = journalState([{ signature: 'a', status: 'submitted' }, { signature: 'a', status: 'expired' }, { signature: 'b', status: 'submitted' }, { signature: 'b', status: 'finalized' }])
  assert.equal(s.unknown.length, 0)
  assert.equal(s.paid.signature, 'b')
})

const run = (...a) => spawnSync(process.execPath, ['src/scripts/draw-prize-send.mjs', ...a], { encoding: 'utf8', env: { ...process.env, BOT_KEYPAIR_PATH: '' } })
test('refuses --send with --as-reserve, with --test-slot, and without a journal (no network needed)', () => {
  for (const args of [['--journal', 'x.jsonl', '--send', '--as-reserve'], ['--journal', 'x.jsonl', '--send', '--test-slot', '1'], ['--as-reserve']]) {
    const p = run(...args)
    assert.equal(p.status, 2, args.join(' '))
    assert.match(p.stderr, /REFUSED/)
  }
})
