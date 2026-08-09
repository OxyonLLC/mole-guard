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
const port = Number(process.env.PORT || 8787);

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
  console.log(`
  Signer proof-of-possession page

    http://localhost:${port}

  Open that in the browser where your wallet extension lives. With a Ledger,
  attach it and open the Solana app first.

  Local only: bound to 127.0.0.1, no network calls, no third-party code.
  Ctrl-C to stop.
`);
});
