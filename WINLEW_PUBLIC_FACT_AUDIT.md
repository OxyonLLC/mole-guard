# WinLEW Public Fact Register

Working reference for the public-directory content audit. **Not a public page.**

Every figure here was verified against the source named beside it on the date
shown. Where a claim could not be verified it says so — an unverified entry is
worth more than a confident guess, because the whole point of this register is
that pages stop disagreeing with each other by copying the same wrong number.

Verification priority used throughout: implementation code → on-chain records →
project data files → live winlew.co → third-party sources.

Established 2026-08-03.

---

## Identity

| Fact | Value | Source | Confidence |
|---|---|---|---|
| Launch | 2024-12-07 | owner-stated | MEDIUM — not independently verified here |
| Domain | winlew.co | live | HIGH |
| Mint | `DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump` | `src/mole/burnEvents.js:17`, `.env`, chain | HIGH |
| Decimals | 6 | `burnEvents.js:18` | HIGH |
| Burn wallet | `EX5nxVKgRKaJVZLfDUinXie6HQ5GPhKwkZ419pRGaZ74` | `burnEvents.js:19` | HIGH |
| Faucet reserve | `FcEtZqVowuhF2hdysy7qxJYRhu1eNZ8ws2JqHUDmPPjE` | `src/mole/contributions.js:28` | HIGH |

## Supply

| Fact | Value | Source | Confidence |
|---|---|---|---|
| Current total supply | **950,000,000** | `getTokenSupply` RPC, 2026-08-03 | HIGH |
| Original supply | *unresolved* | — | **LOW — do not publish** |

⚠️ **Open discrepancy.** Current supply is exactly 950,000,000 while confirmed
burns total 49,707,077.187484. If the original had been 1,000,000,000 the chain
would read 950,292,922.81. It does not. Either the original supply was not
exactly 1B, or some supply reduction is not in the burn ledger. **No page should
state an original supply until this is resolved.**

## Burns — all HIGH confidence

Source: `src/mole/burnEvents.js` (`summarizeBurnEvents()`, `computeBurnProgress()`),
each event carrying an on-chain signature.

| Fact | Value |
|---|---|
| Confirmed burned | **49,707,077.187484** |
| Target framework | 100,000,000 |
| Progress | **49.7%** |
| Remaining to target | **50,292,922.812516** |
| Confirmed burn events | 32 (of 41 ledger entries) |
| Latest burn | **14,878,231.210253** on 2026-08-01 (`burn-2026-08-01`) |
| Also 2026-08-01 | 50,000,000 **transferred into** the burn wallet — staged, **NOT destroyed** |
| Annual benchmark | August 1 — a recurring reference point, explicitly **not** a committed scheduled amount (`BURN_BENCHMARK`) |

**Wording rules.** ~50M is burned and permanently gone. The remaining ~50M of the
100M framework is **not** promised to burn on any date — `BURN_BENCHMARK`'s own
description says the benchmark "is not a guaranteed scheduled transaction with a
committed amount". Tokens sitting in the burn wallet are **staged, not burned**:
buying or transferring tokens does not destroy them, only an `spl-token` burn
instruction does.

## Market

| Fact | Value | Confidence |
|---|---|---|
| Origin | Launched via Pump.fun bonding curve, since **graduated** | owner-stated, MEDIUM |
| Active pair | `Hmif58VXfzzjHmWnX7dDcRh6MKwoz5cTw676HbvSgFtL` (PumpSwap) | owner-stated, **needs on-chain confirmation** |
| Mint on graduation | unchanged | HIGH |
| Price/market cap | server-side `GET /api/price/status` | HIGH |

**Wording rule.** Never describe the bonding curve as the current active market.
Historical framing is correct and worth keeping: "originally launched through
Pump.fun and later graduated to its active post-bonding market."

## Features — verified against code

| Feature | Verified fact | Source |
|---|---|---|
| Quiz bank | **242 questions** — 115 regular (easy 40 / medium 35 / hard 40) + 127 sponsor (xyo 72, winlew 55) | `questions.js`, `sponsor.js` |
| Quiz redemption | Holder-only; minimum 1500 WinLEW (`QUIZ_MIN_REDEMPTION_WINLEW`); below-minimum carries forward | `src/quiz/db.js:41`, `redemption.js` |
| Quiz cycle length | **Cannot be read off-box** — reads come from the live machine's local `db.json`, not Mongo | `src/quiz/storage.js` |
| Faucet drip | `DRIP_AMOUNT` (1500), cooldown 24h, holder minimum applies | `src/faucet/config.js` |
| Faucet verification gate | Required past **10 lifetime claims**, higher of per-wallet/per-account, no grandfathering | `src/faucet/eligibility.js` |
| Faucet wallet rule | `!drip` pays only a wallet already registered to the account | `src/faucet/service.js` |
| Modules | 24 records: 17 live, 1 partial, 1 beta, 1 internal, 1 deferred, 1 planned, 2 historical | `src/mole/modulesData.js` |
| Mobile | Signed release APK, targetSdk 35; iOS never compiled | `mobile/`, `docs/mobile-beta.md` |
| Governance | Full voting from Discord (`/mole proposals|vote|myvote|votes|propose`); vote choices private; board sealed under 5 voters | `src/mole/commands.js`, `governanceStore.js` |

## Partnerships

Nothing in this repository establishes an **official** XYO partnership. Sponsor
quiz pools named `xyo` are project-authored content about XYO, not evidence of
an agreement. Until an authoritative record exists, XYO/XL1 must be described as
independent development, community participation, or alignment work — **never**
"official partner".

## Canonical routes — to be confirmed during the audit

`/` landing · `/home/` hub · `/about/` · `/who-we-are/` · `/whitepaper/` ·
`/burn/` · `/transparency/` · `/faucet/` · `/quiz/` · `/mole-hub/` (canonical
games route — `/game-hub/`, `/gamehub/`, `/gaming-hub/` and their root `.html`
twins still need classifying) · `/governance/` · `/modules/` · `/roadmap/` ·
`/policies/` · `/policies/abuse/` · `/verify/` · `/app/` (mobile app home).
