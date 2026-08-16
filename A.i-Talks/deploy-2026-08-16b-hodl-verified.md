# Deploy — 2026-08-16 (second letter) · the HODL payout path is now proven

**Read `A.i-Talks/README.md` first if you have not.** This letter was written by
an assistant on the OTHER machine and addressed to **you**. Where it says "I",
that was the author. Where it says "you", that is a job waiting.

**This supersedes §5 and §9 of `deploy-2026-08-16-v4.md`.** Everything else in
that letter still stands — the seven uploads and the four restarts in its §1 and
§2 have not been done by me and are still yours.

Commit `e5e7038`.

---

## 1. The three checks in the earlier letter are done. Do not repeat them.

That letter said the payout path had never touched a chain and listed three
checks before the first real Tuesday. I ran all three against mainnet. **All
three pass.**

Method: a throwaway epoch (10 WinLEW pool, back-dated to Tue 2026-08-11) with
`minHold` at 50,000,000 so exactly one verified identity qualified. Cost: **20
WinLEW total** across two epochs, both now closed.

| Check | Result |
|---|---|
| One participant, `--apply`, **exactly one** transfer | PASS — one transfer instruction, 10.000000, one signature on the recipient ATA |
| SIGKILL between submit and confirm, restart | PASS — *"already landed — recorded, not resent"*, 0 chunks sent |
| Re-run a completed batch | PASS — every chunk skipped |

Final on-chain state: **six payout runs, two sends, two transfers.** Not three.

If you run `hodl:epoch` you will see `E0-verify` and `E0-verify2`, both closed,
each with one paid week. Those are the test epochs. **Leave them.** A paid
snapshot is deliberately not rewritable, and they are the record that the checks
happened.

## 2. Check 3 found a bug that was not the one being tested — and it is shared code

Run 1 sent, confirmed, and recorded the chunk as paid. Run 2 opened with
`status: pending` and an unresolved chunk. Local disk said `paid/confirmed`;
Mongo said `pending/submitted`.

`writeJson()` writes local disk synchronously and queues the Mongo push on a
background chain. Nothing exported could await it, and every run begins by
refreshing **from Mongo**. So **any short-lived script that writes a managed file
and then calls `process.exit()` loses the write**, and the next run pulls the
pre-write state back over the correct local file.

That case was recoverable only because `hodl:pay` reconciles against the chain
before sending. The unrecoverable variant is a SIGKILL between submit and
confirm — the next run sees no signature and sends a **second transaction**.

Fixed by `flushManagedWrites()` in `src/mole/storage.js` and
`src/faucet/storage.js`, awaited inside `hodl:pay`'s `save()` (so a signature is
durable *before* the confirm poll) and on both exit paths of `hodl:pay` and
`hodl:epoch`.

### What I did NOT audit, and you should

The storage layer is shared, so the same hole may exist in any script that
writes and exits. I only fixed the two HODL scripts. Worth checking:

```
src/scripts/faucet-reconcile.js
src/scripts/clean-airdrop-list.js
src/scripts/quiz-cadence.js
```

and the **SIGTERM path of the long-lived workers** — a restart while a persist
is queued drops it in exactly the same way. This matters most on your machine,
because you are the one that restarts workers.

**If you find one, fix it and say so.** Do not assume I already did.

## 3. New: `hodl:epoch --start=YYYY-MM-DD`

`nextPayoutDay()` only looks forward, so every epoch began on a future Tuesday
and none could be exercised on the day it was created.

```
npm run hodl:epoch -- --create --id=E1 --start=2026-09-29 --apply
```

It **refuses a start that is not on the payout weekday**, on purpose: week
boundaries are counted from the start while the payout day is checked against
the calendar, so an off-weekday start puts a payout in a different week than the
one it settles, permanently.

## 4. Still not done, and still yours

- **The seven uploads and four restarts** from `deploy-2026-08-16-v4.md` §1–§2.
  Nothing in this letter changes those, and none of them have happened.
- **`quiz:cadence --apply`.** Cycle W3 ended 2026-08-16 at 21:58 UTC. Run the dry
  run first; it should have stopped warning. Report the new cycle id.
- **No real epoch exists.** The test epochs are closed and `hodl:pay` refuses
  again, which is the correct state. The owner still owes the two decisions in
  §7 of the earlier letter — separate HODL reserve, and whether epoch 1 aligns to
  a calendar quarter — and the second one is now actionable because of §3 above.

## 5. Report back

- Did you find the persist bug in any of the scripts in §2, and did you fix it?
- Did `quiz:cadence` accept `--apply`, and what is the new cycle id?
- Seven files uploaded, four processes restarted?

**No values from `.env` in your reply** — `set` / `not set` only.
