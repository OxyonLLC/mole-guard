# Changelog

All notable changes to WinLEW / Mole-Guard are recorded here.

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
