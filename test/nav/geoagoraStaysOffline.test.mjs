// GeoAgora is offline (Founder authorization 2026-12-23). On 2026-12-24 the live folder was replaced by
// a maintenance notice and its two proxies to the marketplace API were taken out of use. This repository
// still held the old files, so an ordinary upload would have switched them on again. These tests stop that.
//
// The live host also has a folder named GeoAgora (capital letters) with a redirect to /geoagora/. Windows
// cannot hold both names in one checkout, so that folder is not in this repository.
//
// To bring GeoAgora back, change this file in the same pull request, with the Founder's decision in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dir = resolve(root, "src/public/geoagora");
const files = readdirSync(dir, { recursive: true }).map((f) => String(f).replaceAll("\\", "/"));

test("no server-side code or proxy is in the GeoAgora folder", () => {
  assert.deepEqual(files.filter((f) => /\.(php\d?|phtml|phar|cgi)([._]|$)/i.test(f) || /proxy/i.test(f)), []);
  assert.equal(existsSync(resolve(root, "shared-host/geoagora")), false, "the proxy template must stay removed");
});

test("one .htaccess, and it sends every address to the notice", () => {
  assert.deepEqual(files.filter((f) => /(^|\/)\.ht/i.test(f)), [".htaccess"]);
  const rules = readFileSync(resolve(dir, ".htaccess"), "utf8").split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  assert.deepEqual(rules, [
    "RewriteEngine On",
    "RewriteBase /geoagora/",
    "RewriteRule ^(index\\.html|favicon\\.ico)$ - [L]",
    "RewriteRule ^ index.html [L]",
  ]);
});

test("the page is a plain notice: no scripts, forms or calls", () => {
  const html = readFileSync(resolve(dir, "index.html"), "utf8");
  assert.match(html, /GeoAgora is offline for maintenance/);
  assert.doesNotMatch(html, /<script|<form|<iframe|http-equiv="refresh"|\son\w+=|javascript:/i);
});
