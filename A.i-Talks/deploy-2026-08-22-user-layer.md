# Deploy 2026-08-22 — USER > ACCOUNT(S) > WALLET

**You are the reader, not the author.** See `README.md` in this folder. Written
by the assistant on the **development** machine. Anything under "You must do"
has **not happened yet** — it is being asked of you.

Supersedes the model described in `deploy-2026-08-20-identity-rules.md`. That
file said "one person, one account, many wallets". The owner corrected it on
2026-08-22, in these words:

> "Someone can LINK AS MANY WALLETS TO AN ACCOUNT AS POSSIBLE, the difference is
> only ONE OF THOSE WALLETS CAN RECIEVE A PAYOUT … USER > ACCOUNT(S) > WALLET"

An account is a **door**, not a person. A person may hold several.

---

## What was broken, in the owner's own report

1. **"ALREADY LINKED."** Syncing X onto their Discord account was refused, with
   nothing they could do about it.
2. **Two of their wallets claimed inside 24 hours** — "one is linked to my
   Discord and one is linked to my X". Two accounts, two cooldowns, one person.
3. **Five wallets they had linked showed as one.** The other four are still on
   the record; their 91-day verification had lapsed and nothing said so.

All three are the same root cause: `accountId` was treated as the person.

## What changed

New: `src/mole/userAccounts.js` (alias map, absorbed → canonical),
`src/mole/accountMerge.js` (the whole move), `src/scripts/identity.js` (the
admin CLI), `docs/identity-user-account-wallet.md` (the model, read this first).

Behaviour:

* **"Already linked" now MERGES.** Proving both doors in one request — a live
  session plus a completed OAuth round trip, or plus a signature from a wallet
  already verified on the other account — joins the two accounts. It removes a
  claim slot rather than creating one, so the anti-sybil argument is unchanged.
* **The faucet cooldown checks every account the person holds**, not just the
  one the claim arrived through. This is the fix for the double claim.
* **Bans check every door too.** Merging must never be a way to shed a ban.
* **Governance dedupes votes at the user level.**
* **`/verify/` has a new card, "Which wallet gets paid"** — every verified wallet
  listed, one selected, changeable. The route existed since 2026-08-20; nothing
  in the UI had ever called it.
* **The wallet list now says which verifications are current** and which have
  lapsed, with the sentence that tells somebody what to do about it.
* Fixed on the way past: `saveProfilePrefs()` blanked display name, bio and
  avatar whenever it was called without them — which the wallet-connect path
  does on every connect.

`npm test` here: **1998 pass, 1 fail**. The failure is
`test/quiz/db-platform-stats.test.cjs` — "a real db.json must have existed" —
and it fails on this machine because this checkout has no `src/quiz/db.json`.
It is environmental and predates this work. Expect it to PASS on your machine;
if it fails there too, that is a separate problem.

---

## You must do

### 1. Snapshot the runtime data dirs FIRST

This has bitten before (see the managed-file pull hazard). The new store is
`account_merges.json` and it decides who is one person.

```bash
cp -r src/data src/data.bak-$(date +%F)
cp -r data data.bak-$(date +%F) 2>/dev/null
git fetch origin && git reset --hard origin/main
npm test
```

### 2. Upload the changed static files

```
src/public/assets/nav.js
src/public/verify/profile.js
src/public/verify/profile.html
```

Safe in either order relative to the restart: the new page calls
`/api/wallet/payout`, and an old backend answers 404, which the page treats as
"hide this card" rather than an error.

### 3. Restart the Node app

Nothing above is in effect until it does. Until then the merge paths do not
exist, and "already linked" is still a dead end.

### 4. Join the owner's own accounts

They have (at least) a Discord-rooted account and an X-rooted account, and
wallets on both. Two ways, either is fine:

* **They do it themselves** — sign in, go to `/verify/`, press Sync on the other
  provider. It merges now instead of refusing. This is the better path: it needs
  no ids and proves itself.
* **You do it** — on the SERVING machine, where the live data is:

```bash
npm run identity -- show <their discord id>     # look first
npm run identity -- show <one of their wallets>  # a wallet works as the lookup too
npm run identity -- merge <idA> <idB>
```

`show` before `merge`, always. Merging two people who are not the same person
gives one of them the other's wallets and payout address. `unmerge` puts the
alias back but cannot un-fold the wallet records.

### 5. Tell them about the lapsed wallets

Their older wallets are still linked and still theirs, but their 91-day
verification expired, so they do not count toward balances and cannot be chosen
for payouts. One signature each on `/verify/` brings them back. Nothing was
lost and nothing needs re-linking from scratch.

---

## What to watch in the site log

* `accounts_merged` (🧩) — every merge, with which account survived, how many
  wallets the person ended up with, and which one gets paid. A burst of these
  against one account with different wallets is the shape of an attack, not of a
  person; the same warning already applies to `wallet_joined_account`.
* `identity_sync_refused` (🚫) — should become rare. It now means the merge
  itself could not be completed, not that the person hit a wall by design.
