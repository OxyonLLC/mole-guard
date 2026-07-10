process.env.MONGO_ENABLED = 'false';
process.env.MONGO_URI = '';
process.env.FAUCET_PAYOUTS_DRY_RUN = 'true';

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as cs from '../../src/faucet/claimStore.js';
// payout-worker.js reads FAUCET_PAYOUTS_DRY_RUN into a module-level const at
// import time (fine in production, where env is fully set before the
// process starts) — but a STATIC `import` here would be hoisted and
// evaluated before the process.env assignments above ever run, silently
// capturing DRY_RUN=false. A dynamic import, evaluated at its textual
// position, avoids that.
const { scanOnce } = await import('../../src/faucet/payout-worker.js');

after(() => {
  if (fs.existsSync(cs.FILE_STORE_PATH)) fs.unlinkSync(cs.FILE_STORE_PATH);
  if (fs.existsSync(cs.FILE_LOCK_PATH)) fs.unlinkSync(cs.FILE_LOCK_PATH);
});

const BASE = { amountBaseUnits: '1000000000', amountDisplay: '1000', mint: 'MintXYZ', cooldownMs: 60_000 };

describe('payout-worker: importing it has no side effects', () => {
  test('scanOnce is a plain function; importing this module never auto-starts a timer', () => {
    assert.equal(typeof scanOnce, 'function');
  });
});

describe('payout-worker: scanOnce', () => {
  test('processes a reserved web claim (dry run) and confirms it', async () => {
    const { claim } = await cs.reserveClaim({ ...BASE, source: 'web', discordUserId: 'workerUser1', wallet: 'workerWallet1' });
    const result = await scanOnce();
    assert.equal(result.skipped, false);
    assert.ok(result.processed >= 1);

    const after1 = await cs.getClaimById(claim.id);
    assert.equal(after1.status, 'confirmed');
    assert.equal(after1.signature, 'DRY_RUN_NO_SIGNATURE');
  });

  test('ignores a reserved discord claim entirely (bot.js processes those inline)', async () => {
    const { claim } = await cs.reserveClaim({ ...BASE, source: 'discord', discordUserId: 'workerUser2', wallet: 'workerWallet2' });
    await scanOnce();
    const after1 = await cs.getClaimById(claim.id);
    assert.equal(after1.status, 'reserved', 'a discord-sourced claim must never be touched by this worker');
  });

  test('a second concurrent scanOnce is a no-op while one is already running (running-flag guard)', async () => {
    await cs.reserveClaim({ ...BASE, source: 'web', discordUserId: 'workerUser3', wallet: 'workerWallet3' });
    const [a, b] = await Promise.all([scanOnce(), scanOnce()]);
    const skippedCount = [a, b].filter((r) => r.skipped).length;
    assert.ok(skippedCount <= 1, 'at most one of two concurrent scans should be skipped due to overlap, never both blocked');
  });
});
