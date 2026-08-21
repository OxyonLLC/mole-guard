// Clicking the wallet chip disconnects from the site.
//
// Before this there was no way out: once connected, ending a session meant
// clearing browser storage by hand — not a thing to ask of anyone, and
// impossible for someone on a shared or borrowed machine who just wants to
// leave.
//
// Verified in a real browser during development with a REAL server session
// (a fake token gets cleared on the first 401, which made an earlier version of
// that check pass for the wrong reason): cancel leaves the session untouched,
// confirm clears local storage AND the server no longer accepts the token.
// These source-level tests pin the properties that make that true.
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const nav = readFileSync(resolve(repoRoot, "src/public/assets/nav.js"), "utf8");
const fn = nav.slice(nav.indexOf("function wireWalletDisconnect"), nav.indexOf('* "Sign in" — the door.'));

describe("wallet disconnect", () => {
  test("it revokes server-side via logout(), never just clears storage", () => {
    assert.match(fn, /auth\.logout\(\)/,
      'clearing localStorage alone leaves the token valid until its TTL — a disconnect that only hides the session');
    assert.ok(!/localStorage\.removeItem/.test(fn),
      'this must go through logout(), which revokes first, rather than reaching into storage itself');
  });

  test("it confirms before acting", () => {
    assert.match(fn, /window\.confirm\(/,
      'the chip sits between two things people click all day; a stray tap must not sign anyone out');
  });

  test("the confirmation reassures rather than warns — nothing is actually lost", () => {
    assert.match(fn, /reconnecting the same wallet/i,
      'play and rewards belong to the account on the server, and the copy should say so');
  });

  test("it is not wired at all when there is no session to end", () => {
    assert.match(fn, /if \(!auth\.getAuth \|\| !auth\.getAuth\(\)\.session\) return;/,
      'a chip that offers to disconnect nothing is a control that lies about its own state');
  });

  test("keyboard parity — role=button must answer Enter and Space", () => {
    assert.match(fn, /setAttribute\('role', 'button'\)/);
    assert.match(fn, /setAttribute\('tabindex', '0'\)/);
    assert.match(fn, /event\.key === 'Enter'/);
    assert.match(fn, /event\.key === ' '/);
  });

  test("it announces itself to assistive tech as an action, not a readout", () => {
    assert.match(fn, /aria-label[^\n]*disconnect/i);
  });

  test("it is wired once, not on every nav rebuild", () => {
    assert.match(fn, /dataset\.disconnectWired/,
      'nav.js rebuilds these chips on every page; re-adding the listener would fire the confirm N times');
  });
});
