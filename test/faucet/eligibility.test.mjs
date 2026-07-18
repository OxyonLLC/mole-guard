process.env.MONGO_ENABLED = 'false';
process.env.MONGO_URI = '';

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWalletAddress, checkEligibility, ELIGIBILITY_REASONS } from '../../src/faucet/eligibility.js';

// No claimStore cleanup here on purpose: checkEligibility() only calls
// claimStore's getStatusForUser/getStatusForWallet, both pure reads (no lock
// acquisition, no write — see fileGetStatusForKey in claimStore.js) — this
// file never creates or touches src/faucet/data/claims_v3.json. It used to
// carry a defensive `after()` that unlinked FILE_STORE_PATH/FILE_LOCK_PATH
// "just in case"; that was actually harmful, not just redundant — node --test
// runs test files concurrently by default, and that cleanup raced the real
// writers (test/faucet/claimStore.test.mjs) over the same shared,
// non-configurable path, intermittently throwing ENOENT when this file's
// unlink lost the race against theirs. Only files that actually call
// reserveClaim()/migrateLegacyV2IfNeeded() should touch those paths at all.
const REQUIRED_ENV = {
  WINLEW_MINT: 'DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump',
  DRIP_AMOUNT: '1000',
  BOT_KEYPAIR_PATH: './bot-keypair.json', // never read in this test — only its presence (non-empty) is checked
};
for (const [k, v] of Object.entries(REQUIRED_ENV)) {
  if (!process.env[k]) process.env[k] = v;
}

describe('eligibility: normalizeWalletAddress', () => {
  test('accepts a valid base58 address and returns it unchanged (never lowercased)', () => {
    const addr = 'DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump';
    assert.equal(normalizeWalletAddress(addr), addr);
  });
  test('rejects a malformed address', () => {
    assert.throws(() => normalizeWalletAddress('not-a-real-wallet!!!'), /wallet_not_base58/);
  });
  test('rejects an empty address', () => {
    assert.throws(() => normalizeWalletAddress(''), /wallet_empty/);
  });
});

describe('eligibility: checkEligibility branches that need no network access', () => {
  test('FAUCET_DISABLED short-circuits to not_enabled before touching wallet resolution', async () => {
    process.env.FAUCET_DISABLED = 'true';
    try {
      const result = await checkEligibility({ discordUserId: 'anyUser' });
      assert.equal(result.eligible, false);
      assert.equal(result.reason, ELIGIBILITY_REASONS.NOT_ENABLED);
    } finally {
      delete process.env.FAUCET_DISABLED;
    }
  });

  test('a Discord user with no linked faucet wallet gets no_wallet', async () => {
    const result = await checkEligibility({ discordUserId: '__definitely_unlinked_test_user__' });
    assert.equal(result.eligible, false);
    assert.equal(result.reason, ELIGIBILITY_REASONS.NO_WALLET);
  });

  test('an explicit but malformed wallet override is rejected as invalid_wallet', async () => {
    const result = await checkEligibility({ discordUserId: 'anyUser', wallet: 'garbage' });
    assert.equal(result.eligible, false);
    assert.equal(result.reason, ELIGIBILITY_REASONS.INVALID_WALLET);
  });
});
