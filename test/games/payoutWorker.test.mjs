// Regression test for the 2026-07-18 fix: runPayoutBatch() previously never
// synced storage.js's managed-JSON cache from Mongo (initMoleStorage() was
// only ever called by the main `mole` service, src/index.js), so this
// standalone worker process's wallet-link lookups always fell through to a
// local file THIS process never populated — resolveWallet() returned null
// for every user, every claim got skipped as "no_wallet", and the nightly
// summary always read "No eligible winnings" regardless of real pending
// balances. Confirmed live against production Mongo before fixing: 39 real
// unpaid claims and 7 real linked wallets existed the whole time.
//
// This test reproduces the exact failure shape: wallet-link and reward-
// history data written directly to disk (simulating data another process
// wrote previously), with THIS process's storage.js cache never separately
// warmed — proving runPayoutBatch() bootstraps it itself, without the
// caller needing to know to call initMoleStorage() first.
import "dotenv/config";

process.env.MONGO_ENABLED = "false";
delete process.env.MONGO_URI;

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "game-payout-test-"));
process.env.DATA_DIR = scratchDir;
process.env.GAME_PAYOUTS_DRY_RUN = "true"; // never send a real transaction in a test
process.env.GAME_PAYOUT_MIN = "100";
process.env.WINLEW_MINT = "DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump";

const PAYABLE_USER = "999888777";
const PAYABLE_WALLET = "FakeWa11etAddressForTestingOnly1111111111";
const NO_WALLET_USER = "111222333";
const DUST_USER = "444555666";
const DUST_WALLET = "FakeWa11etAddressForTestingOnly2222222222";

// Simplest legacy shape (a plain string value) — normalizeLinkedWalletRecord
// in src/mole/walletLink.js upgrades this to a full { wallets: { verified:
// {...} } } record on read, so this alone is enough to prove resolution.
fs.writeFileSync(
  path.join(scratchDir, "linked_wallets.json"),
  JSON.stringify({ [PAYABLE_USER]: PAYABLE_WALLET, [DUST_USER]: DUST_WALLET }),
);

function claimRow(discordUserId, roundKey, payout) {
  return {
    discordUserId, app: "mole", game: "diglew", roundKey,
    roundLabel: "Test round", baseReward: payout, multiplier: 1, payout,
    wallet: null, meta: {}, claimedAt: new Date().toISOString(), paid: false,
  };
}
fs.writeFileSync(
  path.join(scratchDir, "game_reward_history.json"),
  JSON.stringify([
    claimRow(PAYABLE_USER, "round-1", 6169.03), // above min, has a wallet — must be paid
    claimRow(NO_WALLET_USER, "round-2", 500), // above min, NO linked wallet — must skip
    claimRow(DUST_USER, "round-3", 5), // below GAME_PAYOUT_MIN=100 — must skip
  ]),
);

const { runPayoutBatch } = await import("../../src/games/payout-worker.js");

describe("runPayoutBatch — storage bootstrap regression (fixed 2026-07-18)", () => {
  test("resolves a real linked wallet for a payable claim without the caller separately calling initMoleStorage()", async () => {
    const result = await runPayoutBatch();
    assert.equal(result.dryRun, true);
    assert.equal(result.plan.userCount, 1, "exactly the one payable user should be planned — not 0, which was the bug");

    const entry = result.plan.entries[0];
    assert.equal(entry.discordUserId, PAYABLE_USER);
    assert.equal(entry.wallet, PAYABLE_WALLET);
    assert.equal(entry.amount, 6169.03);
  });

  test("a user with no linked wallet is skipped with reason no_wallet, not silently dropped", async () => {
    const result = await runPayoutBatch();
    const skip = result.plan.skipped.find((s) => s.discordUserId === NO_WALLET_USER);
    assert.ok(skip, "the no-wallet user should appear in skipped, not vanish");
    assert.equal(skip.reason, "no_wallet");
  });

  test("a below-minimum claim is skipped with reason below_min, carried forward", async () => {
    const result = await runPayoutBatch();
    const skip = result.plan.skipped.find((s) => s.discordUserId === DUST_USER);
    assert.ok(skip, "the dust claim should appear in skipped");
    assert.equal(skip.reason, "below_min");
  });
});
