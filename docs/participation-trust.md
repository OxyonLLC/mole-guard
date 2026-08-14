# Participation trust layer

Built 2026-08-14, after a participant bought a fraction of a token, redeemed
1,500 WinLEW three times inside four hours, moved each payout to a fresh wallet,
and repeated.

The anti-abuse system built for the faucet — ban list, funding-cluster walk,
holder minimum — **had never been wired to the quiz path**. `src/quiz/` imported
none of it. The gate was `balance > 0`, and a comment claimed parity with the
faucet that did not exist.

Two things fixed that floor: `7c89995` wired the faucet's gates in, and `973ab0e`
made payouts system-only by default. The second matters more. Any *per-wallet*
limit is beaten by owning another wallet; what cannot be bought is control over
**when** the system pays. Everything documented below sits on top of that and
does a different job: making the remaining abuse **visible, attributable and
reviewable**.

---

## The six switches

Collection, decision, enforcement and anchoring are four separate ideas, so they
are four separate switches. Each can be deployed and reverted alone, and none of
them implies the next.

| Stage | Flag | Does |
|---|---|---|
| 1 | *none — correctness* | Payout intent + startup reconcile |
| 2 | `PARTICIPATION_SIGNALS_ENABLED` | Collects hashed signals. Used by nothing |
| 3 | `QUIZ_RISK_ENGINE_ENABLED` | Scores in shadow. Decides nothing |
| 4 | `QUIZ_RISK_ENFORCEMENT_ENABLED` | Holds top-band payouts for review |
| 5 | `GEOPROOF_RECEIPTS_ENABLED` | Issues replayable payout receipts |
| 6 | `GEOPROOF_ANCHORING_ENABLED` | Publishes a commitment to the decision hash |

Two secrets have no default and no fallback: `PARTICIPATION_HASH_SALT` and
`PAYOUT_RECEIPT_SALT`. **Unset means the feature does nothing, never that it runs
unsalted.** A `/24` has 256 values in it; an unsalted hash of one is a lookup
table, not a protection.

---

## What is stored, and what is never stored

| Data | Stored as | Retention | Ever public? |
|---|---|---|---|
| Device fingerprint | salted SHA-256, 7 allowlisted fields | 90 days | never |
| Client IP | `/24` (v4) or `/48` (v6) network, salted hash | 90 days | never |
| Answer timing | coarse buckets (`under_1s`, …) | 90 days | never |
| Risk band + signal names | plain (`elevated`, `shared_device`) | with the payout | band only, on request |
| Decision + rules version | plain | permanent | yes |
| Decision hash (receipt) | SHA-256 of the canonical payload | permanent | yes, if anchored |

Raw IP addresses, raw fingerprint values, GPS coordinates and session identifiers
are **never stored and never anchored**. `hashDeviceFingerprint()` reads a
positive allowlist rather than filtering a denylist, so a client posting extra
keys cannot widen what we keep, and a new field added upstream cannot leak by
being forgotten about.

Rotating a salt deliberately breaks correlation with every older record. That is
the expiry mechanism, not a side effect — and it is also the one honest cause of
a `receipts:verify` mismatch (see below).

---

## Deliberate non-signals

These look like oversights and are not. Do not "strengthen" them.

**A shared network is worth 2 points out of 100.** Families, flatmates, offices
and entire mobile carriers behind CGNAT share a `/24`. It is recorded so a
reviewer can see it was considered, and weighted so it can never move a band on
its own. Two accounts on one network with different devices score `normal`, and
a test pins that.

**No signal scores clean.** Someone who plays entirely through Discord, or blocks
everything a browser can be asked about, produces nothing. This must never become
"you didn't let us fingerprint you, so you're a suspect."

**A held payout stays `pending`, never `failed`.** Held is a pause with a human at
the end of it; the points stay earned. `failed` would stop retries and read to the
participant as an error they caused.

**The wallet-swap signal currently scores 0.** Its input lives in Mole Guard's
store rather than the quiz DB, so it is passed `[]` on purpose. An unavailable
signal must not invent a verdict. Not plumbed yet, not a bug.

**Quiz redemption gives the same refusal for a direct ban and a linked one.**
Identical wording denies a prober the information about which wallet to stop
funding from.

---

## Fail open, fail closed

| Failure | Behaviour | Why |
|---|---|---|
| Signals unavailable | **open** | Earning must never depend on telemetry |
| Risk engine throws | **open**, logged loudly | A scoring bug must not freeze payouts |
| Funding-cluster RPC down | **open** | Matches the faucet's existing behaviour |
| Balance unreadable | **closed** | "Cannot verify" must never mean "eligible" |
| GeoProof unreachable | **open** | Receipts are evidence, not a gate |
| Crash between send and record | **reconcile from the intent** | Waiting is recoverable; paying twice is not |

That last row is the one that could have cost real money. `sendWinlew()` used to
return before anything was persisted, so a crash in that window left the record
`pending` and the next scan sent again. The signature is now written as a
`payoutIntent` *before* confirmation, and `reconcilePayoutIntents()` asks the
chain what happened before any transfer goes out. An `unknown` answer leaves the
record stuck **on purpose**.

---

## Receipts (Stage 5)

A receipt answers "why did this payout happen?" in a form someone can check
without trusting our database, our screenshots, or our payout worker.

`src/mole/payoutReceipt.js` builds a canonical payload — sorted keys at every
depth, so an identical decision always serialises identically — and hashes it.
Participant and wallet appear only as **salted references**: a reviewer holding
the database can confirm one matches a user; a stranger holding the receipt
learns nothing about who was paid. The risk verdict is copied with its rules
version, so re-tuning thresholds later cannot retroactively change what a receipt
says was decided.

**WinLEW does not depend on `@xyo-network`.** GeoProof's reference implementation
needs 7.x and runs TypeScript directly in another workspace; adding it here would
put a version conflict or a broken install in the payout path. The hashing is
`node:crypto` only, and the XYO half lives behind `GEOPROOF_SERVICE_URL` as a
separate local service. If that service is down, payouts continue and the receipt
is simply unattested — still locally valid, still replayable.

### Checking one

```bash
npm run receipts:verify              # every receipted payout
npm run receipts:verify -- --days=7 --verbose
npm run receipts:verify -- --json    # ids and hashes only, safe to paste
```

Exit code 1 on any mismatch, so it can be a cron gate rather than something
somebody has to remember to read.

A mismatch means the record changed after the money moved — amount, wallet, risk
verdict or rules version is no longer what was paid under. **The one honest false
positive is a rotated `PAYOUT_RECEIPT_SALT`**, which invalidates every earlier
receipt by design. If everything mismatches at once, suspect the salt before
suspecting the database.

## Anchoring (Stage 6)

Anchoring publishes a **commitment to the decision hash**. It never publishes the
evidence, and it cannot: only `{decisionHash, receiptVersion, anchor}` crosses
the wire, a test asserts that set exactly, and turning anchoring on does not
widen it. Commitment → private evidence, never the reverse. A public chain is
irreversible, and an IP address or a device hash put there stays there.

---

## Honest limits

Device hashes are **not identity**. A farmer with a second phone, or one who
clears and randomises their browser, defeats the device signal. This raises the
cost of abuse and creates evidence about it; it does not make abuse impossible.

The strongest control remains the one already shipped: **the system decides when
payouts happen.**
