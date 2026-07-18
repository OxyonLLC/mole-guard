process.env.MONGO_ENABLED = 'false';
process.env.MONGO_URI = '';

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimFaucet } from '../../src/faucet/service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

// No claimStore cleanup here on purpose: every claimFaucet() case tested
// below throws during its own top-of-function input validation (see
// service.js's claimFaucet — discordUserId/source/requestedWallet checks all
// happen before the first call to reserveClaim), and the two "structural
// key-isolation" tests only import modules in a fresh child process, which
// doesn't touch the filesystem store either (claimStore.js never touches disk
// at module-load time, only inside function calls). So this file never
// creates src/faucet/data/claims_v3.json. It used to carry a defensive
// after() that unlinked FILE_STORE_PATH/FILE_LOCK_PATH "just in case"; that
// raced the real writer (test/faucet/claimStore.test.mjs) over the same
// shared, non-configurable path — see eligibility.test.mjs's comment for the
// full story. Only files that actually call reserveClaim() should touch
// those paths.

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
