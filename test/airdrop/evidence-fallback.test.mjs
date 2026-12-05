// The local evidence fallback (--evidence-dir) must enforce exactly what the GitHub path enforces.
// Synthetic evidence in a temp dir; XL1 and GitHub are stubbed through fetch, so nothing touches the network.
import test, { describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { evidenceFindings, xyoHash, journalState, planBatches } from '../../src/scripts/airdrop-send.mjs'

const SNAPSHOT = Buffer.from(JSON.stringify({ schema: 'winlew.airdrop.snapshot.v1', synthetic: true }))
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
const TX = 'a'.repeat(64)
const BLOCK = 1000

function evidenceDir({ record: patch = {}, receipt = { tx: TX, block: BLOCK }, entryPath = 'records/mainnet/r.json', tamperBundle } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-fallback-'))
  const record = { schema: 'oxyon.evidence.record.v1', claim: { type: 'winlew.airdrop.snapshot' }, subject: { network: 'mainnet' },
    content: { sha256: sha(SNAPSHOT) }, ...patch }
  const hash = xyoHash(record)
  const bundle = { record: tamperBundle ? { ...record, ...tamperBundle } : record, receipt }
  fs.mkdirSync(path.join(dir, 'records/mainnet'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'records/mainnet/r.json'), JSON.stringify(bundle))
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ records: [{ record: hash, path: entryPath }] }))
  return { dir, hash }
}

// XL1 stub: finalized head and the anchor block. GitHub raw: unreachable unless a test says otherwise.
let head = BLOCK + 10, blockHashes = [TX], githubUp = false, githubFiles = {}
const realFetch = globalThis.fetch
before(() => {
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url))
    const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
    if (u.hostname === 'api.chain.xyo.network') return json({ jsonrpc: '2.0', id: 1, result: [{ block: head }] })
    if (u.hostname === 'blocks.mainnet.xyo.space') return json([{ payload_hashes: blockHashes }])
    if (u.hostname === 'raw.githubusercontent.com') {
      if (!githubUp) throw new TypeError('fetch failed (synthetic: GitHub unreachable)')
      const rel = u.pathname.replace(/^\/LewSales\/oxyon-evidence\/main\//, '')
      return rel in githubFiles ? json(githubFiles[rel]) : new Response('404', { status: 404 })
    }
    throw new Error(`unexpected request in test: ${u.host}`)
  }
})
after(() => { globalThis.fetch = realFetch })

describe('evidence fallback: same verdicts as the GitHub path', () => {
  test('GitHub unavailable: the default path reports it and refuses (published=false)', async () => {
    githubUp = false
    const f = await evidenceFindings(SNAPSHOT, 'b'.repeat(64))
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /could not read the evidence/)
  })

  test('GitHub unavailable, valid local evidence: published and final', async () => {
    githubUp = false; head = BLOCK + 10; blockHashes = [TX]
    const { dir, hash } = evidenceDir()
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.published, true); assert.equal(f.final, true, f.notes.join(' '))
  })

  test('the same valid evidence served from GitHub gives the same verdict', async () => {
    const { dir, hash } = evidenceDir()
    githubUp = true
    githubFiles = { 'index.json': JSON.parse(fs.readFileSync(path.join(dir, 'index.json'))), 'records/mainnet/r.json': JSON.parse(fs.readFileSync(path.join(dir, 'records/mainnet/r.json'))) }
    const remote = await evidenceFindings(SNAPSHOT, hash)
    const local = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.deepEqual({ p: remote.published, f: remote.final }, { p: local.published, f: local.final })
    githubUp = false
  })

  test('remote evidence missing the record: refused', async () => {
    githubUp = true; githubFiles = { 'index.json': { records: [] } }
    const f = await evidenceFindings(SNAPSHOT, 'c'.repeat(64))
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /not in the published oxyon-evidence index/)
    githubUp = false
  })

  test('local evidence modified (record edited after hashing): refused', async () => {
    const { dir, hash } = evidenceDir({ tamperBundle: { content: { sha256: sha(SNAPSHOT) }, claim: { type: 'winlew.airdrop.snapshot', note: 'edited' } } })
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /does not re-hash/)
  })

  test('snapshot file does not match the record: refused', async () => {
    const { dir, hash } = evidenceDir()
    const f = await evidenceFindings(Buffer.from('a different snapshot'), hash, { localDir: dir })
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /NOT the one the record commits to/)
  })

  test('wrong claim type: refused', async () => {
    const { dir, hash } = evidenceDir({ record: { claim: { type: 'winlew.airdrop.distribution' } } })
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /not a winlew.airdrop.snapshot/)
  })

  test('anchor not final yet: published but not final (the send refuses)', async () => {
    head = BLOCK - 1
    const { dir, hash } = evidenceDir()
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.published, true); assert.equal(f.final, false); assert.match(f.notes.join(' '), /NOT final yet/)
    head = BLOCK + 10
  })

  test('a local receipt naming a transaction the XL1 block does not contain: refused (XL1 is checked live)', async () => {
    blockHashes = ['d'.repeat(64)]
    const { dir, hash } = evidenceDir()
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.final, false); assert.match(f.notes.join(' '), /does not contain the anchor transaction/)
    blockHashes = [TX]
  })

  test('no anchor receipt: not final', async () => {
    const { dir, hash } = evidenceDir({ receipt: null })
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.final, false); assert.match(f.notes.join(' '), /no anchor receipt/)
  })

  test('an index path escaping the local directory is refused', async () => {
    const { dir, hash } = evidenceDir({ entryPath: '../outside.json' })
    const f = await evidenceFindings(SNAPSHOT, hash, { localDir: dir })
    assert.equal(f.published, false); assert.match(f.notes.join(' '), /leaves the local evidence directory/)
  })
})

describe('duplicate-payment protection is independent of the evidence source', () => {
  const recipients = [{ wallet: 'W1' }, { wallet: 'W2' }, { wallet: 'W3' }]
  test('a distribution that already completed plans nothing', () => {
    const { paid, unknown } = journalState([
      { signature: 's1', wallets: ['W1', 'W2'], status: 'sent' }, { signature: 's1', status: 'finalized' },
      { signature: 's2', wallets: ['W3'], status: 'finalized' }])
    assert.equal(unknown.length, 0); assert.deepEqual(planBatches(recipients, paid, 5), [])
  })
  test('an interrupted distribution: finalized wallets are skipped, an unresolved send blocks further sending', () => {
    const { paid, unknown } = journalState([
      { signature: 's1', wallets: ['W1'], status: 'finalized' }, { signature: 's2', wallets: ['W2'], status: 'sent' }])
    assert.equal(unknown.length, 1, 'the in-flight batch must be resolved from Solana before anything else is sent')
    assert.deepEqual(planBatches(recipients, paid, 5).flat().map((r) => r.wallet), ['W2', 'W3'])
  })
})
