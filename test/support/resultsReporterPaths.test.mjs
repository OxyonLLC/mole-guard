// The CI results reporter must give a failure the same id on every platform.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import reporter from "../../tools/ci/results-reporter.mjs";

async function ids(events) {
  const out = [];
  for await (const line of reporter((async function* () { yield* events; })())) out.push(JSON.parse(line).id);
  return out;
}

test("a file-level failure named with Windows separators gets the forward-slash id", async () => {
  const file = path.join(process.cwd(), "test", "ui", "x.test.mjs");
  const name = ["test", "ui", "x.test.mjs"].join("\\");
  const got = await ids([
    { type: "test:start", data: { file, name, nesting: 0 } },
    { type: "test:fail", data: { file, name, nesting: 0, details: { error: new Error("boom") } } },
  ]);
  assert.deepEqual(got, ["test/ui/x.test.mjs :: test/ui/x.test.mjs"]);
});

test("ordinary test names keep their backslashes (only file-path names are normalized)", async () => {
  const file = path.join(process.cwd(), "test", "a.test.mjs");
  const got = await ids([{ type: "test:pass", data: { file, name: "escapes \ in a name", nesting: 0 } }]);
  assert.deepEqual(got, ["test/a.test.mjs :: escapes \ in a name"]);
});
