# Contribution system (2026-07-19)

A holder can send real WinLEW directly to one of three reserve wallets (Dev, Faucet, Burn) as a
recorded, ranked act of support. Every contribution is a real, independently-verified on-chain
transfer — never a self-reported number, matching this project's standing "evidence over
assumptions" rule (same standard as burn events, quiz payouts, governance eligibility).

## Why this design

The user explicitly chose the real-transaction flow over a manual/self-reported one: the server
builds the exact transfer, the connected wallet pops up asking the user to approve it (same as any
dApp), and the server independently re-verifies the confirmed result on-chain before recording
anything. No client-claimed amount is ever trusted.

## Flow

1. `/contribute/` — pick a cause (Dev / Faucet / Burn), pick a preset (100K / 1M / 5M) or a custom
   amount.
2. `POST /api/contribute/build` — resolves the caller's verified wallet (`getLinkedWalletRecord` +
   `getWalletVerificationStatus`, same as governance eligibility), calls
   `buildContributionTransaction()` in `src/mole/contributions.js`, which builds an **unsigned**
   SPL-token transfer (idempotent ATA-create instruction + transfer instruction), fee payer = the
   user's own wallet (they cover their own network fee — this is a contribution, not a payout).
   Returns a base64 transaction.
3. Client deserializes it with `@solana/web3.js` (loaded via the official CDN build,
   `unpkg.com/@solana/web3.js@1/lib/index.iife.min.js`, only on this page — first time this site
   has needed client-side transaction signing at all) and calls
   `provider.signAndSendTransaction(transaction)` via `window.WinLEWAuth.connectHubWalletProvider()`
   (already existed, already returns the raw provider — just never used for anything beyond
   `signMessage()` before this).
4. `POST /api/contribute/confirm` — `confirmContribution()` independently re-fetches the signature
   from the RPC and verifies: the transaction succeeded, the signer matches the caller's own
   verified wallet, the destination + token mint match the claimed cause, and reads the **actual**
   transferred amount from the transaction's own pre/post token-balance delta — never the
   client-supplied amount, which is only ever a UI hint for step 2. Only then does it record the
   contribution.

## Storage

`src/mole/contributions.js` mirrors `src/mole/rewardHistory.js`'s exact dual Mongo/file-fallback
pattern — same `DATA_DIR`/collection-name-via-env conventions, same
try-Mongo-then-fall-back-to-file shape on every function. Dedupe key is the transaction signature
(a signature can only ever be recorded once — this is what actually prevents double-crediting, not
anything client-side).

## Destination wallets

Reused, not re-derived — the same 3 addresses already independently verified and shown on
`/transparency/`:

- **Dev**: `D6d5byBxBcddovgQ2UPUMpPDpJukjyC7C4Hcg3v4FRkZ`
- **Faucet**: `FcEtZqVowuhF2hdysy7qxJYRhu1eNZ8ws2JqHUDmPPjE`
- **Burn**: `EX5nxVKgRKaJVZLfDUinXie6HQ5GPhKwkZ419pRGaZ74` (also `src/mole/burnEvents.js`'s
  `BURN_WALLET_ADDRESS`)

These live inside `web.js`'s `TRANSPARENCY_COMPONENTS` closure (not a module-level export), so
`contributions.js` carries its own small copy in `CONTRIBUTION_CAUSES` — if those addresses ever
change, both places need updating.

## Dashboard integration

- `computeMilestones()` (`src/mole/milestones.js`) gained one more item, `cause_contributor`
  (label "Contributor"), achieved when the user has ≥1 confirmed contribution — carries a new,
  purely additive `variant: "contribution"` field.
- `renderMilestones()` (`src/public/verify/profile.js`) sorts that item first and gives it a
  distinct purple `.pillTagContribution` treatment, standing apart from the green participation
  milestones around it.
- A new "💜 Your Contributions" card on the Dashboard (owner-only, next to Milestones inside the
  Overview card) shows per-cause totals + overall Clout rank, fed by `GET /api/contribute/mine`.

## Burn page entry point

`/burn/` got a "🔥 Contribute to the Burn" card (100K/1M/5M presets + a custom-amount link) that
deep-links to `/contribute/?cause=burn&amount=<value>` — pure navigation, no new logic on the Burn
page itself.

## A real bug found and fixed along the way

Building this page exposed a genuine, pre-existing overlap bug in the shared nav shell: `.navPrimary`'s
pill children had no `min-width:0`, so on any page with a long-labeled 5-link primary row (Burn,
the new Contribute page) at moderately-wide-but-not-huge viewports (~1440px), the primary row
overflowed its own container and visually overlapped the account area instead of shrinking. Fixed
in `nav.css` with `min-width:0` + `overflow:hidden`/`text-overflow:ellipsis` on `.navPrimary .pill`
— inert (never visibly truncates) at genuinely wide viewports, graceful ellipsis instead of overlap
at tighter ones.

## Verification

- `test/mole/contributions.test.mjs` — 10 fault-injection tests covering every rejection path
  (unknown cause, missing signature, already-recorded, signature not found, failed transaction,
  wrong signer, wrong destination, wrong mint, no positive transfer, RPC failure) — same
  dependency-injection pattern as `test/mole/governanceRpcFailure.test.mjs`, zero real RPC or
  storage I/O.
- `test/mole/milestones.test.mjs` — 2 new tests for `cause_contributor`'s independence and
  `variant` field; 1 existing test updated to include `hasContributed: true` in its "everything
  achieved" fixture.
- `test/nav/site-nav.e2e.test.mjs` — `/contribute/` added to the page list (66 tests now, was 63).
- Full `npm test` + nav e2e suite passing before considering this done.
- **Not yet done**: a real end-to-end smoke test against devnet or a small real mainnet amount —
  this moves real money, so a Playwright click-through alone isn't sufficient confidence for the
  signing/RPC-verification path specifically. Do this before announcing the feature publicly.
