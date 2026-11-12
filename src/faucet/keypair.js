// Loads the treasury keypair — LAZILY, only when loadTreasuryKeypair() is
// actually called, never as an import-time side effect. This is what keeps
// key material out of the web process: src/mole/web.js never imports this
// file, and nothing it transitively imports (service.js, eligibility.js,
// claimStore.js) calls the function below. Only src/faucet/bot.js and
// src/faucet/payout-worker.js do — both are Discord-only/worker processes
// that never expose an HTTP surface to the public.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@solana/web3.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveRuntimePath(targetPath) {
  if (!targetPath) return targetPath;
  if (path.isAbsolute(targetPath)) return targetPath;
  const candidates = [
    path.resolve(process.cwd(), targetPath),
    path.resolve(__dirname, targetPath),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

let cachedKeypair = null;

/** Same resolution/parsing behavior as bot.js's original loadKeypair(). */
export function loadTreasuryKeypair(keypairPath) {
  if (cachedKeypair) return cachedKeypair;
  const resolvedPath = resolveRuntimePath(keypairPath);
  const bytes = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  cachedKeypair = Keypair.fromSecretKey(Uint8Array.from(bytes));
  return cachedKeypair;
}
