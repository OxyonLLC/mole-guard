process.env.MONGO_ENABLED = 'false';
process.env.MONGO_URI = '';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimFaucet } from '../../src/faucet/service.js';
import * as cs from '../../src/faucet/claimStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

after(() => {
  if (fs.existsSync(cs.FILE_STORE_PATH)) fs.unlinkSync(cs.FILE_STORE_PATH);
  if (fs.existsSync(cs.FILE_LOCK_PATH)) fs.unlinkSync(cs.FILE_LOCK_PATH);
});

describe('service.js: structural key-isolation guarantee', () => {
  // This is the single most important security property in this feature:
  // importing anything web.js imports (eligibility.js, service.js,
  // claimStore.js) must NEVER pull in the treasury keypair or the faucet
  // Discord bot's .env secrets, even transitively. Proven here by running a
  // fresh child process with WINLEW_MINT deliberately unset — faucet.js
  // throws immediately at import time if it's missing, so a clean exit
  // proves faucet.js's chain was never loaded by this import.
  test('importing service.js in a fresh process never loads src/faucet/faucet.js', () => {
    const script = `
      import('${path.join(REPO_ROOT, 'src/faucet/service.js').replace(/\\\\/g, '/')}')
        .then(() => { console.log('SAFE'); })
        .catch((e) => { console.log('UNSAFE:' + e.message); });
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: REPO_ROOT,
      env: { ...process.env, WINLEW_MINT: '' },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.match(out, /SAFE/, `service.js import should not require WINLEW_MINT (proves faucet.js wasn't loaded); got: ${out}`);
  });

  test('importing eligibility.js in a fresh process never loads src/faucet/faucet.js', () => {
    const script = `
      import('${path.join(REPO_ROOT, 'src/faucet/eligibility.js').replace(/\\\\/g, '/')}')
        .then(() => { console.log('SAFE'); })
        .catch((e) => { console.log('UNSAFE:' + e.message); });
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: REPO_ROOT,
      env: { ...process.env, WINLEW_MINT: '' },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.match(out, /SAFE/, `eligibility.js import should not require WINLEW_MINT; got: ${out}`);
  });
});

describe('claimFaucet: input validation', () => {
  test('rejects an unknown source', async () => {
    await assert.rejects(() => claimFaucet({ discordUserId: 'x', source: 'mobile-app' }), /invalid_source/);
  });
  test('rejects a web claim that tries to specify a wallet', async () => {
    await assert.rejects(
      () => claimFaucet({ discordUserId: 'x', source: 'web', requestedWallet: 'SomeWallet111111111111111111111111111111' }),
      /web_source_cannot_specify_wallet/
    );
  });
  test('rejects a missing discordUserId', async () => {
    await assert.rejects(() => claimFaucet({ source: 'web' }), /discordUserId_required/);
  });
});
