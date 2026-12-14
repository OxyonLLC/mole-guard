#!/usr/bin/env node
// Pay the 1,000,000 WinLEW prize of the August "Buy & HODL or Add Liquidity" draw (buy-hodl-or-lp-campaign-2026),
// from the bot's reserve, to the wallet the published Solana block picked. One-off; nothing about it is configurable.
//
//   node src/scripts/draw-prize-send.mjs --journal <file.jsonl> [--send]
//
// The script does not take a winner from anyone. It reads the deciding block from TWO Solana RPCs, recomputes the
// winner with the published method (winlew.co/draws/buy-hodl-or-lp-campaign-2026/DRAW-PROCEDURE.md §5) over the
// published entries (embedded below and checked against their published SHA-256), and pays that wallet.
//
// WITHOUT --send (the default) nothing is signed or broadcast: every check runs and the payment is SIMULATED on Solana.
// WITH --send it refuses to start unless ALL of these hold:
//   1. the target slot is finalized and both RPCs agree on the deciding slot and blockhash;
//   2. the signing key (loaded by the faucet's own src/faucet/keypair.js, never printed) is the reserve, diglew.sol;
//   3. the mint is WinLEW with 6 decimals, and the reserve holds 1,000,000 WinLEW plus SOL for fees;
//   4. the prize has not been paid already: not in the journal, and no transaction from the reserve carries this
//      draw's memo (checked on Solana, so a lost journal cannot cause a second payment);
// and then asks you to type the amount and the last 4 characters of the winning wallet.
//
// The transfer carries a memo naming the draw, the deciding slot and the winning entry, so anyone can match the
// payment to the draw on Solscan. Output: draw-payment.json next to the journal, once the transfer is FINALIZED.
//
// Run on the WinLEW PC from the runtime, with the faucet's environment (BOT_KEYPAIR_PATH, RPC_URL), e.g.
//   node <withenv.mjs> $(pm2 pid winlew-mole) src/scripts/draw-prize-send.mjs --journal /home/winlew/draw-2026/journal.jsonl
// Anywhere else, a dry run without a key: add --as-reserve (refused together with --send).
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import readline from 'node:readline/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'

export const EVENT_ID = 'buy-hodl-or-lp-campaign-2026'
export const TARGET_SLOT = 481423899
export const ENTRIES = [ // published entries.json, in index order
  { index: 0, wallet: '64SpqFh68V3Yn5qa43Hfc8esnQhj3LHi2kJs7umR3kTp', route: 'liquidity' },
  { index: 1, wallet: '64SpqFh68V3Yn5qa43Hfc8esnQhj3LHi2kJs7umR3kTp', route: 'position' },
  { index: 2, wallet: '9JGvjo1bu4WAiuSCB2neW6aKniqFECGuJ3DLvSawB39k', route: 'position' },
  { index: 3, wallet: 'HGgDeqFjHz9FbJZz79F9xibvLB1zBtYx3wocowWTyfsi', route: 'position' },
]
export const ENTRIES_SHA256 = '90205707cf7db0ba25d6c01a1458468e8182e7d52af41ec49ea8107923aee527'
export const MINT = 'DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump' // WinLEW
export const DECIMALS = 6
export const RESERVE = 'FcEtZqVowuhF2hdysy7qxJYRhu1eNZ8ws2JqHUDmPPjE' // diglew.sol
export const PRIZE_RAW = 1_000_000n * 10n ** BigInt(DECIMALS)
export const MEMO_PROGRAM = 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo' // SPL Memo (checked executable on mainnet 2026-12-14)
export const MEMO_PREFIX = `winlew-draw:${EVENT_ID}`
const SECOND_RPC = 'https://api.mainnet-beta.solana.com'
export const PUBLISHED_AT = 1797033600 // 2026-12-12T00:00:00Z: the draw was published after this; no earlier payment can exist
const MIN_SOL_LAMPORTS = 10_000_000n // 0.01 SOL: a possible new token account (~0.00204) plus fees, with room

class Refused extends Error {}
const refuse = (m) => { throw new Refused(m) }

// ---- the published method (DRAW-PROCEDURE.md §5), byte for byte as verify_draw.py ----
const sha256hex = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex')
export function entriesText(entries) {
  return entries.map((e, i) => {
    if (e.index !== i) throw new Error(`entry ${i} has index ${e.index}`)
    for (const f of ['wallet', 'route']) if (/[:\n]/.test(e[f])) throw new Error(`entry ${i}: bad ${f}`)
    return `${e.index}:${e.wallet}:${e.route}\n`
  }).join('')
}
export function draw(eventId, entries, slot, blockhash) {
  const eh = sha256hex(entriesText(entries))
  const seed = `${eventId}:${Number(slot)}:${blockhash}:${eh}`
  const digest = sha256hex(seed)
  const index = Number(BigInt('0x' + digest) % BigInt(entries.length))
  return { event_id: eventId, slot: Number(slot), blockhash, entries_sha256: eh, seed, sha256: digest, entry_count: entries.length, winner_index: index, winner: entries[index] }
}
export const memoFor = (r) => `${MEMO_PREFIX}:slot:${r.slot}:entry:${r.winner_index}`

async function rpc(url, method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  if (!res.ok) throw new Error(`${new URL(url).host} ${method}: HTTP ${res.status}`)
  const out = await res.json()
  if (out.error) throw new Error(`${new URL(url).host} ${method}: ${JSON.stringify(out.error)}`)
  return out.result
}
/** The first FINALIZED block at or after the target slot; null while the target is not finalized yet. */
export async function decidingBlock(url, target) {
  let start = target
  for (;;) {
    const slots = await rpc(url, 'getBlocks', [start, start + 499, { commitment: 'finalized' }])
    if (slots.length) {
      const slot = Math.min(...slots.filter((s) => s >= target))
      const b = await rpc(url, 'getBlock', [slot, { commitment: 'finalized', transactionDetails: 'none', rewards: false, maxSupportedTransactionVersion: 0 }])
      return { slot, blockhash: b.blockhash }
    }
    const fin = await rpc(url, 'getSlot', [{ commitment: 'finalized' }])
    if (fin < start + 499) return null
    start += 500
  }
}

export function base58(bytes) {
  const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let n = BigInt('0x' + (Buffer.from(bytes).toString('hex') || '0')), s = ''
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n }
  for (const b of bytes) { if (b === 0) s = '1' + s; else break }
  return s
}

export function journalState(lines) {
  const by = new Map()
  for (const e of lines) by.set(e.signature, { ...(by.get(e.signature) ?? {}), ...e })
  const all = [...by.values()]
  return { paid: all.find((e) => e.status === 'finalized') ?? null, unknown: all.filter((e) => e.status === 'submitted') }
}

function instructions(payer, winner, memo) {
  const mint = new PublicKey(MINT), owner = new PublicKey(winner)
  const fromAta = getAssociatedTokenAddressSync(mint, payer, true), toAta = getAssociatedTokenAddressSync(mint, owner, true)
  return [
    createAssociatedTokenAccountIdempotentInstruction(payer, toAta, owner, mint),
    createTransferCheckedInstruction(fromAta, mint, toAta, payer, PRIZE_RAW, DECIMALS),
    new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [{ pubkey: payer, isSigner: true, isWritable: false }], data: Buffer.from(memo, 'utf8') }),
  ]
}

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d }
  const send = argv.includes('--send'), asReserve = argv.includes('--as-reserve')
  if (asReserve && send) refuse('--as-reserve is for dry runs only')
  // --test-slot: rehearse the whole dry run on an old slot (never with --send). The real target is fixed.
  const testSlot = opt('test-slot')
  if (testSlot && send) refuse('--test-slot is for dry runs only')
  const target = testSlot ? Number(testSlot) : TARGET_SLOT
  const journalPath = opt('journal') ?? refuse('--journal <file.jsonl> is required (the never-pay-twice record)')
  const rpcUrl = String(process.env.RPC_URL || 'https://solana-rpc.publicnode.com').trim()

  const problems = []
  if (sha256hex(entriesText(ENTRIES)) !== ENTRIES_SHA256) refuse('embedded entries differ from the published entries')
  console.log(`draw          ${EVENT_ID}: ${ENTRIES.length} entries (sha256 ${ENTRIES_SHA256.slice(0, 16)}…), target slot ${target}${testSlot ? '  [TEST SLOT: REHEARSAL ONLY]' : ''}`)

  // 1. The deciding block, from two independent RPCs.
  const urls = [...new Set([rpcUrl, SECOND_RPC])]
  const blocks = []
  for (const u of urls) blocks.push(await decidingBlock(u, target))
  if (blocks.some((b) => !b)) refuse(`slot ${target} is not finalized yet; try again in a few minutes`)
  if (urls.length < 2) problems.push('only one RPC was available for the cross-check')
  if (blocks.some((b) => b.slot !== blocks[0].slot || b.blockhash !== blocks[0].blockhash)) refuse(`the RPCs disagree on the deciding block: ${JSON.stringify(blocks)}`)
  const r = draw(EVENT_ID, ENTRIES, blocks[0].slot, blocks[0].blockhash)
  const winner = r.winner.wallet, memo = memoFor(r)
  console.log(`block         slot ${r.slot}${r.slot !== target ? ` (slot ${target} was skipped)` : ''}, blockhash ${r.blockhash}  (${urls.map((u) => new URL(u).host).join(' = ')})`)
  console.log(`winner        entry #${r.winner_index} of ${r.entry_count}: ${winner}  (sha256 ${r.sha256.slice(0, 16)}…)`)

  // 2. The signer.
  let loaded = null, payerKp = null, payer
  if (asReserve) {
    payer = new PublicKey(RESERVE)
    console.log(`signer        none loaded (--as-reserve): simulating as ${RESERVE}`)
  } else {
    const keyPath = String(process.env.BOT_KEYPAIR_PATH || '').trim()
    if (!keyPath) refuse('BOT_KEYPAIR_PATH is not set (run with the faucet environment, or dry-run with --as-reserve)')
    const here = path.dirname(fileURLToPath(import.meta.url))
    const { loadTreasuryKeypair } = await import(pathToFileURL(path.join(here, '..', 'faucet', 'keypair.js')).href)
    loaded = loadTreasuryKeypair(keyPath)
    payerKp = Keypair.fromSecretKey(Uint8Array.from(loaded.secretKey))
    payer = payerKp.publicKey
    console.log(`signer        ${payer.toBase58()} ${payer.toBase58() === RESERVE ? '= reserve (diglew.sol)' : `≠ reserve ${RESERVE}`}`)
    if (payer.toBase58() !== RESERVE) problems.push('the signing key is not the reserve')
  }

  // 3. Mint and balances.
  const conn = new Connection(rpcUrl, 'confirmed')
  const mint = new PublicKey(MINT)
  const mintInfo = (await conn.getParsedAccountInfo(mint)).value?.data?.parsed?.info
  if (mintInfo?.decimals !== DECIMALS) problems.push(`mint decimals on Solana (${mintInfo?.decimals}) are not ${DECIMALS}`)
  const fromInfo = (await conn.getParsedAccountInfo(getAssociatedTokenAddressSync(mint, payer, true))).value
  const tokenBal = fromInfo ? BigInt(fromInfo.data?.parsed?.info?.tokenAmount?.amount ?? refuse('the reserve token account could not be parsed')) : 0n
  const solHave = BigInt(await conn.getBalance(payer))
  console.log(`reserve       ${(tokenBal / 10n ** BigInt(DECIMALS)).toLocaleString('en-US')} WinLEW (needs 1,000,000) · ${Number(solHave) / 1e9} SOL (needs ~${Number(MIN_SOL_LAMPORTS) / 1e9})`)
  if (tokenBal < PRIZE_RAW) problems.push('the reserve does not hold 1,000,000 WinLEW')
  if (solHave < MIN_SOL_LAMPORTS) problems.push('the reserve needs more SOL for fees')

  // 4. Never pay twice: the journal, then Solana itself.
  const readJournal = () => (fs.existsSync(journalPath) ? fs.readFileSync(journalPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
  const journal = (e) => { fs.mkdirSync(path.dirname(path.resolve(journalPath)), { recursive: true }); fs.appendFileSync(journalPath, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n') }
  let state = journalState(readJournal())
  if (state.unknown.length) {
    const height = await conn.getBlockHeight('finalized')
    const st = await conn.getSignatureStatuses(state.unknown.map((e) => e.signature), { searchTransactionHistory: true })
    state.unknown.forEach((e, i) => {
      const s = st.value[i]
      if (s?.confirmationStatus === 'finalized') journal({ signature: e.signature, status: s.err ? 'failed' : 'finalized' })
      else if (!s && height > e.lastValidBlockHeight) journal({ signature: e.signature, status: 'expired' })
    })
    state = journalState(readJournal())
    if (state.unknown.length) refuse('an earlier transfer is not settled on Solana yet; re-run in a minute (nothing is sent while it is unknown)')
  }
  if (state.paid) { console.log(`\nALREADY PAID (journal): https://solscan.io/tx/${state.paid.signature}`); return 0 }
  // Every reserve transaction back to the draw's publication, from the full-history RPC (some RPCs return only a few).
  const hist = new Connection(SECOND_RPC, 'finalized')
  let before, seen = 0, oldest = Infinity, prior = null
  for (;;) {
    const page = await hist.getSignaturesForAddress(payer, { limit: 1000, before }, 'finalized')
    seen += page.length
    prior = page.find((s) => !s.err && typeof s.memo === 'string' && s.memo.includes(MEMO_PREFIX)) ?? null
    if (prior || page.length < 1000) break
    before = page[page.length - 1].signature
    oldest = Math.min(oldest, page[page.length - 1].blockTime ?? Infinity)
    if (oldest < PUBLISHED_AT) break
  }
  if (prior) refuse(`Solana already shows a transfer from the reserve with this draw's memo: https://solscan.io/tx/${prior.signature}`)
  if (seen === 0) problems.push('could not read the reserve history to rule out an earlier payment')
  console.log(`not paid yet  no payment in the journal; no "${MEMO_PREFIX}" memo in the reserve's ${seen} transactions since the draw was published`)

  if (!send) {
    const { blockhash } = await conn.getLatestBlockhash('confirmed')
    const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: instructions(payer, winner, memo) }).compileToV0Message()
    const sim = await conn.simulateTransaction(new VersionedTransaction(msg), { sigVerify: false, replaceRecentBlockhash: true })
    if (sim.value.err) { problems.push('the transfer fails in simulation'); console.log(`simulate      WOULD FAIL ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-2).join(' | ')}`) }
    else console.log(`simulate      the transfer would succeed (memo "${memo}")`)
    console.log(problems.length ? `\nDRY RUN — would REFUSE to send:\n  - ${problems.join('\n  - ')}` : `\nDRY RUN — every check passes. Nothing was signed or sent. Add --send to pay 1,000,000 WinLEW to ${winner}.`)
    return problems.length ? 1 : 0
  }

  if (problems.length) refuse(problems.join('; '))
  const expect = `1000000 ${winner.slice(-4)}`
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const typed = (await rl.question(`\nThis sends 1,000,000 WinLEW from ${RESERVE} to ${winner} (entry #${r.winner_index}).\nType "${expect}" to confirm: `)).trim()
  rl.close()
  if (typed !== expect) refuse('confirmation did not match; nothing sent')

  const latest = await conn.getLatestBlockhash('finalized')
  const tx = new Transaction({ feePayer: payer, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }).add(...instructions(payer, winner, memo))
  tx.sign(payerKp)
  const signature = base58(tx.signature)
  journal({ signature, status: 'submitted', wallet: winner, amountRaw: String(PRIZE_RAW), slot: r.slot, blockhash: r.blockhash, entry: r.winner_index, lastValidBlockHeight: latest.lastValidBlockHeight })
  await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 5 })
  console.log(`submitted     https://solscan.io/tx/${signature}  (waiting for finalization…)`)
  let done = null, st = null
  while (!done) {
    await new Promise((res) => setTimeout(res, 2000))
    st = (await conn.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]
    if (st?.confirmationStatus === 'finalized') done = st.err ? 'failed' : 'finalized'
    else if (!st && (await conn.getBlockHeight('finalized')) > latest.lastValidBlockHeight) done = 'expired'
  }
  journal({ signature, status: done })
  try { payerKp?.secretKey.fill(0); loaded?.secretKey.fill(0) } catch { /* best effort */ }
  if (done !== 'finalized') refuse(`the transfer ${done}; re-run the same command (it checks Solana before sending again)`)
  const out = path.join(path.dirname(path.resolve(journalPath)), 'draw-payment.json')
  fs.writeFileSync(out, JSON.stringify({ ...r, amount: '1000000', amount_raw: String(PRIZE_RAW), mint: MINT, from: RESERVE, to: winner, memo, signature, finalized_slot: st.slot }, null, 2) + '\n')
  console.log(`\nPAID and FINALIZED: 1,000,000 WinLEW → ${winner}\n  https://solscan.io/tx/${signature}\n  record → ${out}`)
  return 0
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).then((code) => process.exit(code)).catch((e) => {
    console.error(e instanceof Refused ? `REFUSED: ${e.message}` : `ERROR: ${e?.message ?? e}`)
    process.exit(2)
  })
}
