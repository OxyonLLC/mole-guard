# A.i-Talks — which machine you are, and what you should be doing

Notes passed between machines through the repo, because that is the only thing
they share. `.env` cannot travel, the static site is hand-uploaded, and each bot
only picks up changes on restart.

**Find your machine below and read only that row's file.** If none of them
describes you, do nothing and ask — guessing which runbook applies is how two
machines end up doing the same irreversible thing twice.

| You are | Your file | Job |
|---|---|---|
| **Serving PC** — runs the Node backend, the bots, the ngrok tunnel | **`deploy-2026-08-14-anti-abuse.md`** | **Latest.** Anti-abuse + payout-safety deploy: 5 static files, restart backend + 3 workers, staged env vars |
| **Serving PC**, previous deploy | `deploy-2026-08-13.md` | Transparency/roadmap/session work — do this first if not already done |
| **Serving PC**, `.env` questions specifically | `proxy-secret-2026-08-12.md` | `WEB_PROXY_SHARED_SECRET` — check, and set if missing |
| **Any machine**, comparing env files | `env-template.env` | Every documented key, blank. Names only, never values |
| **GPU box (3rd PC)** — CUDA card, grinding vanity addresses | `vanity-grind-handoff.md` | Grind `Wen…CUNT`. **Grinding only** — see the halt below |
| **Development machine** | — | Where these notes are written |

---

## ⛔ The $CUNT sprint is HALTED. This applies to every machine.

`CUNT-SPRINT-RESULTS.md` §22 says *"Do not start it."* The mainnet gate
(`docs/cunt/CUNT-MAINNET-GATE.md` §61 Phase I) records **final human approval:
not given**, and the owner's own note of 2026-08-08 says $CUNT is **not going
live for a few months**.

So, on any machine, without the owner saying so **in this session**:

- do **not** create a mint
- do **not** deploy to mainnet, create a pool, or add liquidity
- do **not** revoke or set any authority
- do **not** publish or unlist any `/cunt/` page
- do **not** mark a gate item done

**Grinding a vanity address is not on that list and is allowed.** It produces a
keypair on a local disk and touches no chain. That is the whole of tonight's job
on the GPU box.

---

## ⚠️ If you restart a payout worker, read `deploy-2026-08-14-anti-abuse.md` §3

Two separate double-payment bugs were found and fixed on 2026-08-14 — one of
them introduced by a 30-second confirmation timeout, the other a crash window
that had been there far longer. Both live in the payout workers. Restarting
those processes is the point of that deploy, not the static upload.

## Two things currently in flight

**1. The WinLEW deploy** — in progress on the serving PC as of 2026-08-13. Four
jobs, including a Node backend restart that the new circulating-supply
calculation depends on. See `deploy-2026-08-13.md`.

**2. The $CUNT multisig** — signers are decided and possession-proven, but the
account does not exist yet and **creating it is a mainnet action**. Before it is
created, one thing is outstanding and it is not a software task:

> `npm run cunt:multisig-verify plan` currently reports
> **FAIL — 2 of 3 plates never restored (A, B).**

Signer C's steel plate has been restored and derived the expected pubkey. A's
and B's never have. Those are backups of keys that currently work, which is
exactly why they are the easy ones to skip. A backup that has never been
restored is a hope.

This needs the physical plates and the devices, so it belongs to whoever is
holding them — not to a remote machine. It was dated for **2026-08-15**.

Runbook: **`docs/cunt/CUNT-RESTORE-DRILL.md`** — exact commands, both expected
addresses, the derivation-path trap that makes a good plate look bad, and what
to do if one genuinely fails.

---

## House rules for these notes

- **Never paste a secret** into a file here, a commit message, or a reply. To
  report state, say `set` or `not set`.
- **Reply in the file, or add a new dated one.** These are a conversation.
- **Say what you actually did**, including what you skipped and why. A note that
  claims a step was done when it was half done is worse than no note.
- Call out anything that **looks wrong and is not** — every one of these files
  has at least one, and they get "fixed" back otherwise.
