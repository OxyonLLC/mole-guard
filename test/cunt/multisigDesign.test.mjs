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
// Strip blockquote markers BEFORE collapsing whitespace: a hard-wrapped `>`
// quote otherwise leaves a stray "> " in the middle of a sentence, and the
// match fails on formatting rather than content.
const prose = (t) => t.replace(/^[ \t]*>[ \t]?/gm, "").replace(/[*`_]/g, "").replace(/\s+/g, " ");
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

test("the key count stays derived from the authority matrix, not from intuition", () => {
  // The instinct is one wallet per role, which would be 18. PDAs and revocation
  // delete most of the list; if this number ever drifts upward, something has
  // been added that should have been a PDA or revoked.
  const inv = ms.key_inventory;
  assert.equal(inv.secrets_held_forever, 4);
  assert.equal(inv.secrets.length, 4);
  assert.equal(inv.discarded_after_initialization.length, 3);

  const rows = manifest.authority_matrix.rows || manifest.authority_matrix;
  const futures = rows.map((r) => r.future);
  assert.equal(futures.filter((f) => f === "NOBODY").length, 4);
  assert.equal(futures.filter((f) => f === "PROGRAM_PDA").length, 4);
  // Every MULTISIG row is served by the SAME 2-of-3 — that is why 7 rows cost 3 keys.
  assert.ok(futures.filter((f) => f === "MULTISIG").length >= 7);
  assert.match(inv.$same_signers_both_multisigs, /3 phrases, not 6/i);
});

test("the one-seed shortcut is written down as forbidden", () => {
  // Deriving 3 signers from 1 phrase at different paths produces addresses that
  // look unrelated on-chain. That is what makes it feel safe, and it is a 1-of-1.
  assert.match(ms.key_inventory.$one_seed_warning, /NEVER derive/i);
  assert.match(ms.key_inventory.$one_seed_warning, /single seed phrase/i);
  assert.match(ms.key_inventory.$generation_rule, /generated ON the device/i);
  assert.match(ms.key_inventory.$winlew_keys_excluded, /No WinLEW key/i);
});

test("the vanity suffix is recorded as a mnemonic, never as authentication", () => {
  // 58^4 = 11,316,496 keys ≈ 45 seconds. Publishing "ends in CUNT = official"
  // would build a phishing kit and price it at under a minute.
  const n = manifest.naming;
  assert.match(n.$vanity_is_not_authentication, /44\.7 seconds|45 seconds/);
  assert.match(n.$vanity_is_not_authentication, /phishing kit/i);
  assert.match(n.$vanity_is_not_authentication, /mnemonic/i);
  // A domain is weaker than an address, not stronger — it can be re-pointed.
  assert.match(n.$mutability_caveat, /re-pointed|repointed/i);
  assert.match(n.$rule, /Domains are LABELS, not wallets/i);
  assert.match(n.$multisig_is_not_a_wallet, /NO private key/i);
});

test("the burn needs no address and no key", () => {
  assert.equal(manifest.burn.burn_address_required, false);
  assert.equal(manifest.burn.keys_required, 0);
  assert.match(manifest.burn.mechanism, /spl_token::burn/);
  assert.match(manifest.burn.$why_no_burn_wallet, /still part of total supply/i);
  // Recording a mechanism must never read as a scheduled commitment (§52).
  assert.match(manifest.burn.$not_yet_scheduled, /No burn amount, schedule or commitment exists/i);
});

test("the community vanity address is custodied so its key stops mattering", () => {
  const c = manifest.vanity_targets.community;
  assert.equal(c.custody, "MULTISIG_OWNED_TOKEN_ACCOUNT");
  assert.notEqual(c.custody, "SINGLE_KEY", "single-key custody of a ground vanity key was the MEDIUM finding");
  assert.equal(c.role_finalized, true);
  // The finding is closed by evidence, not by assertion.
  assert.match(c.$custody_resolution, /owner does not match/, "record WHY the vanity key cannot spend");
  assert.match(c.$custody_resolution, /MissingRequiredSignature/);
  // And the tradeoffs must survive alongside the decision.
  assert.ok(c.$caveats.some((x) => /MINT-SPECIFIC/i.test(x)), "a token account holds one mint only");
  assert.ok(c.$caveats.some((x) => /NOT an ATA/i.test(x)));
});

test("the ceremony runbook forbids generating the keys anywhere but the devices", () => {
  const ceremony = prose(readFileSync(resolve(repoRoot, "docs/cunt/CUNT-KEY-CEREMONY.md"), "utf8"));
  assert.match(ceremony, /Never all on one machine, even temporarily/i);
  assert.match(ceremony, /nobody generates these for you/i);
  assert.match(ceremony, /blast radius, not a room/i);
  // The asymmetry that makes the matrix worth running at all.
  assert.match(ceremony, /Every backup you add makes loss less likely and theft more likely/i);
  assert.match(ceremony, /A backup that has never been restored is a hope/i);
  // And it must not read as permission to go to mainnet.
  assert.match(ceremony, /remain behind the §61 approval gate/i);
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
