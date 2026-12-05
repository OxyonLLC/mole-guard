// Evaluating a HODL week AS OF its published boundary (src/mole/hodlHistorical.js and hodl-pay/hodl-preview --week).
// Offline: the RPC is a stub; nothing touches the network.
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { weekBoundaryMs, makeBalanceAtReader, jsonRpc, historyRpcUrl } from "../../src/mole/hodlHistorical.js";

const E1 = { id: "E1", startMs: Date.parse("2026-11-17T07:00:00Z"), endMs: Date.parse("2027-02-16T07:00:00Z") };
const MINT = "MintMintMintMintMintMintMintMintMintMint111";
const OWNER = "Owner1111111111111111111111111111111111111";
const ATA = "Ata11111111111111111111111111111111111111111";
const T = Date.parse("2026-11-24T07:00:00Z");
const sec = (iso) => Date.parse(iso) / 1000;

function stubRpc({ accounts = [ATA], sigs = {}, txs = {} } = {}) {
  const calls = [];
  const rpc = async (method, params) => {
    calls.push(method);
    if (method === "getTokenAccountsByOwner") return { value: accounts.map((pubkey) => ({ pubkey })) };
    if (method === "getSignaturesForAddress") return sigs[params[0]] ?? [];
    if (method === "getTransaction") return txs[params[0]];
    throw new Error(`unexpected ${method}`);
  };
  return { rpc, calls };
}
const tx = (ata, amount) => ({ transaction: { message: { accountKeys: ["Payer", ata] } }, meta: { postTokenBalances: [{ accountIndex: 1, mint: MINT, uiTokenAmount: { amount: String(amount), decimals: 6 } }] } });

describe("week boundaries follow the published schedule", () => {
  test("week N = epoch start + (N-1) weeks (Tue 00:00 America/Denver = 07:00 UTC for E1)", () => {
    assert.equal(new Date(weekBoundaryMs(E1, 1)).toISOString(), "2026-11-17T07:00:00.000Z");
    assert.equal(new Date(weekBoundaryMs(E1, 2)).toISOString(), "2026-11-24T07:00:00.000Z");
    assert.equal(new Date(weekBoundaryMs(E1, 3)).toISOString(), "2026-12-01T07:00:00.000Z");
    assert.equal(new Date(weekBoundaryMs(E1, 13)).toISOString(), "2027-02-09T07:00:00.000Z");
  });
  test("invalid weeks and weeks past the epoch are refused", () => {
    assert.throws(() => weekBoundaryMs(E1, 0));
    assert.throws(() => weekBoundaryMs(E1, 1.5));
    assert.throws(() => weekBoundaryMs(E1, 14), /past the end/);
  });
});

describe("balance as of the boundary comes from chain history, not today's balance", () => {
  test("the last successful transaction at or before T sets the balance; later ones are ignored", async () => {
    const { rpc } = stubRpc({
      sigs: { [ATA]: [
        { signature: "after", blockTime: sec("2026-11-25T00:00:00Z") },
        { signature: "failedBefore", blockTime: sec("2026-11-23T00:00:00Z"), err: { x: 1 } },
        { signature: "before", blockTime: sec("2026-11-22T00:00:00Z") },
      ] },
      txs: { before: tx(ATA, 1_264_619_416_704), after: tx(ATA, 999) },
    });
    const b = await makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER);
    assert.equal(b.units, "1264619416704"); assert.equal(b.decimals, 6);
    assert.equal(b.evidence[0].signature, "before");
  });
  test("a transaction exactly at T counts (at or before)", async () => {
    const { rpc } = stubRpc({ sigs: { [ATA]: [{ signature: "atT", blockTime: T / 1000 }] }, txs: { atT: tx(ATA, 5) } });
    assert.equal((await makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER)).units, "5");
  });
  test("no transaction before T means zero, recorded as evidence", async () => {
    const { rpc } = stubRpc({ sigs: { [ATA]: [{ signature: "later", blockTime: sec("2026-12-01T00:00:00Z") }] } });
    const b = await makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER);
    assert.equal(b.units, "0"); assert.match(b.evidence[0].at, /no successful transaction/);
  });
  test("several token accounts are summed", async () => {
    const A2 = "Ata22222222222222222222222222222222222222222";
    const { rpc } = stubRpc({ accounts: [ATA, A2],
      sigs: { [ATA]: [{ signature: "s1", blockTime: sec("2026-11-20T00:00:00Z") }], [A2]: [{ signature: "s2", blockTime: sec("2026-11-21T00:00:00Z") }] },
      txs: { s1: tx(ATA, 100), s2: tx(A2, 250) } });
    assert.equal((await makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER)).units, "350");
  });
  test("history older than the first page is followed", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ signature: `new${i}`, blockTime: sec("2026-11-30T00:00:00Z") }));
    let n = 0;
    const rpc = async (method, params) => {
      if (method === "getTokenAccountsByOwner") return { value: [{ pubkey: ATA }] };
      if (method === "getSignaturesForAddress") { n += 1; return params[1].before ? [{ signature: "old", blockTime: sec("2026-11-10T00:00:00Z") }] : page1; }
      if (method === "getTransaction") return tx(ATA, 42);
    };
    const b = await makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER);
    assert.equal(b.units, "42"); assert.equal(n, 2);
  });
  test("a missing post-balance is an error, never a silent zero", async () => {
    const { rpc } = stubRpc({ sigs: { [ATA]: [{ signature: "s", blockTime: sec("2026-11-20T00:00:00Z") }] }, txs: { s: { transaction: { message: { accountKeys: [ATA] } }, meta: { postTokenBalances: [] } } } });
    await assert.rejects(makeBalanceAtReader({ rpc, mint: MINT, atMs: T })(OWNER), /no post-balance/);
  });
});

describe("the history RPC can only read", () => {
  test("send and simulate methods are refused before any request", async () => {
    let fetched = false;
    const call = jsonRpc("http://127.0.0.1:1", { fetchImpl: async () => { fetched = true; throw new Error("no"); }, retries: 0 });
    await assert.rejects(call("sendTransaction", []), /not a read method/);
    await assert.rejects(call("simulateTransaction", []), /not a read method/);
    await assert.rejects(call("requestAirdrop", []), /not a read method/);
    assert.equal(fetched, false);
  });
  test("the history endpoint defaults to Solana's public RPC and is overridable", () => {
    assert.equal(historyRpcUrl({}), "https://api.mainnet-beta.solana.com");
    assert.equal(historyRpcUrl({ HODL_HISTORY_RPC_URL: "https://example.test/rpc" }), "https://example.test/rpc");
  });
});

describe("hodl-pay and hodl-preview use the boundary for every input when --week is given", () => {
  const pay = readFileSync(new URL("../../src/scripts/hodl-pay.js", import.meta.url), "utf8");
  const preview = readFileSync(new URL("../../src/scripts/hodl-preview.js", import.meta.url), "utf8");
  for (const [name, src] of [["hodl-pay", pay], ["hodl-preview", preview]]) {
    test(`${name}: verification, balances, active days and snapshot time all use the boundary`, () => {
      assert.match(src, /nowSec: Math\.floor\(boundaryMs \/ 1000\)/);
      assert.match(src, /makeBalanceAtReader\(\{ rpc: jsonRpc\(historyRpcUrl\(\)\), mint, atMs: boundaryMs \}\)/);
      assert.match(src, /makeLiveActiveDaysReader\(boundaryMs === null \? \{\} : \{ snapshotAtMs: boundaryMs \}\)/);
      assert.match(src, /takenAtMs: boundaryMs/);
    });
  }
  test("hodl-pay refuses a future week and still saves only on --apply", () => {
    assert.match(pay, /if \(asOfWeek > currentWeek\)/);
    const saves = [...pay.matchAll(/hodl\.saveSnapshot\(/g)];
    assert.equal(saves.length, 1);
    assert.ok(pay.lastIndexOf("if (apply) {", saves[0].index) > 0);
  });
});
