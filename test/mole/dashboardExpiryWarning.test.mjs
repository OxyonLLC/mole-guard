// Dashboard: a warning when the payout wallet's verification is within 14 days of lapsing, or has lapsed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../src/public/verify/profile.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("function verificationExpiryWarning"), src.indexOf("async function renderPayoutWallet"));
const warn = new Function(`${body}; return verificationExpiryWarning;`)();
const NOW = 1_800_000_000;
const W = "PayWa11et";
const rows = (days) => [{ wallet: W, expires_at: NOW + days * 86400 + 60 }, { wallet: "Other", expires_at: NOW + 2 * 86400 }];

test("nothing to say beyond 14 days", () => assert.equal(warn(rows(30), W, NOW), ""));
test("within 14 days: days left, date and the re-verify link", () => {
  const html = warn(rows(5), W, NOW);
  assert.match(html, /expires in 5 days/); assert.match(html, /href="\/verify\/"/);
});
test("expired: says rewards are paused", () => assert.match(warn(rows(-3), W, NOW), /expired on .* paused/));
test("judged on the payout wallet only (another wallet expiring soon is not the payout wallet)", () => {
  assert.equal(warn(rows(30), W, NOW), "");
});
test("no payout wallet or no expiry: no warning", () => {
  assert.equal(warn(rows(5), "Nope", NOW), "");
  assert.equal(warn([{ wallet: W }], W, NOW), "");
});
test("rendered above the wallet list", () => {
  assert.match(src, /host\.innerHTML = verificationExpiryWarning\(rows, current\) \+ rows\.map/);
});
