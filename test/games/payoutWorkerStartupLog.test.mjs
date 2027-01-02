// The real worker, started as a service in dry-run mode: its start line names the
// provider's host and never the key. The key is made up at run time.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

test("game payout worker start line shows the RPC host, not its key", { timeout: 60000 }, async (t) => {
  const key = randomBytes(18).toString("hex"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "payout-start-"));
  const child = spawn(process.execPath, [fileURLToPath(new URL("../../src/games/payout-worker.js", import.meta.url))], { cwd: dir,
    env: { ...process.env, NODE_OPTIONS: "", DATA_DIR: dir, MONGO_ENABLED: "false", MONGO_URI: "", GAME_PAYOUTS_DRY_RUN: "true", GAME_PAYOUT_RUN_NOW: "false",
      GAME_PAYOUT_CRON: "0 0 0 1 1 *", GAME_PAYOUT_LOG_WEBHOOK_URL: "", GAME_PAYOUT_RPC_URL: `https://solana-mainnet.g.alchemy.com/v2/${key}`,
      WINLEW_MINT: "So11111111111111111111111111111111111111112" } });
  t.after(() => { child.kill("SIGKILL"); fs.rmSync(dir, { recursive: true, force: true }); });
  let output = "";
  const started = await new Promise((resolve) => {
    const read = (chunk) => { output += chunk; if (/\[game-payout\] scheduled .*\n/.test(output)) resolve(true); };
    child.stdout.on("data", read); child.stderr.on("data", read); child.on("exit", () => resolve(false));
  });
  assert.ok(!output.includes(key), "the key is in the output");
  assert.ok(started, `worker did not start: ${output.slice(-600)}`);
  assert.match(output, /mode=DRY RUN .*rpc=solana-mainnet\.g\.alchemy\.com/);
});
