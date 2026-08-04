# WinLEW Public Directory — Content & Accuracy Audit

Folder-by-folder audit of `src/public/`. Started 2026-08-03.
Facts are checked against **WINLEW_PUBLIC_FACT_AUDIT.md**, which is the
register every correction must agree with.

**Scope measured at start:** 96 directories, 109 HTML, 84 JS, 16 CSS,
plus 45 root-level files.

**Status: IN PROGRESS.** Folders are logged as completed. Anything not listed
below has not yet been examined and should not be assumed clean.

---

## 🔴 SECURITY ISSUE — PUBLIC EXPOSURE (found first, fixed in repo)

### `src/public/log/x-access_log.2026-02-27`

**A web-server access log was tracked in git and publicly downloadable.**

- `https://winlew.co/log/x-access_log.2026-02-27` → **HTTP 200** (confirmed live 2026-08-03)
- 213 request lines, **46 unique visitor IP addresses**, timestamps, user agents
- No session/token/key parameters present in any request line (checked) — so no
  credential leak, but IP + timestamp + user agent is personal data about
  visitors, published without their knowledge and beyond what any WinLEW privacy
  policy offers.
- Directory listing at `/log/` is 403, so it was not browsable — but the exact
  filename is guessable and it was tracked in the repository, which is how it
  came to be uploaded at all.

**Action taken:** removed from the repository (`git rm`), and
`src/public/log/`, `.tmp-shots/`, `.tmp-audit/` added to `.gitignore` so server
logs and audit artifacts cannot reach the public tree again.

> ⚠️ **STILL LIVE — needs manual deletion on the host.** The site is uploaded by
> hand, so removing the file from git does **not** remove it from winlew.co.
> Delete `/log/` on the web host. Until then those 46 IPs remain downloadable.

### `src/public/.tmp-shots/` — 55 PNGs, 16 MB

Local audit screenshots. **Not** currently reachable (`/.tmp-shots/…` → 404) and
not tracked in git, so nothing is exposed today — but they sit inside the folder
that gets uploaded, so a future "upload the whole folder" would publish 16 MB of
internal screenshots. Now gitignored. Recommend deleting locally.

### `src/public/.tmp-audit/` — empty

Zero files. Now ignored. Safe to delete.

---

## Root-level files — CLASSIFIED (content review pending)

45 files. Initial classification only; individual content review still to come.

| File(s) | Class | Note |
|---|---|---|
| `index.html`, `landing.html` | A — production | landing + redirect |
| `style.css`, `favicon.*`, `apple-touch-icon.png`, `logo-128.png`, `pwa-*.png` | A — production | |
| `manifest.webmanifest`, `sw.js`, `workbox-9c191d2f.js` | A — production | PWA; `workbox-*` is a build artifact but required at runtime |
| `.htaccess` | A — production | server config |
| `_redirects`, `netlify.toml` | **B — inert here** | Netlify-format config; the site is served by openresty, so neither is read. Harmless, but they document routing that may no longer apply — check against `.htaccess` for conflicts. |
| `.htaccess-old` | **F — dead** | superseded; recommend removal after confirming `.htaccess` covers it |
| `game-hub.html`, `gamehub.html`, `gaming-hub.html` | B — compatibility | three root aliases; canonical target to confirm (`/mole-hub/`) |
| `geo-app.html`, `geo-index.html`, `geoagora.html`, `geowallet-*.html`, `GeoWallet.png`, `geowallet-icon.png` | B/D — needs classification | ecosystem/pre-launch pages; check against the lockdown pattern used for `/geoagora/` |
| `discord-bots.html`, `discord-index.html`, `privacy*.html`, `terms*.html` | A — production | legal/bot pages also present under `/discord-bots/` — **duplicate route pair to reconcile** |
| `health.html`, `profile.html`, `verify.html`, `winlew-forge.html` | B — compatibility | folder equivalents exist |
| `bot-links.cjs`, `bot-links.json` | **D — build/dev artifact in a public folder** | not referenced by any page yet checked; if they are build inputs they should not ship. Flagged, not removed. |

---

## Folders audited

### `/burn/` — COMPLETED, no changes required

**Checked:** `index.html`, `js/app.js`, all visible prose, hardcoded numbers,
data source, live API response, metadata.

**Verified end to end.** The page renders from `/api/burn/status` rather than
hardcoded totals, and the live API returns exactly the figures in the ledger:

```
confirmedBurned  49,707,077.187484      (= burnEvents.js summarizeBurnEvents)
target          100,000,000
remaining        50,292,922.812516
percentOfTarget  49.7
```

Page → API → `burnEvents.js` → on-chain signatures all agree. No stale number
was found anywhere on this page.

**The framing is already correct**, and notably survives every trap the audit
brief anticipated:

- August 1 is described as "an annual project benchmark … **not** a guaranteed
  scheduled transaction with a committed amount" — matching `BURN_BENCHMARK`
  verbatim rather than implying a promised burn.
- "Verified burned (destroyed)" is kept distinct from "Awaiting burn (in wallet,
  not yet destroyed)" — the staged-vs-burned distinction that matters most, and
  the one most easily got wrong.
- "the 100M target is a long-term goal, not tokens already set aside anywhere."
- Explicitly disclaims price/market-cap/investment outcomes.
- The API itself carries a `historyNotice` saying historical reconciliation is
  still in progress — honest rather than implying the ledger is complete.

The only literal numbers in the markup are the 100M target (correct), CSS colour
triples, and the 100K/1M/5M *contribute* buttons — not claims.

**Not changed:** nothing. This folder is a good model for the rest of the site —
figures come from one source and the prose states limits rather than hiding them.

**Confidence: HIGH.**

---

## Items needing human confirmation

1. **Original token supply is unresolved.** Chain reads exactly 950,000,000;
   confirmed burns total 49,707,077.187484. A 1,000,000,000 origin would leave
   950,292,922.81. No page should state an original supply until this is
   explained. **LOW confidence — not changing anything.**
2. **Active market pair** `Hmif58VXfzzjHmWnX7dDcRh6MKwoz5cTw676HbvSgFtL` is
   owner-stated and not yet confirmed on-chain in this audit.
3. **Launch date 2024-12-07** is owner-stated; not independently verified.
4. **Quiz cycle cadence cannot be determined off-box** — quiz reads come from the
   live machine's local `db.json`, never Mongo. Any page stating a cadence must
   be checked against the live machine.
5. **Quiz bank is 242 questions, not "250+".** Any page claiming 250+ overstates;
   any claiming 100+ understates.
