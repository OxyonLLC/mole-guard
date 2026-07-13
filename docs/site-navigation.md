# WinLEW Site Navigation

Date: 2026-07-12
Shell: `src/public/assets/nav.css` + `src/public/assets/nav.js`

## Architecture: two levels, one trigger, everywhere

Every canonical page (see "Intentional divergences" for the three exceptions) now shows:

1. **A short, always-visible primary row** — Home, The Mole Hub, Quiz, Faucet. Visible on desktop (>860px), hidden on mobile/tablet.
2. **A Dashboard chip** — unchanged, always visible.
3. **One "☰ Menu" trigger** — visible and functional at *every* width, including desktop. Opens the full grouped menu.

The full menu itself is never hand-authored per page. `nav.js`'s `buildTwoLevelNav()` rebuilds each page's `.navLinks` at load time from one canonical `NAV_GROUPS` array (also in `nav.js`), so adding, renaming, or regrouping a destination is a one-file change, not a fifteen-file find-and-replace.

## Route groups

| Group | Destinations |
|---|---|
| Play & Participate | The Mole Hub, Quiz, Faucet, Community Events |
| Account | Dashboard, Verify Wallet, Governance, Submit a Proposal |
| Transparency | Transparency Center, Burn Center, Whitepaper, Sponsors & Partners, Health / Status |
| Explore | Modules & Roadmap, Discord Bots, WinLEW Forge |
| Policies | Terms of Service, Privacy Policy, The Mole Guard Terms, The Mole Guard Privacy |

No deferred/未-built capability (Cross-Chain Bridge, Platform v2 analytics) has a menu entry — those stay purely informational on `/modules/`, never a fake application link.

## Desktop menu behavior

- The trigger is a real `<button>` — Enter/Space activate it natively, no custom keydown handler needed for that part.
- Click opens the panel; click again (or click the trigger a second time) closes it.
- Click anywhere outside the panel closes it.
- Escape closes it and returns focus to the trigger (`toggle.focus()` — a keyboard user is never dropped at the top of the document).
- The panel is a `position:fixed` **direct child of `<body>`**, not nested inside `.nav` — see "The clipping bug" below for why this specific structural choice matters.
- At >860px the panel renders as a grouped grid (`repeat(auto-fit, minmax(170px, 1fr))`), not a single long list — a genuine "mega-menu," not a stretched mobile dropdown.

## Mobile/tablet menu behavior (≤860px)

- The primary row is hidden entirely — brand, Dashboard chip, and the trigger are the whole always-visible bar.
- The panel becomes a single-column vertical sheet, `position:fixed`, capped to the viewport height with its own internal scroll (`overflow-y:auto`) so a tall grouped list never pushes the page itself.
- `body.navMenuLock` (added on open, removed on every close path — including outside-click and Escape) prevents the page from scrolling underneath the open panel; restored the instant the panel closes.
- Touch targets are full-width pills (`.navGroup .pill{width:100%}`), comfortably above the ~44px minimum.

## Active-route handling

`markActiveLinks()` normalizes `/index.html` and trailing slashes, then flags any link whose `href` resolves to the current `pathname`. It runs after `buildTwoLevelNav()` so it sees the final, rebuilt link set. There is no per-page "this is the active page" flag to hand-maintain.

## The clipping bug (found and fixed this pass)

The original implementation nested the full-menu panel inside `.nav`. Nearly every page's own `.nav{...}` rule sets `backdrop-filter: blur(10px)` — which, per spec, creates a new **containing block** for any `position:fixed` descendant. That silently clipped the panel to `.nav`'s own (much shorter) box instead of the real viewport, cutting off the right-hand columns of the grouped menu on desktop.

Fix: `buildTwoLevelNav()` moves the panel to be a direct child of `<body>` at runtime (`links.classList.add('navFullMenuPanel'); document.body.appendChild(links)`), escaping `.nav` as an ancestor entirely. `nav.css` selectors were updated from `.nav .navLinks` to `.navLinks.navFullMenuPanel` to keep the same specificity guarantee against a page's own unscoped `.navLinks{...}` rule, without depending on DOM nesting.

Two related layout bugs surfaced and were fixed in the same pass:
- Grid/flex items default to `min-width:auto`, which refuses to shrink a pill below its own unwrapped text width — long labels ("Transparency Center") were bleeding out of their column. Fixed with `min-width:0` + `white-space:normal`.
- Pills use the browser's default `box-sizing:content-box`, so `width:100%` only sized the *content* box — the pill's own padding+border rendered on top of that, overflowing its grid column by exactly `13px+13px+1px+1px=28px`. Fixed with `box-sizing:border-box`.

## Intentional divergences

**Mole Hub, Quiz, and Faucet keep their own pre-existing arcade-style nav** (`.navLinks.arcadeLinks`) instead of adopting the canonical grouped panel. `buildTwoLevelNav()` explicitly skips any `.navLinks` that also carries `.arcadeLinks`. This is a deliberate choice, not an oversight: these three pages' own hand-curated link lists (How to Play, Rewards, Leaderboards, etc.) have no equivalent in the canonical `NAV_GROUPS`, and the design direction for this pass was to use Mole Hub as a *quality bar*, not to mechanically flatten its identity into the generic shell. Their mobile collapse behavior is still shared (`.nav .navLinks.arcadeLinks{display:none}` / `.navOpen{display:flex}` in `nav.css`) — only the desktop "always show the full row, no toggle-gating" behavior and the link content itself remain page-owned.

## Accessibility

- `role="menu"` / `role="menuitem"` on the rebuilt panel and its links.
- `aria-expanded` / `aria-controls` kept in sync on the trigger.
- Visible focus (`:focus-visible` with the shared `--ring` token) on both the trigger and every menu link.
- Escape returns focus to the trigger — never left stranded.
- No `<div>` posing as an interactive control — the trigger is a real `<button>`, every destination a real `<a href>`.

## How validation prevents broken links

`test/nav/site-nav.e2e.test.mjs` drives every canonical page with real Chromium at 390/768/1440px and asserts: the trigger is visible everywhere, the primary row's visibility matches the breakpoint, the panel is closed by default and opens/closes via click/Enter/Escape/outside-click, the open panel's bounding box never extends outside the viewport (the regression test for the clipping bug above), every link has a real non-placeholder `href`, activating a link actually navigates, and the scroll lock is released on close.

## How authenticated links are treated

Nothing in the public menu requires authentication to be *visible* — Dashboard, Verify Wallet, Submit a Proposal all render for signed-out visitors, since each of those destination pages already handles its own "sign in first" state (see e.g. `/governance/submit/`'s `#signedOutBlock`). The menu itself never conditionally renders a link based on session state — that keeps `buildTwoLevelNav()` simple and avoids a second place session logic could drift from the page it's linking to.
