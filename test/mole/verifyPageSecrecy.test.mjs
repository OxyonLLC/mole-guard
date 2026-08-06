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

test("the page warns that the verify link is a credential", () => {
  assert.match(
    verifyHtml,
    /Treat this link like a password/i,
    "The copyable verify link contains a session token. The page must say so — its only " +
      "security note is about signatures, which is true but would leave a user thinking the " +
      "link is safe to share."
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
