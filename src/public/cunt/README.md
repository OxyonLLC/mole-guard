# /cunt/ landing-page concept

Drop this folder into the WinLEW public root as `public/cunt/`.

## What this build intentionally does
- Keeps the WinLEW dark / warm shell DNA while giving the meme page its own graffiti identity.
- Treats the token as a community meme experiment, not a second WinLEW utility token.
- **States that the token is moving to Solana, and says plainly that it started on Base.**
- Uses a staging posture: `noindex, nofollow`, "IN THE BELLY," and no aggressive buy CTA.
- Uses only local CSS, JS, and image assets; no build step or external dependency is required.

## The chain change (2026-08-07)

Originally this page described a **Base** token, and leaned on "different chain" to
separate the meme from $WinLEW. That separation is now gone: the token is moving to
**Solana**, where the Discord, the bots, the verified wallets and $WinLEW itself
already are.

Two consequences the page has to carry, and does:

1. **The "not the utility token" warning got harder, not easier.** On Base, the chain
   did the explaining. On Solana both tokens sit in the same wallet, the same
   explorer and the same Discord, so the distinction has to be made in words. That
   is the red-bordered block in `02 / RECEIPTS`. Do not quietly trim it.
2. **The Base origin is stated, not deleted.** Section `03 / THE PART WE COULD HAVE
   DELETED` says where it started, why it moved, and that the old contract still
   exists and must not be bought. The page one section earlier promises "we are not
   rewriting history" — dropping the chain it launched on would have made that a lie.
   It costs nothing to admit, because there were **zero outside buyers**.

## Files
- `index.html`
- `assets/styles.css`
- `assets/app.js` — the copy-address handler; it no-ops safely while there is no
  mint (`if (!button || !contract) return;`), so the button is simply absent.
- `images/gods-joke-platypus.png`
- `images/original-cu-nt-art.png` (held as an alternate/reference asset)

## MUST be true before `noindex` comes off

- [ ] **Pull the Zora liquidity on Base.** The page states the old contract's
      liquidity "is being withdrawn so it can't be traded." Until that is done, that
      sentence is a claim rather than a fact — on the one page whose argument is that
      it doesn't hide things.
- [ ] **Mint the Solana token** and replace `not minted yet` with the real address.
      Never publish a placeholder address.
- [ ] Decide and publish supply, and whether mint authority is revoked.
- [ ] Re-verify every date, link and chain claim against live sources.
- [ ] Confirm the Base link still points at the retired contract and is still
      labelled as retired.
