// The nav's THIRD-PARTY LINKS group must never contradict /links/.
//
// Added 2026-08-11 with that group. /links/ already carries all thirteen
// external destinations; the nav carries a curated few for one-click access.
// Two lists of the same URLs is exactly how two lists drift apart — one gets a
// corrected market address and the other keeps the old one. This asserts the
// short list is a strict SUBSET of the long one, so the page stays the source
// of truth and the nav can only ever be a shortcut into it.
//
// It also pins the group order, which was changed deliberately twice (START
// HERE first on 2026-07-28; PLAY & PARTICIPATE first on 2026-08-11). Whichever
// way it points, it should point that way on purpose.
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const navSource = readFileSync(resolve(repoRoot, "src/public/assets/nav.js"), "utf8");
const linksPage = readFileSync(resolve(repoRoot, "src/public/links/index.html"), "utf8");

const navGroupsBlock = (() => {
  const start = navSource.indexOf("const NAV_GROUPS = [");
  assert.notEqual(start, -1, "NAV_GROUPS not found — nav.js changed shape");
  const end = navSource.indexOf("\n  ];", start);
  assert.notEqual(end, -1, "end of NAV_GROUPS not found");
  return navSource.slice(start, end);
})();

const groupTitles = [...navGroupsBlock.matchAll(/title: '([^']+)'/g)].map((m) => m[1]);
const navExternal = [...navGroupsBlock.matchAll(/path: '(https?:\/\/[^']+)'/g)].map((m) => m[1]);

test("the nav parsed sanely", () => {
  // Guard the guard: an empty parse would make everything below vacuous.
  assert.ok(groupTitles.length >= 6, `only parsed ${groupTitles.length} groups`);
  assert.ok(navExternal.length >= 5, `only parsed ${navExternal.length} external nav links`);
});

describe("THIRD-PARTY LINKS cannot contradict /links/", () => {
  test("every external URL in the nav also appears on /links/", () => {
    // Compared with HTML entities decoded — /links/ writes &amp; in href
    // attributes, the nav writes a raw &, and the same URL must not look
    // different just because of where it is written.
    const page = linksPage.replace(/&amp;/g, "&");
    const missing = navExternal.filter((u) => !page.includes(u.replace(/&amp;/g, "&")));
    assert.deepEqual(
      missing,
      [],
      `These URLs are in the nav but not on /links/:\n  ${missing.join("\n  ")}\n` +
        `/links/ is the source of truth for external destinations; the nav is a shortcut ` +
        `into it. Add them there first, or correct the nav.`
    );
  });

  test("the group exists and points at the full list", () => {
    assert.ok(groupTitles.includes("THIRD-PARTY LINKS"), "the THIRD-PARTY LINKS group is gone");
    assert.match(
      navGroupsBlock,
      /All external links', path: '\/links\/'/,
      "the group must link to /links/ for the destinations it does not carry."
    );
  });

  test("/links/ is listed exactly once in the whole nav", () => {
    // It used to sit in START HERE as well. One menu, one entry.
    const count = (navGroupsBlock.match(/path: '\/links\/'/g) || []).length;
    assert.equal(count, 1, `/links/ appears ${count} times in NAV_GROUPS — duplication, not discoverability.`);
  });
});

test("group order is what was last decided", () => {
  // Not a style preference: this order was argued twice. If it changes, that
  // should be a decision someone makes, not something a refactor does.
  assert.deepEqual(groupTitles.slice(0, 2), ["PLAY & PARTICIPATE", "LEARN & CONNECT"],
    "Group order changed. 2026-08-11: the owner put PLAY & PARTICIPATE first, reversing " +
    "the 2026-07-28 orientation-first order, and renamed START HERE -> LEARN & CONNECT " +
    "because it was no longer where anyone starts. Change it deliberately or not at all.");
  assert.ok(groupTitles.indexOf("THIRD-PARTY LINKS") < groupTitles.indexOf("BEYOND WINLEW"),
    "THIRD-PARTY LINKS should sit above BEYOND WINLEW.");
});

test("Contact comes before Who We Are", () => {
  // Owner request 2026-08-11: someone looking for a way to reach the project is
  // trying to do something; someone reading Who We Are is browsing.
  const contact = navGroupsBlock.indexOf("path: '/contact/'");
  const who = navGroupsBlock.indexOf("path: '/who-we-are/'");
  assert.ok(contact !== -1 && who !== -1, "Contact or Who We Are is missing from the nav");
  assert.ok(contact < who, "Who We Are moved back above Contact.");
});
