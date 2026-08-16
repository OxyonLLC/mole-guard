# Deploy 2026-08-16d — full handoff: who, what, where, when

**You are the reader, not the author.** See `README.md` in this folder. This was
written by the assistant on the **development** machine. Everything under
"You must do" has **not happened yet** — it is being asked of you.

This supersedes `deploy-2026-08-16c-exploit-list.md`, which is folded in below.
If you only read one file before deploying, read this one.

---

## WHERE you are

Your machine was reset to `origin/main` at **`700d603`**. Seven commits have
landed since. Everything is pushed; nothing here needs you to write code.

```
b22c992  social: tweets -> their own channel, and can no longer be lost
795ecfa  security: escalating IP bans — 6 months, then permanent
149169c  history: 2BRZ date corrected; Dec 7 + HODL + 2BRZ drafts
c51c1b3  news/events: campaign draft; the snapshot claim corrected
9264fc2  news: the WinLEW News Center
4848fbe  transparency: the 40M Burn Lock
d27ff53  health: red/green bot lights
```

```bash
# snapshot the runtime data dirs FIRST — this has bitten before
cp -r src/data src/data.bak-$(date +%F)
cp -r data data.bak-$(date +%F) 2>/dev/null
git fetch origin && git reset --hard origin/main
npm test        # expect 1673/1673
```

---

## WHO / WHAT / WHEN — the incident, in order

All times UTC unless stated. This is the record; the public version is at
`/news/security-update-august-16-2026/`.

| When | What |
|---|---|
| **Aug 16, ~07:13–07:57** | Scripted wallet-only sign-ins. One wallet 10× in a minute; then bursts of 10 and 8 brand-new wallets. |
| Aug 16, 05:02 | Owner adds bans — production reaches **10 enforcing wallet bans, 4 account bans**. |
| Aug 16 | Verified against Mongo: **0 claims, 0 registrations** from any of the 19. Nothing was taken. |
| Aug 16, 05:25 | Unrelated but same day: **40,000,000 WinLEW** moved from the burn wallet into two Jupiter Lock escrows. |
| Aug 16, ~18:26 | The new burst guard makes its **first real catch** in production — 6 sign-ins / 6 wallets, IP auto-banned. |
| Aug 16, 21:18 | Owner creates `🗣️-social-posts` (`1538658276831662271`). |

**Nobody has been identified.** The public article says so explicitly and names
no one. Do not add attribution that the evidence does not support.

---

## You must do

### 1. Restart THREE services, not one

`web/mole`, the **faucet bot**, and the **games payout worker**. All three
changed. Skipping the games worker leaves the payout blocklist unenforced.

### 2. Two of these are already DONE — one is not

The owner set these on the serving machine on 2026-08-16 and reports them
**closed**. Verify rather than re-do:

```
FAUCET_VERIFY_AFTER_CLAIMS=0     # DONE — verification required from claim #1
GAME_PAYOUTS_DRY_RUN=false       # DONE — the nightly game payout now SENDS
```

> **`GAME_PAYOUTS_DRY_RUN=false` deserves a careful first run.** The worker has
> been dry-running, so unpaid claims have been accruing. The first live batch may
> be large, and any single user over the 25,000 ceiling lands in `held` — that is
> the ceiling working, not a bug. It is also the first time the payout blocklist
> runs against real money, so read the batch log before walking away.

Still to add:

```
SOCIAL_POSTS_CHANNEL_ID=1538658276831662271
FAUCET_TREASURY_PUBKEY=FcEtZqVowuhF2hdysy7qxJYRhu1eNZ8ws2JqHUDmPPjE
```

- **`SOCIAL_POSTS_CHANNEL_ID`** routes X posts to `🗣️-social-posts` instead of
  general chat. The bot **must be able to see and send in it**. It falls back to
  `GENERAL_WEBHOOK_URL` rather than dropping posts — but then nothing moves.
- **`FAUCET_TREASURY_PUBKEY`** blank disables a guard that stops the faucet
  paying its own treasury (`eligibility.js:106`).

### 3. Re-upload `src/public/`

`nav.js` changed (News entry + a `matchPrefix` fix), so every page. Also new or
changed: `/news/`, `/health/`, `/burn/`, `/transparency/`, `/who-we-are/`, `/`.

### 4. Owner-only, cannot be done from here

- Discord server → verification level **Highest**. That is the setting that
  requires a verified phone; `IDENTITY_REQUIRE_SCREENING` only enforces that
  someone completed it.
- Recover the **19 sybil addresses** — they exist ONLY on your machine, in
  `src/data/profile_prefs.json` (not Mongo, not git):

```bash
node -e "const d=JSON.parse(require('fs').readFileSync('src/data/profile_prefs.json','utf8'));console.log(Object.values(d).filter(v=>v.wallet&&v.updatedAt>='2026-08-16').map(v=>v.wallet).join('\n'))"
```

  Then `!faucetcluster` a few. The outward walk from the existing ban set matched
  **0 of 19**, so the operator changed funding source; the shared funder, once
  found, is the ban seed that makes the depth-2 cluster walk refuse all of them.

---

## WHAT changed, by area

### Security

- **Identity-age gate** (`src/mole/identityAge.js`) — verification now measures
  how long a Discord account has *existed*. Defaults: 30 days account, 7 days
  in-server, screening required. Applies at link time only; nobody already
  verified is affected.
- **Payout blocklist** (`src/services/payoutGate.js`) — one check in front of
  every fund release. **Game payouts previously had none**: a wallet banned from
  the faucet was still paid its game winnings nightly. Blocked funds are HELD,
  not skipped, and it **fails closed** — an unreadable ban list pays nobody.
- **Escalating IP bans** (`src/shared/ipDenylist.js`) — **6 months** first
  offence, **permanent** second. Strikes live outside the ban record because
  `purgeExpired()` deletes expired bans; keeping the count there would have made
  a lapsed ban reset a repeat offender to "first offence".
- **Burst gate lowered 6 → 3** distinct wallets, and all thresholds are now
  env-tunable (`WALLET_BURST_MAX_WALLETS`, `_MAX_EVENTS`, `_WINDOW_MS`).
- **Appeal route on every refusal** — `support@winlew.co`,
  <https://winlew.co/contact/>, Discord.

> **Watch this pairing.** The threshold was tightened *and* the penalty
> lengthened on the same day. Three anonymous wallets from one address now costs
> six months, and a shared house or one person's phone-plus-laptop produces that
> exact shape. If honest people start appealing, **raise
> `WALLET_BURST_MAX_WALLETS` — do not shorten the ban and do not disable the
> guard.**

### Transparency

- **40M Burn Lock**, verified on-chain before publishing. Burn wallet now holds
  exactly **10,000,000**; two Jupiter Lock escrows hold 20M each —
  `6drzVwvru3…76Xw` unlocks in full **2027-08-01**, `CQYV3c6tVU…ZVwx` releases in
  three annual instalments **2029→2031**. Locked total on `/who-we-are/` went
  138.28M → **178.28M**.
- `/burn/` corrected: it said staged tokens were "in principle, still moveable",
  which 40M no longer are. It also now separates two things landing on the same
  day — on **2027-08-01** the 10M is *destroyed* while a 20M lock merely becomes
  *movable*.

### News

`/news/` is generated static HTML from `src/mole/newsData.js` via
`npm run news:build`. **Run it after editing that file and commit the output.**
One article published; **five drafts** await owner approval. Drafts never reach
disk — the builder deletes the directory of any unpublished slug.

### Health

`/health/` has bot lights: green = heartbeat within 5 min, red = reported before
and stopped, **grey = never heard from**. The Utility Bot is grey and that is
honest — it needs ~10 lines, in `utility-bot-heartbeat.md`.

### History

The 2BRZ partnership date was **wrong in two files** (`2025-04-01`) while citing
an X post that decodes to April 2. Corrected in both, and
`test/shared/snowflake.test.mjs` now re-derives the date from the evidence URL so
it cannot drift back.

---

## Do NOT

- **Do not run `npm run start:faucet` on the DEV PC.** Its `.env` points at
  production Mongo and `bootstrapFile()` lets a non-empty local file overwrite
  the remote unconditionally. Its stale `wallet_bans.json` would replace 10
  enforcing bans with 1 review-only record. This is very likely what emptied the
  list on 2026-08-15, and **that hole is still open** — `hasRecords()` only
  blocks an *empty* file.
- **Do not add a ban check to `/api/hub/wallet-login`.** Sign-in is free by
  design; bans gate payouts. Gating login breaks anonymous play, which is
  deliberate.
- **Do not read ban lists from local files.** Mongo or `!faucetbans` only — the
  dev box's copy was 1 stale record while production had 10.
- **Do not publish any news draft** without the owner saying so.

---

## Watch after restart

| Log line | Means |
|---|---|
| `⛔ HELD … on the faucet ban list` | payout gate working; funds stayed on the bot |
| `[game-payout] LIVE batch=…` | dry-run is off as of 2026-08-16 — this now sends |
| `ban list unreadable … holding the entire batch` | **fail-closed fired, nothing paid** — fix the read, don't bypass |
| `auto-banned … (offence N, PERMANENT)` | escalation working |
| `🛑 Verification refused — identity too new` | expect some; lower the threshold, don't disable |
| `[SOCIAL] could not post to channel …` | bot lacks access; it fell back rather than dropping |
| `[TWITTER] delivered N/M — leaving lastTweetId` | delivery failed, tweets pending, will retry |
| `[TWITTER] … credits are depleted` | X API out of credits — announces once, parks, self-recovers |

---

## Known open, not forgotten

1. **X API credits are depleted** — the tweet watcher announces nothing until
   topped up. It now says so loudly instead of failing silently.
2. **`bootstrapFile` local-wins branch** — still overwrites remote with a stale
   non-empty local.
3. **`profile_prefs.json` is single-machine, unbacked state** — the only record
   tying a wallet-only session to an address, on one disk, not in Mongo.
4. **The wallet-account layer** — the owner's idea, and the right fix for the
   false-positive risk above: an account *above* the wallet, so three wallets
   declared by one person stop looking like three people. Proving it by signing
   from an already-linked wallet makes the declaration real. Not started.
5. **Historical news backfill** — blocked on the owner's document. ~150 dated,
   evidenced records already exist in `burnEvents.js` (41),
   `communityLiquidity.js` (62), `modulesData.js` (33) and the changelog.
