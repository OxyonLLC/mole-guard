// /verify/ is opened from Discord as /verify/?session=<token>. That token is a
// bearer credential: anyone holding it inside its 15-minute life can complete a
// wallet link and point the account's faucet and payout wallets at their own
// address (walletLink.js buildVerifiedWalletRecord). It must never be handed to
// a third party.
//
// It was. Until 2026-08-05 the desktop handoff drew its QR code by setting
// img.src to api.qrserver.com with the full verify URL — token included — in
// the query string. It fired automatically on every desktop load, including for
// visitors who never expanded that section, because an <img> fetches whether or
// not its <details> is open. Confirmed in a real browser before removal.
//
// phantom.app / solflare.com / geowallet are allowed below: those receive the
// URL only when the user clicks a handoff button, and handing the page to the
// wallet you are verifying with IS the feature. An unrelated service rendering
// a picture is not.
//
// 2026-08-10: that allowance was doing more work than it looked. "Handing the
// page to the wallet" is the feature; handing it the CREDENTIAL is not, and
// those were the same act only because the URL carried both. The desktop
// hand-off now builds its link from window.location.origin and passes a
// hand-off id redeemed by a six-digit code that never leaves the desktop
// screen, so Phantom and Solflare receive a location and nothing else. See
// src/mole/webHandoff.js.
//
// KNOWN REMAINING GAP, tracked in WINLEW_PUBLIC_CONTENT_AUDIT.md #28: the
// MOBILE path is unchanged and still leaks. wallet-auth.js's
// openMobileWalletBrowser() sets `target = window.location.href` and hands it
// to buildPhantomBrowseUrl(), so on /verify/?session=<token> the live token
// still travels to phantom.app. It is not fixed here because a same-device
// hand-off has no second screen to show a code on, and because that path has
// never been exercised on a real device — changing it blind would risk the
// primary way users verify. The tests below therefore cover the desktop panel
// only, and must not be read as clearing the mobile one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const linkJs = readFileSync(resolve(repoRoot, "src/public/verify/link.js"), "utf8");
const verifyHtml = readFileSync(resolve(repoRoot, "src/public/verify/index.html"), "utf8");

// Wallet vendors the handoff legitimately opens, on explicit user action.
const ALLOWED_HOSTS = new Set([
  "phantom.app",
  "solflare.com",
  "geowallet.app",
  "www.geowallet.app",
]);

/**
 * Source with comments removed. These tests must judge CODE, not prose — the
 * comment left where the QR used to be deliberately quotes the removed
 * api.qrserver.com line so the next reader knows what not to reinstate, and
 * that record must not itself trip the check.
 */
function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*\/\/.*$/gm, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

/** Hosts referenced by absolute URLs in a source file, comments excluded. */
function referencedHosts(source) {
  return [
    ...new Set(
      [...codeOnly(source).matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)].map((m) => m[1].toLowerCase())
    ),
  ];
}

test("link.js contacts no third party beyond the wallet vendors it hands off to", () => {
  const unexpected = referencedHosts(linkJs).filter((h) => !ALLOWED_HOSTS.has(h));
  assert.deepEqual(
    unexpected,
    [],
    `/verify/ builds URLs for unexpected hosts: ${unexpected.join(", ")}. The page URL carries ` +
      `?session=<token>; sending it anywhere but the user's own wallet leaks a credential.`
  );
});

test("the QR-by-third-party pattern is gone and stays gone", () => {
  assert.ok(!/qrserver|chart\.googleapis|quickchart|goqr/i.test(codeOnly(linkJs)),
    "link.js references a third-party QR renderer again — build any QR locally instead.");
  assert.ok(!/id=["']handoffQr["']/.test(codeOnly(verifyHtml)),
    "The handoffQr element is back. If a QR is restored it must be generated locally, " +
      "never by sending the session URL to another host.");
});

test("the handoff still offers the paths that actually work", () => {
  // The fix must not have quietly removed the working handoff.
  for (const id of ["handoffLink", "btnCopyHandoff", "btnOpenHandoffPhantom", "btnOpenHandoffSolflare"]) {
    assert.ok(verifyHtml.includes(id), `handoff control ${id} is missing from /verify/`);
  }
});

test("the desktop hand-off link is built from the origin, never the current URL", () => {
  // THE assertion for this fix. The old code used canonicalVerifyUrl(), which
  // preserves the query string — so the "verify link" was
  // /verify/?session=<live token>, and the Phantom/Solflare buttons put it in
  // the path of a request to those companies. Building from origin makes that
  // impossible by construction, whatever the current URL happens to hold.
  const code = codeOnly(linkJs);
  assert.match(
    code,
    /function handoffUrlFor\([^)]*\)\s*\{[\s\S]*?new URL\("\/verify\/",\s*window\.location\.origin\)/,
    "handoffUrlFor() must construct from window.location.origin. If it ever reads " +
      "location.href or canonicalVerifyUrl(), whatever is in the query string — including " +
      "?session=<token> — ships to Phantom and Solflare."
  );

  for (const handler of ["btnCopyHandoff", "btnOpenHandoffPhantom", "btnOpenHandoffSolflare"]) {
    const region = code.slice(code.indexOf(`$("${handler}")`));
    const body = region.slice(0, region.indexOf("});") + 3);
    assert.ok(
      body.includes("handoffUrlFor("),
      `${handler} must send handoffUrlFor(...) — it is the only URL here guaranteed free of the session token.`
    );
    assert.ok(
      !body.includes("canonicalVerifyUrl(") && !body.includes("location.href"),
      `${handler} reads the current URL again. That is exactly how the session token leaked.`
    );
  }
});

test("the pairing code is never put in the hand-off link", () => {
  // A code that travels with the link is not a second factor, it is decoration.
  const code = codeOnly(linkJs);
  assert.ok(
    !/searchParams\.set\(\s*["'](c|code|pairingCode)["']/.test(code),
    "A pairing code is being added to a URL. The whole design rests on the code and the " +
      "link travelling by different routes."
  );
});

test("the page explains that the code, not the link, is the secret", () => {
  // The old copy said "Treat this link like a password", which was true and is
  // now misleading: the link is inert and the six digits are what matter. A
  // user told the wrong thing guards the wrong thing.
  assert.match(
    verifyHtml,
    /The code never leaves this screen/i,
    "The hand-off panel must tell the user the pairing code is the secret."
  );
  assert.ok(
    !/Treat this link like a password/i.test(verifyHtml),
    "Stale warning: the hand-off link no longer contains a session token, and saying it does " +
      "trains users to protect the wrong half of the exchange."
  );
});

test("the verify flow requests a signature and never a transaction", () => {
  // The page's headline safety claim: "it cannot move funds."
  for (const banned of ["signTransaction", "signAllTransactions", "sendTransaction", "signAndSendTransaction"]) {
    assert.ok(
      !linkJs.includes(banned),
      `link.js references ${banned}. /verify/ promises a signature-only flow that "cannot move funds".`
    );
  }
  assert.ok(linkJs.includes("signMessage"), "link.js should sign a message");
});
