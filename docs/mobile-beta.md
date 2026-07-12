# WinLEW Mobile App Beta

Date: 2026-07-16
Location: `mobile/` (a self-contained Capacitor project, separate from the Node/Express server code in `src/`).

## Architecture

The mobile app is a **native wrapper around the live winlew.co website** — not a second product. It has:

- **No separate frontend.** `mobile/capacitor.config.json` sets `server.url: "https://winlew.co"`, so on launch the native shell loads the exact same pages `src/public/` already serves — including this sprint's `/quiz/` redemption card. There is nothing in `mobile/` that duplicates HTML/CSS/JS from `src/public/`.
- **No separate business logic.** Authentication, quiz, faucet, dashboard, Proof of Value, redemption, burn, partners — all of it is the existing web app, unchanged. The only new code this milestone added to the *website itself* is a small, always-inert-unless-native "native bridge" appended to the already-shared `src/public/assets/nav.js` / `nav.css` (see "Native bridge" below).
- **No separate authentication.** Session cookies/localStorage inside the wrapper's WebView work exactly like a mobile browser tab — the same `winlew.verify.session` mechanism `src/public/assets/wallet-auth.js` already uses.

### Bundled vs. remote vs. hybrid — and why remote

| Approach | Tradeoff |
|---|---|
| **Bundled static assets** | Every content/bugfix update requires a new app-store release and user update. Risks the app silently drifting out of sync with the live site (two copies of `src/public/` to keep identical). |
| **Remote hosted (chosen)** | Always shows the current live site — a fix shipped to `winlew.co` is live in the app immediately, no store review needed for content/logic changes. Requires network connectivity on launch (see "Known limitations"). This is the only approach that satisfies the sprint's explicit "no duplicated frontend" rule without extra sync tooling. |
| **Hybrid** | Adds real complexity (service-worker-style caching, versioning, offline bundle updates) for a beta that doesn't yet need offline support. Deferred — noted as a natural next step if offline becomes a real requirement. |

`mobile/www/index.html` still exists (Capacitor's CLI requires `webDir` to contain real content for `cap sync`) but is not shown in normal use — `server.url` takes over on launch.

**Security/update tradeoff of remote-hosted**: the app trusts `winlew.co` at request time on every launch, same as a browser tab — there is no bundled fallback if the domain is ever compromised or DNS-hijacked, which a bundled app would partially resist. This is an accepted tradeoff for a beta prioritizing update velocity; documented, not hidden.

## Supported platforms

- **Android**: fully built and validated this sprint (see Validation below) — a real, installable debug APK exists at `mobile/android/app/build/outputs/apk/debug/app-debug.apk`, built via the project's own Gradle wrapper against the Android SDK (platforms 33–35, build-tools 35.0.0) already present in this environment.
- **iOS**: project structurally scaffolded (`mobile/ios/`, a real Xcode project with `co.winlew.app` bundle id, generated app icons/splash screens) but **not built or run** — this environment has no macOS/Xcode/CocoaPods, so `pod install` and any Xcode build step were skipped by Capacitor's own tooling. Reported as **Blocked**, not passed. See "iOS build instructions" for what a macOS machine needs to do next.

## Supported features

Every feature already on `winlew.co` is reachable identically inside the wrapper, since it's the same site: Home, Dashboard, Wallet verification, Quiz (including this sprint's on-web redemption), Faucet, Mole Hub, Proof of Value, Participation cards, Burn Center, Transparency Center, Whitepaper, Sponsors & Partners, public profile, Terms/Privacy pages. Nothing was disabled or hidden in the wrapper.

## Native bridge (`src/public/assets/nav.js`, appended section)

Capacitor auto-injects a `window.Capacitor` global into any page it renders — including this remote one — so the bridge is plain JS with **no build step, no bundler, no import**. Every line is gated behind `window.Capacitor.isNativePlatform()`, which is only `true` inside the native wrapper; on a normal desktop/mobile browser visit this code never executes (verified — see Validation).

- **Safe-area / status bar**: `StatusBar.setOverlaysWebView({overlay:true})` + CSS `env(safe-area-inset-*)` padding (`.nav{padding-top:...}`, `body{padding-bottom:...}`, `nav.css`) rather than letting the OS push content down — the more robust approach across Android's forced edge-to-edge rollout and iOS notch/Dynamic Island devices. `viewport-fit=cover` was added to the primary journey pages' viewport meta tag (Home, Verify, Dashboard, Quiz, Faucet, Mole Hub, Partners, Burn, Transparency, Whitepaper) so `env()` actually resolves instead of defaulting to 0 — inert everywhere else.
- **Android back button**: closes an open nav menu first, then falls back to `history.back()`, then `App.exitApp()` only when there's nowhere left to go.
- **External-link handling**: any link whose origin differs from `winlew.co` (Discord, X, Solscan, DexScreener, RugCheck, GeckoTerminal, wallet universal links like `phantom.app`/`solflare.com`) opens via `@capacitor/browser`'s `Browser.open()` (a Custom Tab / SFSafariViewController) instead of navigating the app's own WebView away — this is also what lets the OS resolve a wallet's universal link into the actual wallet app when one is installed.
- **Deep-link return (`appUrlOpen`)**: registered and live, but nothing in this beta triggers it yet — see "Known limitations."
- **Offline banner**: standard `navigator.onLine`/`online`/`offline` browser events (no extra plugin needed) — shown even in a plain mobile browser tab, not just the wrapper.
- **App lifecycle resume**: dispatches a `winlew:native-resume` DOM event any page's own `app.js` may opt into later; not wired into every page this beta (documented extension point, not forced onto pages that don't need it).
- **Splash screen**: hidden on `DOMContentLoaded` via `@capacitor/splash-screen`.

## Mobile wallet experience

The existing wallet-connect flow (`src/public/assets/wallet-auth.js`) is unchanged. On mobile it already opens a "browse" universal link (`phantom.app/ul/browse/...`, `solflare.com/ul/v1/browse/...`) that hands the current page off to the wallet app's own in-app browser — this is standard for mobile dApps and was not modified.

**Known limitation, not silently failing**: inside the native wrapper specifically, tapping "Connect wallet" opens that universal link via the external-link handler above (`Browser.open`), which correctly launches Phantom/Solflare if installed — but signing then happens inside the wallet app's *own* in-app browser, a separate storage context from the native wrapper's WebView. There is no automatic session hand-off back into the native app yet. The `appUrlOpen` listener is real and wired (ready to receive a future `co.winlew.app://auth-callback?session=...` deep link), but nothing currently sends that callback — implementing the full round trip is real, testable-only-on-a-physical-device work, and was deliberately not built blind in an environment with no way to verify a real wallet app's behavior. Tracked as the clearest concrete next step, not left unstated.

- Wallet not installed: the universal link falls back to each provider's own web install page — existing behavior, untouched.
- Returning from an external wallet: works today for the plain mobile-browser case (unchanged); inside the native wrapper, per above, the user currently needs to manually switch back to the WinLEW app after connecting.
- Session restoration / account switching / disconnect / expired session / failed signature / user cancellation: all existing `wallet-auth.js` behavior, unchanged and exercised identically inside the WebView as in a mobile browser tab.
- No private-key custody, no seed-phrase handling, and no wallet-provider availability is faked anywhere in this app — the wrapper never touches key material; it only ever navigates to `winlew.co` and to each wallet provider's own official domain.

## Permissions

The built Android app requests exactly one permission: `android.permission.INTERNET` (plus the standard Android-13+ auto-added `co.winlew.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, not a runtime-dangerous permission). No location, contacts, microphone, camera, or broad file access — verified via `aapt dump badging` against the built APK.

## Android build instructions

```
cd mobile
npm install
npx cap sync android
cd android
echo "sdk.dir=/path/to/your/Android/sdk" > local.properties   # not committed
./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## iOS build instructions (requires macOS)

```
cd mobile
npm install
npx cap sync ios
cd ios/App
pod install                 # requires CocoaPods (gem install cocoapods)
open App.xcworkspace        # build/run from Xcode, or:
xcodebuild -workspace App.xcworkspace -scheme App -configuration Debug -destination 'generic/platform=iOS Simulator' build
```

## Environment configuration

`mobile/capacitor.config.json`'s `server.url` is the single place that decides what the app loads. It currently points at production (`https://winlew.co`). To point a local build at a staging/dev server instead, change that one value and re-run `npx cap sync`.

## Signing requirements

No signing keys, keystores, or provisioning profiles are committed — `mobile/.gitignore` and `mobile/android/.gitignore` explicitly exclude `*.jks`, `*.keystore`, `*.p12`, `*.mobileprovision`, and related files. The debug build above is signed with Android's auto-generated debug key (never for distribution). Producing a release build requires generating a real upload keystore (`keytool -genkeypair ...`) and a real Apple signing certificate/provisioning profile locally — neither exists in this repository and neither was created this sprint.

## TestFlight / Play Internal Testing path (not executed this sprint)

Both require a paid developer account (Apple Developer Program, Google Play Console) this environment has no access to and this sprint was not asked to create. The path once a release build exists:

- **Android**: `./gradlew bundleRelease` → signed `.aab` → upload via Google Play Console → Internal Testing track → add testers by email.
- **iOS**: archive in Xcode → upload via Xcode Organizer/Transporter → TestFlight → add internal/external testers.

Nothing was published to either store. `npx cap add`/`sync`/`build` never touch app-store credentials.

## Known limitations

1. **Wallet-connect session hand-off inside the native wrapper is incomplete** (see "Mobile wallet experience" above) — the biggest real gap in this beta.
2. **No offline bundle / custom offline screen.** If the device has no network on launch, the native WebView shows its own default "can't connect" error page (real, visible — not a silent failure) rather than a branded WinLEW offline screen. Building a custom native offline screen requires writing platform-specific (Kotlin/Swift) code beyond a JS bridge, deferred.
3. **iOS is unbuilt and unverified** in this environment — structurally complete, not validated. Needs a real macOS machine to confirm it actually compiles and runs.
4. **Generated icon/splash assets are large** (~90 MB across both platforms' density sets) — normal for a two-platform Capacitor app with full icon/splash coverage, but worth knowing before cloning this repo on a constrained connection.
5. **No app-store listing work** (screenshots, descriptions, privacy-nutrition labels) — out of scope for a beta.

## Security boundaries

- The wrapper has no code path that signs a transaction, holds a private key, or moves funds — it only ever navigates to `winlew.co` and to wallet providers' own domains.
- `server.url` is the one and only content source; there is no bundled copy of the site that could silently drift out of date or diverge in behavior from the live, audited web app.

## Beta feedback process

Feedback on this beta should go through the same channels as the rest of the platform — the WinLEW Discord (linked from every page's footer) or the project's existing GitHub issue process. No separate feedback mechanism was built for the mobile app specifically.
