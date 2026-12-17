// OA-060: a HODL dry run must not change authoritative payout state.
//
// hodl-pay's "DRY RUN" used to build the week's snapshot and SAVE it as authoritative when none existed, and to
// record reconcile results. A stored snapshot fixes a whole week's eligibility, so a dry run on the wrong day
// (with --force) or at the wrong moment could lock in the wrong participants. Like hodlPayOrdering.test.mjs, these
// invariants are pinned against the source, because the send path cannot be exercised without moving tokens.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pay = readFileSync(new URL("../../src/scripts/hodl-pay.js", import.meta.url), "utf8");
const preview = readFileSync(new URL("../../src/scripts/hodl-preview.js", import.meta.url), "utf8");
const code = (s) => s.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

test("the snapshot is saved only on --apply", () => {
  const src = code(pay);
  const saves = [...src.matchAll(/hodl\.saveSnapshot\(/g)].map((m) => m.index);
  assert.equal(saves.length, 1, "exactly one saveSnapshot call site");
  const guard = src.lastIndexOf("if (apply) {", saves[0]);
  assert.ok(guard > 0, "saveSnapshot must sit inside an `if (apply) {` block");
  const between = src.slice(guard, saves[0]);
  assert.ok(!/\n {4}\}/.test(between), "the `if (apply)` block closes before saveSnapshot");
  assert.match(src.slice(saves[0]), /\} else \{[\s\S]{0,200}NOT saved, dry run/, "the dry run says the snapshot was not saved");
});

test("reconcile records results only on --apply; the dry run's save is a no-op", () => {
  const src = code(pay);
  const body = src.slice(src.indexOf("const save = async (b) => {"), src.indexOf("batch = await reconcile"));
  const noop = body.indexOf("if (!apply) return { ok: true, dryRun: true };");
  assert.ok(noop > 0, "save() must return before writing when it is a dry run");
  assert.ok(noop < body.indexOf("updateSnapshotBatch"), "the dry-run return must come BEFORE the write");
});

test("every other authoritative write happens after the dry run has returned", () => {
  const src = code(pay);
  const dryReturn = src.indexOf("DRY RUN — nothing was sent");
  assert.ok(dryReturn > 0, "the dry-run exit is gone");
  const writes = [...src.matchAll(/hodl\.updateSnapshotBatch\(/g)].map((m) => m.index);
  const saveStart = src.indexOf("const save = async (b) => {");
  const saveEnd = src.indexOf("batch = await reconcile");
  for (const at of writes) {
    // inside save(), which returns early on a dry run (asserted above)
    const inApplySave = at > saveStart && at < saveEnd;
    assert.ok(inApplySave || at > dryReturn, `updateSnapshotBatch at ${at} could run during a dry run`);
  }
});

test("hodl-preview stays read-only by construction", () => {
  const src = code(preview);
  for (const forbidden of ["saveSnapshot(", "updateSnapshotBatch(", "sendRawTransaction", "sendTransaction", "writeManagedJson(", "writeFileSync("]) {
    assert.ok(!src.includes(forbidden), `hodl-preview must not call ${forbidden}`);
  }
});
