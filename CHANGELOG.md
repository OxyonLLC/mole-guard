# Changelog

All notable changes to WinLEW / Mole-Guard are recorded here.

## Unreleased

### Watchdog: a broken Claude key no longer floods the logs
- **Fixed the Watchdog spamming a full error trace on every bot failure.** Watchdog asks Claude to explain failure-looking bot messages, and when the Anthropic API account ran out of credit it logged a complete stack trace for every single one — retrying something that could never succeed. The explanations themselves were never broken (Watchdog falls back to its own built-in explanations), only the noise. A problem a human has to fix — no credit, a bad key, revoked access, a bad model name — is now reported once, in one line that says what to do, and automatic requests pause for 30 minutes instead of hammering away. Temporary problems (rate limits, Anthropic outages) still retry as before.
- `!wd-ping` now says when Claude is paused and why. Previously a key that couldn't actually be used still reported "✅ API key loaded", which is exactly how this outage managed to look healthy. Typing `!wd` or `!wd-test` retries immediately and resumes normal operation the moment it works again.
- Fixed a latent bug that would have made upgrading the Claude model fail with a confusing error resembling a billing problem. Covered by new automated tests.

### Security: rate limits can no longer be bypassed by faking your IP
- **Closed a bypass that made every rate limit on the site optional.** The server sits behind an ngrok tunnel, so all traffic arrives from the local tunnel agent and visitors are told apart by a forwarded-IP header. The server trusted that header outright — and because the tunnel's address is publicly reachable, anyone could send a made-up IP with each request and get a brand-new allowance every time. Faucet challenges, quiz redemption, contribution submission and the wallet endpoints could all be hammered at will. The server now only believes the one hop it can actually verify (the address the tunnel itself observed), so invented IPs no longer buy anything.
- **Visitors coming through winlew.co still get their own individual limits.** The site's PHP proxy can vouch for the browser it saw by presenting a shared secret (`WINLEW_PROXY_SECRET` on the proxy, `WEB_PROXY_SHARED_SECRET` on the server). Without the secret nothing breaks — limits simply group all winlew.co visitors together rather than trusting an unverifiable claim.
- The trust setting is now configurable (`WEB_TRUSTED_PROXY_IPS`) for anyone fronting the server with a real reverse proxy, and deliberately cannot be set back to "trust everything". Covered by new automated tests that replay the original spoofing attack.

### Reward economy: 1500 minimum payout everywhere + Proof of Value is now a long game
- **Unified 1500-WinLEW minimum payout across every payout path, matched to the faucet's drip (`DRIP_AMOUNT=1500`)** — no payout is ever smaller than one faucet click. Prompted by a few users redeeming daily off 2-3 quiz questions or a couple of game rounds.
  - Quiz `/redeem` (Discord and web, same shared service) now rejects requests below `QUIZ_MIN_REDEMPTION_WINLEW` (default 1500) with a clear "keep stacking points" message and a structured `below_minimum` code. The web redeem card shows the minimum up front.
  - Weekly quiz cycle close no longer settles below-minimum balances into dust payouts — those points carry forward into the open cycle, untouched and still redeemable, and pay out once they cross the line.
  - Leaderboard residual payouts' floor is now at least the redemption minimum (was 500 points).
  - Nightly game payouts' dust threshold (`GAME_PAYOUT_MIN`) raised 100 → 1500; sub-threshold winnings already carried forward to a future night, and still do.
- **Proof of Value v2.5: reaching the top is now a months-long campaign, not a strong fortnight.** Two weeks in, the top score had already hit 67/100. The sub-score curve exponent softened from sqrt (0.5) to 0.75 and the faucet/games caps were re-anchored to ~6 months of daily participation (faucet 150 → 180 claims, games 300 → 1500 claims). Legend (90+) now takes roughly 4-6 months of genuinely daily play across quiz, faucet, games, and verification; two weeks of daily everything lands mid-Participant. Tier bands, weights, the streak bonus, and the tier reward multipliers are unchanged.

## v3.3.4 — 2026-07-26

### Onboarding: new landing page + hub split
- Split the site into a lean, plain-language landing page at `/` ("Participation becomes proof.") aimed at first-time visitors, and moved the full existing hub/dashboard experience to `/home/` for people who already know WinLEW.
- Added a `/no-thank-you/` page for visitors who decline to continue, and a `/landing.html` redirect for old links.
- Every nav entry, page header, and page icon across the site was reviewed and given consistent modern art (see below) so the whole experience feels like one product instead of a patchwork of pages added over time.

### Quiz: weekly cycles, redeem-anytime confirmed, and a real payout bug fixed
- **Switched quiz cycle payouts from quarterly (91 days) to weekly (7 days).** The old quarterly cycles (C1–C3) were closed out and settled; weekly cycles now run under a new "W" prefix starting from this release. Manual `/redeem` already worked independently of cycle length and continues to — players can redeem earned points for WinLEW on demand at any time, they don't have to wait for a cycle to close.
- **Fixed a real double-payout bug**: a player who manually redeemed points early could be paid again in full for the same points when their cycle later closed automatically, because the cycle-close payout and the manual redemption drew from the same pool without talking to each other. This was already confirmed to have happened once in production. Manual redemptions now correctly reduce what's still owed at the next cycle close, so this can't happen again. Covered by new automated tests.
- Closed out a cycle (C2) that had gone unclosed past its window, so no player's earned points were left stranded before the weekly switch.

### Faucet & quiz: holder-only redemption, with clear buy-WinLEW guidance
- Reverted web-based Faucet and Quiz redemption to token-holder-only (any WinLEW balance > 0), matching the existing Discord bot behavior, after abuse from accounts with zero WinLEW holdings.
- Added clear, direct messaging everywhere a claim can be rejected for this reason: why the requirement exists (creating a wallet's first token account has a real one-time Solana cost), framed as a fair trade — WinLEW happily keeps paying out faucet claims and quiz rewards after that, and the cost is typically recovered within about 10 redemptions.
- Added real purchase links (pump.fun, Raydium) directly in the rejection message on both the website and Discord bot, so a zero-balance user always has a clear next step.

### Contribute / Clout / Burn
- Added a missing on-chain contribution to the Contribute page and Clout leaderboard.
- Replaced the anonymized "WinLEW's #1 Holder" label with the real handle, `millerknoll`, on the Clout leaderboard and the `/burn/` page, matching how Bounties already credits this contributor.

### Verify page
- Fixed Jupiter wallet detection using the Solana Wallet Standard, so Jupiter is now recognized as a connected wallet provider instead of always falling back to a copy-link handoff.
- Fixed a dead-end "Session missing/expired" error by surfacing a working "Verify with Discord" link instead of leaving the user stuck.
- Added wallet nicknames so returning users can tell which linked wallet is which at a glance.
- Added a `dev:backup` script to prevent data loss when working across multiple machines.

### Mole Hub
- Fixed a Pac-Mole listing that was mislabeled as mobile when it's a web game.
- Replaced Grub Drop's placeholder thumbnail with real artwork.

### Visual refresh
- Added custom header banners and nav icons to every major page (about, burn, dashboard, discord bots, events, faucet, governance, health, modules, partners, policies, privacy, quiz, terms, transparency, verify, whitepaper, WinLEW Forge, and more), layered alongside each page's existing art rather than replacing it, for a more modern, consistent feel across the site.
