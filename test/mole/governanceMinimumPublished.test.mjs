// The governance voting minimum is stated in prose on several public pages and
// enforced from exactly one place (GOVERNANCE_CONFIG.minWinlewToVote, checked
// at web.js's checkLiveWinlewEligibility). It has already been changed once —
// raised from 1 to 1,000,000 on 2026-07-17 — so it is a figure that moves, and
// every page repeating it goes stale silently when it does.
//
// Found during the /no-thank-you/ audit (2026-08-05), where
// /no-thank-you/promotions/ told readers that verifying a wallet was enough to
// get a vote. It never was: verification alone gets you nothing, and every
// other surface stated the 1,000,000 requirement correctly.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { GOVERNANCE_CONFIG } from "../../src/mole/governanceData.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Pages that state the minimum to a reader. Each must show the current figure.
const PAGES = [
  "src/public/governance/index.html",
  "src/public/governance/rules/index.html",
  "src/public/no-thank-you/promotions/index.html",
];

const formatted = Number(GOVERNANCE_CONFIG.minWinlewToVote).toLocaleString("en-US");

test("the published voting minimum matches the enforced one", () => {
  for (const page of PAGES) {
    const html = readFileSync(resolve(repoRoot, page), "utf8");
    assert.ok(
      html.includes(formatted),
      `${page} does not state the current voting minimum (${formatted} WinLEW). ` +
        `GOVERNANCE_CONFIG.minWinlewToVote is enforced in code; this page repeats it in prose.`
    );
  }
});

test("no page claims verification alone earns a vote", () => {
  // The specific false claim that prompted this file. Eligibility is
  // balance-gated, so "verify and you get a vote" is wrong however it is worded.
  const banned = [
    /verify your wallet and you get a free vote/i,
    /verified wallet.{0,30}free vote, because you took the time/i,
  ];
  for (const page of PAGES) {
    const html = readFileSync(resolve(repoRoot, page), "utf8");
    // Strip HTML comments — they legitimately quote the old wrong wording as
    // the record of what was corrected.
    const visible = html.replace(/<!--[\s\S]*?-->/g, "");
    for (const pattern of banned) {
      assert.ok(
        !pattern.test(visible),
        `${page} claims verification alone earns a vote. It does not — a wallet must hold ` +
          `${formatted} WinLEW.`
      );
    }
  }
});

test("eligibility really is balance-gated, not verification-gated", () => {
  // Guards the premise of the tests above: if voting ever genuinely became
  // free-on-verification, these assertions should be revisited, not silently
  // enforcing stale prose.
  assert.equal(typeof GOVERNANCE_CONFIG.minWinlewToVote, "number");
  assert.ok(
    GOVERNANCE_CONFIG.minWinlewToVote > 0,
    "minWinlewToVote is 0 or unset — voting would be verification-gated only, and the " +
      "public wording on these pages needs revisiting rather than this test being deleted."
  );
});
