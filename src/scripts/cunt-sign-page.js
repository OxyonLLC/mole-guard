#!/usr/bin/env node
// Serves tools/sign-challenge.html on localhost so a browser wallet extension
// will inject into it. `npm run cunt:sign-page`
//
// It lives in tools/ and is served ONLY by this script, deliberately NOT from
// src/public/ — a page that asks a wallet to sign an arbitrary message has no
// business being reachable on winlew.co. A test asserts it stays out.
//
// Binds 127.0.0.1 only, serves exactly one file, and reads nothing else off
// disk. WSL forwards localhost, so a browser on Windows reaches a server
// started here.

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PAGE = resolve(REPO, "tools/sign-challenge.html");

// PORT 0 = let the OS pick a free one, and print whatever it gave us.
//
// This was originally a fixed 8787, which is the WinLEW SITE's port
// (src/mole/config.js defaults PORT to 8787, and .env sets it). Visiting
// localhost:8787 with the site running serves the site — which looks exactly
// like this tool having been bolted onto winlew.co. It had not been, but a
// number that makes a person doubt that is not a number worth defending.
//
// An ephemeral port cannot collide with the site, the watchdog (8790), the XL1
// faucet (8791), the dashboard (8792), or a local validator (8899).
// SIGN_PAGE_PORT overrides if a fixed port is ever wanted; PORT is deliberately
// NOT read, because in this repo PORT means the website.
const port = Number(process.env.SIGN_PAGE_PORT || 0);

const server = createServer((req, res) => {
  if (req.method !== "GET") { res.writeHead(405).end(); return; }
  // One file, no path handling, so there is no traversal surface at all.
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "x-robots-tag": "noindex, nofollow",
  });
  res.end(readFileSync(PAGE));
});

server.listen(port, "127.0.0.1", () => {
  const actual = server.address().port;
  console.log(`
  Signer proof-of-possession page

    http://localhost:${actual}

  Open that in the browser where your wallet extension lives. With a Ledger,
  attach it and open the Solana app first.

  This is NOT the WinLEW site. It is a throwaway process serving one file from
  tools/, and it stops when you press Ctrl-C. The site lives on its own port
  and does not serve this page — tools/ is outside src/public/ entirely.

  Local only: bound to 127.0.0.1, no network calls, no third-party code.
`);
});
