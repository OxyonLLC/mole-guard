# Desktop-to-phone hand-off (`/verify/`)

Date: 2026-08-10
Scope: `src/mole/webHandoff.js`, `src/mole/web.js` (`/api/verify/handoff/*`),
`src/public/verify/link.js`, `src/public/verify/index.html`.
Tests: `test/mole/webHandoff.test.mjs`, `test/mole/verifyPageSecrecy.test.mjs`.

## 1. What was wrong

`/verify/` is opened from Discord as `/verify/?session=<token>`. That token is a
bearer credential — anyone holding it inside its life can complete a wallet link
and point the account's faucet and payout wallets at their own address.

The desktop "finish on phone" panel handed out `canonicalVerifyUrl()`, which
keeps the query string. So the "verify link" **was** the session token. The
panel said so:

> **Treat this link like a password.** … Never paste it into a chat, a ticket,
> or a screenshot.

Two buttons beside that warning did precisely that. `buildPhantomBrowseUrl()`
wraps the URL into `https://phantom.app/ul/browse/<encoded>` and Solflare has an
equivalent — **real HTTPS requests to those companies**. The token travelled in
the path of a third-party request and landed in a third party's logs.

This is the same leak as the QR code removed on 2026-08-05 for handing the URL
to `api.qrserver.com`. That fix caught the picture and missed the two buttons
next to it, because the test written at the time explicitly allowed the wallet
vendors on the reasoning that "handing the page to the wallet you are verifying
with IS the feature." True — but handing it the *page* and handing it the
*credential* were the same act only because the URL carried both.

## 2. The design

An authorization-code exchange, like `src/mole/nativeHandoff.js` — but note the
**direction is reversed**, and that changes one thing materially.

In the native flow the *receiver* (the app wrapper) starts the exchange, so it
can invent a claim secret in advance and register only its hash. Here the
*sender* (the desktop) holds the session and the receiver is a phone that has
never spoken to us. The receiver cannot pre-register anything, so the server
mints a pairing code instead.

| Step | Who | What |
|---|---|---|
| `start` | desktop | presents its live session; gets a hand-off id **and** a six-digit code |
| — | user | sends the link; reads the code off the desktop screen |
| `claim` | phone | presents id **and** code; gets a fresh session, once |
| `peek` | desktop | id **and** code; sees `pending` / `claimed` / `expired` |

The link carries only the id. Phantom's logs, a screenshot of the URL bar, a
forwarded message, browser history — all get an identifier that redeems nothing
without a code that only ever existed on the other screen.

### Properties that are deliberate

- **The desktop's own token never leaves the server.** `claim` mints a *new*
  session for the same Discord user rather than copying the existing one, so the
  two can be revoked independently. The hand-off record holds no session token
  at all — only the Discord id a fresh one will be minted for.
- **The grant cannot outlive its source.** The new session inherits the
  *remaining* life of the originating one, capped at one hour. Otherwise
  chaining hand-offs would renew a session forever.
- **Five minutes, not fifteen.** The native flow's 15 minutes covers an
  unhurried first wallet round trip; this covers typing six digits, and the link
  is a live target for exactly that long. Re-generating is one click.
- **The attempt cap is load-bearing here.** Unlike the native flow's 256-bit
  secret, six digits *are* guessable in principle — 1 in a million per try. Five
  attempts per record, backed by a per-IP rate limit so the same code can't be
  hammered across many records.
- **`peek` authenticates before answering.** The first draft returned "claimed"
  before checking the code, which made the id alone enough to learn that a
  hand-off had existed and been used. Fixed, and pinned by a test.
- **`peek` exists for the user, not the UI.** It is how someone learns their
  hand-off was claimed by somebody else. The wording is chosen to make that
  legible: "Opened on a phone. If that wasn't you, disconnect and start a new
  session."

## 3. What is NOT fixed — the mobile path

**`openMobileWalletBrowser()` in `src/public/assets/wallet-auth.js` still leaks
the same way.** It sets `target = window.location.href` and hands that to
`buildPhantomBrowseUrl()`, so on `/verify/?session=<token>` the live token still
goes to phantom.app. It is used more often than the desktop panel.

Two reasons it was not changed here, both worth stating plainly rather than
leaving as an oversight:

1. **A same-device hand-off has no second screen.** The pairing code works
   because it appears somewhere the link does not travel. On one device there is
   no such place. The available improvement is an id-only hand-off with a very
   short TTL — the exposure drops from "a session token valid for hours" to "a
   single-use id valid for about a minute, in a race the legitimate claim
   effectively always wins" — but that is a mitigation, not an elimination.
2. **That path has never been exercised on a real device** (parked since
   2026-08-01). It is the primary way users verify, and it has a history of
   breaking in ways only a phone reveals — see the `Browser.open()` note in
   `wallet-auth.js`. Shipping an untested change there would risk more than the
   leak costs.

Tracked as register item 28 in `WINLEW_PUBLIC_CONTENT_AUDIT.md`.

## 4. The other thing this did not do

The verify flow reads the session **only** from the query string
(`link.js` `hasUsableSession`, `getChallenge`, `verifyAndSync`), so `?session=`
cannot simply be stripped from the URL after pickup — the page would stop
working. Making the flow read from storage instead is the change that would
remove this whole class of bug, and it touches
`src/public/verify/link.js` (4 sites), `src/public/verify/profile.js` (3), and
`src/public/assets/wallet-auth.js` (1). Worth doing; too broad to bundle here.

The hand-off is safe regardless, because `handoffUrlFor()` builds from
`window.location.origin` and never reads the current URL. A test enforces that,
and enforces that the copy/Phantom/Solflare handlers use it.
