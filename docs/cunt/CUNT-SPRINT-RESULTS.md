# $CUNT Master Sprint — Results

**2026-08-08. 23 commits. 1004/1004 tests passing.**

**Nothing was deployed. No token exists. Zero mainnet transactions.**

Format per §68.

---

## 1. Executive summary

The sprint delivered 15 documents, 6 off-chain modules and 150 tests, and
stopped at the approval gate as §61 Phase I requires.

Its most valuable output was not a document. It was **four findings that
contradict assumptions the sprint itself was built on**:

1. **There is no vanity grinder to audit** — §3/§4 assume one exists. Both keys
   came from Anza's CLI, which is the *mitigation* for the disaster §23 warns
   about, not a gap.
2. **The staged release takes 47 years** at a plausible reward size. It needs
   ~17,500 CUNT per claim to clear BELLY in a year, or the staged model is
   decorative.
3. **The safe vanity-service design does not exist on Solana.** Split-key
   generation works on secp256k1 because the private key *is* the scalar; on
   Ed25519 the importable half is a seed and the scalar is a one-way hash of
   it. If we do the compute, we hold the key. No exceptions.
4. **Upgrade authority dominates every other control.** Every "no human can do
   X" guarantee actually reads "no human can do X without first upgrading the
   program."

## 2. What existed before this sprint

- A `/cunt/` teaser page, `noindex`, with no Solana tokenomics stated
- A Discord bot scaffold (`src/cunt/commands.js`) with `CUNT_MINT = null`,
  never registered and never started
- Two banked vanity keypairs at `~/winlew-vanity/`
- A prior plan that chose **Streamflow over a custom program** and recorded the
  third 10% bucket as a community-owned lock
- No Rust, no Anchor, no CI, no `docs/cunt/`

## 3. What was verified

Everything below was checked, not assumed:

- Both reserved vanity addresses — **0 transactions, no account** — re-checked
  on-chain today
- No private key material anywhere in git; the only 64-byte arrays in tracked
  files are RIPEMD-160 tables in vendored JS
- `solana-keygen` 4.1.1 behaviour, by running a throwaway grind and destroying it
- Raydium's real fee structure and WinLEW's real pool composition
- Devnet reachable, `4.2.0-rc.0` — **ahead of mainnet's 4.1.0**
- The live site's `/cunt/` posture: guard stub, `noindex`, 0 nav references,
  READMEs 404

## 4. What was changed

- The third 10% bucket: **protocol-locked → market/liquidity**, moving the
  community share from 90% to 80% (owner-confirmed, recorded per §55)
- Eligibility: **verified wallets only**, with claims keyed by identity
- Dependencies: 26 advisories → 11, `axios` removed, **yarn removed entirely**
- CI added: secret scan, tests, audit gate, import verification
- One test race fixed (fixed-timeout navigation assertion)

## 5. What was created

**16 documents** — master audit, tokenomics, authority matrix, weekly protocol,
proof of tuesday, simulators, security model, dependency review, vanity grinder
audit, vanity service threat model, liquidity policy, testnet plan, mainnet gate,
brand identity, multisig design, key ceremony.

**7 modules** — `epoch.js` (reference protocol), `proofOfTuesday.js`,
`liquiditySim.js`, `releaseSim.js`, `vanityEstimate.js`, `multisigVerify.js`,
plus the bot scaffold.

**6 tools** — `scan-secrets`, `audit-gate`, `verify-imports`, `vanity`,
`cunt:multisig-verify`, `cunt:sign-page`.

**181 tests** across the CUNT and CI areas; 1035 in the full suite.

`cunt-project.json` is the §48 manifest and the single source of truth — every
document is checked against it by test.

## 6. Current vanity search status

| Target | Status |
|---|---|
| `…CUNT` (Community) | **banked** |
| `W…CUNT` (Weekly) | **banked** — 20.9 billion keys, 24h, 1.85× expected |
| `wen…CUNT` / `Wen…CUNT` (Mint) | **not found.** 38,042,681,545,262 expected keys — 4.8 years CPU, days on GPU |

**No grind is running.** §4 forbids starting one without approval. Owner
decision: either case accepted, run both concurrently.

## 7. Public vanity addresses found

Public keys only.

```
13CrW3Tc2mCxyxYo86qQTcPGUYqrGbYiFF4TpvX3CUNT   Community CUNT   44 chars
WhPApnQQXf33cJsfboHAijwQqSmfhLAudeBm4aNCUNT    Weekly CUNT      43 chars
```

Both re-derived from their files rather than read off filenames. The 43-char
length is not a defect — `W` can only lead a 43-character pubkey, which is the
same fact that makes it 59× more expensive to find.

## 8. Secret storage status

No secret content. Status only.

- Keys live at `~/winlew-vanity/` — **outside the repository**, on ext4, dir
  `700`, files `600`
- Deliberately **not** in §3's proposed `vanity/secrets/`: this repo is on
  v9fs where `chmod` is a no-op, so an in-repo secrets directory would be
  world-readable while appearing protected
- A secret scanner runs in CI on every push, reports location only, and never
  prints matched text — verified by planting a keypair, a byte array and a
  mnemonic

## 9. Tokenomics verification (§63)

Run, not asserted:

```
✓ allocations = exactly 1,000,000,000
✓ community releases = exactly 800,000,000
✓ team never exceeds 100M          ✓ market never exceeds 100M
✓ releases not sized to the market bucket
✓ no extra team-controlled bucket  ✓ only 3 vanity identities
✓ mint address still null          ✓ deployment_status NOT_DEPLOYED
✓ mainnet_gate.passed === false    ✓ no authority marked revoked
```

**Decimals remain `null`** — not a canonical fact in the spec, so not invented.

## 10. Community release model

300M → 500M → 700M → 800M across BELLY / CRAWL / RUN / FINAL TUESDAY. Sums
exactly; invariant-tested.

**Triggers are undefined on purpose.** The simulator demonstrated §8's warning
rather than restating it: a volume trigger fires in **week one** for an attacker
with two sybil identities and no community. An objective trigger (unique
claimers, elapsed time, distribution, concentration ceiling, sybil-share
ceiling) never fires for that population.

## 11. Team vesting recommendation

2 × 50M. **Time-based or milestone-based, never price-based** (§9). Enforce with
Streamflow — that *is* a schedule, and reusing audited software beats writing
our own. Triggers remain `null` pending approval.

## 12. Liquidity recommendation

**Burn the genesis LP.** A time-lock says "we promise not to for N years"; a
burn says "we cannot". The cost is real and stated: the SOL is gone, and burned
LP is stranded if the venue dies.

**Single venue at birth (Raydium).** Splitting a fixed SOL amount across two
pools roughly doubles slippage in each — tested, not asserted.

Grounding: WinLEW's own pool is **53.66% LP-held by the Developer Reserve**,
0.05% burned, earning **$6.87/year**. That is what unlocked liquidity looks
like, and why "we provided liquidity" is not a commitment that it stays.

## 13. Weekly CUNT program status

**Specified, not written.** No Rust, by decision.

`src/cunt/epoch.js` is an executable specification — 32 tests covering §42
invariants 5 and 6 plus the Phase F list. Whatever the program becomes, it must
pass these.

Two design points worth carrying forward:

- **PDA seeds must be fixed-width.** Solana concatenates seeds without
  separators, so `("ab","c")` and `("a","bc")` derive the same address.
- **The ClaimRecord PDA's existence *is* the double-claim guard** — enforced by
  the runtime before program logic runs.

## 14. Proof of Tuesday status

**Derived, never stored** — computed from claim records, so there is nothing to
forge, edit or adjust. §37's ban on editing claim history has nothing to point
at.

**Must never be a transferable token.** A sellable streak makes the most
decorated participant whoever paid most, which is Proof of Wealth in costume.

Stated limits: 100 verified identities still yield 100 records, a cron job
builds a perfect streak, and it rewards *availability* — a different bias from
wealth, not the absence of one.

## 15. Treasury / multisig recommendation

**Migrate to multisig before funding, not after.** Moving a funded treasury is
strictly riskier than re-pointing an empty designation.

The multisig **does not exist** and six authority-matrix rows assume it. §18
forbids inventing signer identities, so this needs real people.

## 16. Security findings

**CRITICAL: none.** No key exposed, no live transaction, both vanity addresses
unclaimed.

**HIGH — 2 found, 2 closed:**
- No CI → **closed**. Scan, tests, audit gate, import check on every push.
- 26 dependency advisories → **closed**. 12 highs → 4, all accepted in writing
  and gate-enforced. `npm audit fix --force` would have **downgraded
  `@solana/web3.js` from 1.98.4 to 0.0.3** while reporting a security
  improvement.

**HIGH — structural, cannot be closed by us:**
- Upgrade authority dominates every `program_controlled` guarantee.

**MEDIUM:** single-key treasury (empty today), mint generate→mint window, the
whole backend on one ngrok tunnel, the registration authority's ability to
admit sybils silently, and the serving machine possibly running older code.

**Not assessed → assessed:** the vanity service, now recommended against.

**No independent review has happened.** Everything above is internal. §38 is
explicit that an internal review must never be described as a third-party
audit, and `independent review complete` remains an open mainnet-gate item —
enforced by test, so it cannot be quietly marked done.

## 17. Test results

**1004/1004 passing, 0 skipped.** 150 of them are new CUNT/CI tests.

Several were verified **non-vacuous by planting a violation** — a keypair file,
a third-party CI action, a `secrets.*` reference, a fourth allocation bucket, a
softened vault rule, a smuggled capability, a disabled coverage test.

Three of my own guards were wrong on the first attempt and fixed rather than
weakened: prose matching that a comment could satisfy, a base58 rule that
flagged 219 transaction signatures, and a regex that matched across newlines.

## 18. Transparency status

`cunt-project.json` exists and is enforced. **`/cunt/transparency/` does not.**
The teaser page is live-but-unlisted and says "Not minted yet".

## 19. Mainnet readiness

**NOT READY. 5 of 25 gate items done.** The gate is enforced by test: `passed`
cannot be true while anything is incomplete, and `deployment_status` cannot
leave `NOT_DEPLOYED` while `passed` is false.

## 20. Blockers

| Blocker | Blocks |
|---|---|
| No SOL figure for liquidity | the entire opening-price decision |
| Multisig does not exist | six authority rows, treasury custody |
| `wen…CUNT` not found | the official mint identity |
| No program | everything Tuesday-related on-chain |

## 21. Questions requiring human decision

1. **How much SOL is available for liquidity?** — gates the most
2. **Who are the multisig signers?** — needs real people (§18)
3. **`reward_per_claim`** — ~17,500, or the schedule is decorative
4. **Burn, lock, or retain the LP?**
5. **Token decimals** — 6 to match WinLEW?
6. **Claim window timezone** — UTC recommended
7. **FCFS or pro-rata rewards?** — simplicity vs fairness
8. **Does `pause` exist at all?** — it is also a censorship power
9. **Is a client-side-only vanity grinder still a viable product?**
10. **Write Rust next sprint, or keep specifying?**

## 22. Recommended next sprint

**Do not start it.** §61 Phase I: stop and wait for approval.

When approved, in this order:

1. **Answer questions 1–4.** They are decisions, not work, and everything else
   is shaped by them.
2. **Create and test the multisig on devnet.** It unblocks six authority rows
   and is a prerequisite for anything holding value.
3. **Then decide Rust.** With the spec, the state model and 32 tests already
   written, implementation is the smaller half of the work.
4. **Build `/cunt/transparency/`** against devnet before mainnet, so the page
   proves itself against a chain that does not matter yet.

Do **not** grind `wen…CUNT` until the GPU machine is free and the case is
confirmed — and remember that if it is never found, `WhPApnQQ…aNCUNT` is a
perfectly good mint address and nothing is blocked.

---

**STOP.** No mainnet deployment. Awaiting human approval.
