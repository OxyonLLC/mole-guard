// /mole checkin tells a verified holder, privately, when their wallet verification is about to lapse,
// and tells an expired holder that it lapsed (instead of the generic "verify first"). Policy unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../src/mole/commands.js", import.meta.url), "utf8");
const checkin = src.slice(src.indexOf('if (sub === "checkin") {'), src.indexOf('if (sub === "votes") {'));

// checkinDaysLeft is pure; extract it rather than importing commands.js (which pulls in the whole bot).
const fnSrc = src.slice(src.indexOf("export function checkinDaysLeft"), src.indexOf("function checkinDate"));
const checkinDaysLeft = new Function(`${fnSrc.replace("export ", "")}; return checkinDaysLeft;`)();
const NOW = Date.parse("2026-12-05T12:00:00Z");

test("days left: whole days, never negative, null when unknown", () => {
  assert.equal(checkinDaysLeft(NOW / 1000 + 14 * 86400, NOW), 14);
  assert.equal(checkinDaysLeft(NOW / 1000 + 86399, NOW), 0);
  assert.equal(checkinDaysLeft(NOW / 1000 - 5 * 86400, NOW), 0);
  assert.equal(checkinDaysLeft(0, NOW), null);
  assert.equal(checkinDaysLeft(undefined, NOW), null);
});

test("the warning appears only within 14 days and links to re-verification", () => {
  assert.match(checkin, /daysLeft !== null && daysLeft <= 14/);
  assert.match(checkin, /Re-verify before then to keep HODL rewards: \$\{siteBase\}\/verify\//);
});

test("an expired holder is told it expired, not just 'verify first'", () => {
  assert.match(checkin, /status\?\.status === "expired"/);
  assert.match(checkin, /verification expired/);
});

test("the check-in is still recorded only for verified holders (no rule change)", () => {
  assert.ok(checkin.indexOf("if (!status?.verified)") < checkin.indexOf("recordCheckin("));
});

test("/mole replies stay private (ephemeral), so the expiry date is never shown to others", () => {
  const bot = readFileSync(new URL("../../src/mole/bot.js", import.meta.url), "utf8");
  assert.match(bot, /deferReply\(\{ ephemeral: true \}\)/);
});
