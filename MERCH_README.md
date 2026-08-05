# /merch/ — WinLEW + XYO Merch Shop

Live at `winlew.co/merch/`. Two sections, two fulfillment models:

1. **$WinLEW Drops** — sold and shipped by WinLEW. PayPal (Smart Buttons) +
   hosted crypto checkout links.
2. **Official XYO Gear** — displayed here, but every buy click lands on
   `shop.xyo.network` (cart-add deep link when the item has no options, its
   product page otherwise). XYO handles payment, shipping, fulfillment. The
   page and footer both disclose this — never remove that copy.

## Files

| File | What it is |
|---|---|
| `src/public/merch/products.json` | **Single source of truth** — every product, section, and link renders from this. |
| `src/public/merch/index.html` | The page (theme matches winlew.co). |
| `src/public/merch/merch.js` | Renderer + discount + PayPal/crypto wiring. |
| `src/public/merch/img/` | Downloaded XYO product images (og:image copies, not hotlinked). |
| `src/mole/web.js` | `/api/merch/config` (PayPal client id) + `/api/merch/discount` (holder discount). |

## Editing products

Everything is `products.json`. To add/change a WinLEW product:

```jsonc
{
  "id": "winlew-my-product",        // unique slug
  "section": "winlew",
  "name": "My Product",
  "price": 25.0,                     // USD
  "description": "One-liner.",       // if it STARTS WITH "EDIT ME" the card
                                     // renders as "First drop loading" (no buy buttons)
  "image": "/merch/img/my-product.jpg",  // put the file in src/public/merch/img/
  "hasOptions": true,                // sizes?
  "options": { "size": ["S","M","L"] },
  "checkout": {
    "paypal": true,
    "crypto": { "provider": "hosted-link", "url": "https://..." }
    // url starting with "TODO_" renders a disabled "coming online" button
  }
}
```

The three current WinLEW products are **placeholders** (descriptions start
with `EDIT ME`), so the section shows a tasteful "First drop loading" state
with no live buy buttons until you replace them.

XYO items: keep `productUrl` always; add `addToCartUrl` only for no-option
items; `storeProductId` feeds the card's `BLOCK #NNN` ledger stamp. Catalog
verified against shop.xyo.network 2026-07-29 — prices can drift; the "final
price set by the XYO store" microcopy covers that, keep it. Do **not** build
direct checkout for XYO items unless XYO grants written resale authorization
(then flip `config.xyoCheckoutMode`).

## Holder discount

**1% off per 1,000,000 $WinLEW held, capped at 15%. WinLEW drops only** —
XYO prices are set by XYO's store. Computed server-side at
`/api/merch/discount` from the session's *verified* wallet (same cached
live-balance lookup the nav chip uses). Tunable via
`MERCH_DISCOUNT_PCT_PER_MILLION` / `MERCH_DISCOUNT_CAP_PCT` in `.env`.

⚠️ v1 PayPal checkout is client-side, so a tampered client could construct
its own order amount — **check the order total against the price sheet in
your PayPal dashboard before shipping anything.** (Same reason there's no
raw send-to-wallet crypto flow.)

## Payments — the two things you must configure

1. **PayPal**: create a live app at developer.paypal.com, put the **client
   id** (never the secret) in `.env` as `PAYPAL_CLIENT_ID=`. Blank = buttons
   show "PayPal checkout coming online." Orders (with the buyer's shipping
   address) appear in your PayPal dashboard + email — that's where you
   fulfill from.
2. **Crypto**: pick a hosted-checkout provider — NOWPayments (huge token
   list; check whether XYO/XL1-relevant tokens are supported) or Coinbase
   Commerce (BTC/ETH/USDC etc.). Create a payment link per product in their
   dashboard and paste it into that product's `checkout.crypto.url`.
   Payments land in that provider's dashboard. No API keys in the repo.

## Still TODO (needs LewSales)

- [ ] `PAYPAL_CLIENT_ID` in `.env` (live id when ready; sandbox id to test)
- [ ] Crypto provider choice + one hosted payment link per WinLEW product —
      all five WinLEW products still carry the `TODO_PASTE_…` placeholder, which
      `merch.js` correctly renders as a disabled "Crypto checkout coming online"
      button, so nothing is broken until these are filled in
- [x] ~~Real WinLEW products: names, prices, descriptions, images (replace the
      three `EDIT ME` placeholders)~~ — **done.** All five WinLEW products have
      real names, prices and descriptions; no `EDIT ME` placeholders remain.
      Two (`winlew-logo-tee`, `winlew-builder-tee`) still have `image: null`
      and fall back to a glyph placeholder, so photos for those are the only
      product-content gap left.

## Audit checkpoint — 2026-08-04

Checked during the `/merch/` folder audit:

- **All 9 XYO prices match `shop.xyo.network` exactly** (verified by fetching
  each product page and reading its `product:price:amount`), and all 9
  `productUrl`s return 200. `config.catalogLastVerified` bumped to `2026-08-04`.
  Re-run that check before launch — these are XYO's prices, not ours to guess.
- **The v1 client-side-order caveat above is still accurate and still the main
  launch risk.** `createOrder` builds the PayPal amount in the browser from
  `product.price` and `state.discountPct`, so the documented manual check —
  compare each order total against the price sheet before shipping — is the
  only control. Worth replacing with a server-side create/capture flow before
  volume makes manual checking impractical.
- Product images were resized: the hero tee PNG was 3.9 MB rendered into a
  366px box. `products.json` and `/merch/index.html` now point at 900px
  WebP/JPEG derivatives; the source PNGs are untouched on disk.
