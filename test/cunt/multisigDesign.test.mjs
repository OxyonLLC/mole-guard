// Multisig design (§18). The design is sound; the ways it gets quietly ruined
// are all small edits, so those are what get asserted.
//
// The specific risk here is a claim, not a bug. A 2-of-3 where one person holds
// every key protects against key loss and device compromise — genuinely useful
// — but NOT against that person. Publishing it as "distributed control" would
// be the manufactured decentralisation §43 forbids, and it is an easy sentence
// to write by accident.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createInitializeMultisigInstruction, decodeInitializeMultisigInstruction, MULTISIG_SIZE, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const manifest = JSON.parse(readFileSync(resolve(repoRoot, "cunt-project.json"), "utf8"));
const prose = (t) => t.replace(/[*`_]/g, "").replace(/\s+/g, " ");
const doc = prose(readFileSync(resolve(repoRoot, "docs/cunt/CUNT-MULTISIG-DESIGN.md"), "utf8"));
const ms = manifest.multisig;

test("a 2-of-3 SPL multisig is expressible, and the threshold encodes correctly", () => {
  // Offline proof — no funds, no network. If SPL Token ever changes this, the
  // design's foundation moves and we should find out from a test.
  const account = Keypair.generate().publicKey;
  const signers = [Keypair.generate().publicKey, Keypair.generate().publicKey, Keypair.generate().publicKey];
  const ix = createInitializeMultisigInstruction(account, signers, 2);
  assert.ok(ix.programId.equals(TOKEN_PROGRAM_ID), "must be native SPL Token, not an external program");
  const decoded = decodeInitializeMultisigInstruction({ ...ix, programId: TOKEN_PROGRAM_ID });
  assert.equal(decoded.data.m, 2, "threshold must encode as 2");
  assert.equal(decoded.keys.signers.length, 3);
  assert.equal(MULTISIG_SIZE, ms.token_authorities.account_bytes, "manifest records the real account size");
});

test("2-of-2 is never the recommendation", () => {
  // A 2-of-2 has no recovery: lose either key and the treasury is frozen
  // forever. That is a worse failure than the one being defended against.
  assert.equal(ms.threshold, "2-of-3");
  assert.match(doc, /2-of-2 has no recovery/i, "the doc must say why 2-of-2 is rejected");
});

test("no signer key may live on the serving machine or reuse a system wallet", () => {
  // The original proposal was "we could use the system wallets". Those keys sit
  // on the machine running the bots, so reusing one gives an attacker who
  // compromises it two signatures — a 2-of-3 becomes a 1-of-1.
  assert.ok(ms.$hard_rule, "the hard rule must be recorded in the manifest");
  assert.match(ms.$hard_rule, /serving machine/i);
  assert.match(ms.$hard_rule, /system\/automation wallet|system wallet/i);
  assert.match(doc, /must not live on the serving machine/i);
  for (const s of ms.signers) {
    assert.ok(s.storage, `signer ${s.id} must record where its key lives`);
    assert.ok(
      !/serving machine|same machine/i.test(s.storage),
      `signer ${s.id} is stored on the serving machine`
    );
  }
});

test("the key-security vs governance distinction is recorded, not blurred", () => {
  // The whole point. If this disappears, the project can accidentally claim
  // distributed control it does not have.
  assert.ok(ms.$disclosure_requirement, "the disclosure requirement must be in the manifest");
  assert.match(ms.$disclosure_requirement, /not against the owner/i);
  assert.match(doc, /N keys, one human, one decision/i, "the doc must state the limitation plainly");
  assert.match(doc, /key-security multisig/i);
});

test("enforcement claims are backed by a recorded proof", () => {
  // This originally asserted enforcement_proven === false, and it FAILED the
  // moment the proof was actually run — which is the test working, not
  // breaking. What matters is not the value but that the value and its
  // evidence agree, and that proving the MECHANISM is never mistaken for
  // having configured our own multisig.
  if (ms.enforcement_proven) {
    assert.match(
      ms.$enforcement_note,
      /MissingRequiredSignature/,
      "a proof must record WHY the M-1 attempt was rejected — a generic failure proves nothing"
    );
    assert.match(ms.$enforcement_note, /WHAT IS NOT PROVEN/i, "it must state the limits of the proof");
    assert.ok(ms.$proof_environment, "record where it was proven — local validator and devnet are not the same claim");
  } else {
    assert.match(ms.$enforcement_note, /faucet|429|403|not yet/i, "record WHY it is unproven, not just that it is");
  }

  // Either way, the gate item cannot be done while our own multisig does not
  // exist on any network. Proving SPL Token enforces is not the same as having
  // three real keys on three devices.
  const gate = manifest.mainnet_gate.items.find((i) => i.id === "multisig_tested");
  assert.notEqual(gate.status, "done", "no multisig has been created with real keys");
  if (ms.enforcement_proven) {
    assert.equal(gate.status, "partial", "mechanism proven but not configured — that is 'partial'");
  }
});

test("token authorities and general-purpose needs are kept separate", () => {
  // SPL native multisig only authorises SPL Token instructions. It cannot
  // approve a program upgrade or manage an LP position. Conflating the two
  // would leave the most powerful authority — upgrade — silently uncovered.
  assert.equal(ms.general_purpose.verified, false, "no general-purpose multisig has been reviewed");
  assert.ok(
    ms.general_purpose.covers.includes("program upgrade authority"),
    "upgrade authority must be assigned to the general-purpose multisig, not the SPL one"
  );
  assert.ok(
    !ms.token_authorities.covers.includes("program upgrade authority"),
    "SPL native multisig cannot authorise a program upgrade"
  );
});
