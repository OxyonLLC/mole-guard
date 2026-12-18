'use strict';
// Data boundary for the PLAIN test suite (`npm test`, `npm run test:ci`), loaded with --require in every
// test process. The supervised stages have their own, stricter guard (isolation-guard.cjs); this one covers
// the ~200 files that run without it.
//
// Why (audit 2026-12-04, recorded writes during a full test:ci run): ten test files wrote to the
// checkout's REAL data files: data/governance_*.json, data/ and src/data/linked_wallets.json,
// src/faucet/wallet_links.json, src/quiz/data, and the payout ledger src/data/game_payouts.json. They
// relied on back-up-before / restore-after, which a crash or kill skips, which three files raced on
// concurrently, and which had already once been a silent no-op that leaked test rows into real votes.
// Run in a checkout that holds live data, that is live data.
//
// What it does, before any test code runs:
//   1. Points every data location at a fresh per-process directory under the OS temp dir: DATA_DIR,
//      LINKED_WALLETS_DIRS, FAUCET_DATA_DIR, QUIZ_DATA_DIR and GAME_PAYOUT_LEDGER_DIR. These are forced,
//      not defaulted, so an inherited production value cannot leak in.
//   2. Never loads .env: DOTENV_CONFIG_PATH points at a file that does not exist, MONGO_ENABLED=false, and
//      MONGO_URI is removed. Real credentials and the live database stay out of tests.
//   3. Refuses any write inside the repository except .test-tmp/ and test-results.jsonl. The path is
//      canonicalised first (realpath of the nearest existing ancestor), so ../ traversal, symbolic links and
//      Windows junctions that lead back into the repository are refused too. A refused write throws AND sets
//      exit code 86, so a test that swallows the error still fails.
//   4. Requires the working directory to be the repository root (tests use repo-relative paths).
//   5. Removes its own temp directory on exit, and only that directory.
// Limitations are documented in docs/test-isolation.md.
if (process.env.WINLEW_TEST_ISOLATED === '1') return; // the supervised guard is in charge there

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.resolve(__dirname, '..', '..');
const realpath = fs.realpathSync.native ? fs.realpathSync.native.bind(fs.realpathSync) : fs.realpathSync.bind(fs);
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const REPO_REAL = norm(realpath(REPO));
const ALLOWED = [path.join(REPO_REAL, norm('.test-tmp')), path.join(REPO_REAL, norm('test-results.jsonl'))];

if (norm(realpath(process.cwd())) !== REPO_REAL) {
  process.stderr.write(`[plain-suite-guard] run tests from the repository root (${REPO}), not ${process.cwd()}\n`);
  process.exit(87);
}

const TMP_REAL = realpath(os.tmpdir());
const root = fs.mkdtempSync(path.join(TMP_REAL, 'winlew-plain-'));
const dir = (name) => { const d = path.join(root, name); fs.mkdirSync(d, { recursive: true }); return d; };
process.env.DATA_DIR = dir('data');
process.env.LINKED_WALLETS_DIRS = [dir('src-data'), process.env.DATA_DIR].join(path.delimiter);
process.env.FAUCET_DATA_DIR = dir('faucet');
process.env.QUIZ_DATA_DIR = dir('quiz');
process.env.GAME_PAYOUT_LEDGER_DIR = dir('game-ledger');
process.env.DOTENV_CONFIG_PATH = path.join(root, 'no-dotenv-in-tests.env');
process.env.MONGO_ENABLED = 'false';
delete process.env.MONGO_URI;
process.env.WINLEW_PLAIN_SUITE_ROOT = root;

// Canonical form of a path that may not exist yet: realpath of the nearest existing ancestor + the rest.
function canonical(target) {
  let current = path.resolve(target);
  const rest = [];
  for (;;) {
    try { return norm(path.join(realpath(current), ...rest)); } catch {}
    const parent = path.dirname(current);
    if (parent === current) return norm(path.join(current, ...rest));
    rest.unshift(path.basename(current));
    current = parent;
  }
}
const inside = (base, p) => p === base || p.startsWith(base + path.sep);
function toPath(value) {
  if (typeof value === 'number' || value == null) return null;
  if (Buffer.isBuffer(value)) return value.toString();
  if (value instanceof URL) return value.protocol === 'file:' ? require('node:url').fileURLToPath(value) : null;
  return typeof value === 'string' ? value : null;
}
// Removing a path (rm, unlink, rmdir, the source of a rename) acts on the entry itself, not on what a link
// at that path points to; so for removals only the PARENT is canonicalised. Deleting a junction in the temp
// dir is fine; deleting something reached THROUGH a junction into the repository is not.
let refused = false;
process.on('exit', () => { if (refused) process.exitCode = 86; }); // even after an uncaught refusal
function checkRemove(value) {
  const p = toPath(value);
  if (p === null) return;
  const abs = path.resolve(p);
  return checkPaths(p, norm(abs), norm(path.join(canonical(path.dirname(abs)), path.basename(abs))));
}
function checkWrite(value) {
  const p = toPath(value);
  if (p === null) return;
  return checkPaths(p, norm(path.resolve(p)), canonical(p));
}
function checkPaths(p, resolved, real) {
  for (const candidate of [resolved, real]) {
    if (inside(REPO_REAL, candidate) && !ALLOWED.some((a) => inside(a, candidate))) {
      refused = true; process.exitCode = 86;
      const error = new Error(`[plain-suite-guard] refused write inside the repository: ${p}` +
        (real !== resolved ? ` (resolves to ${real})` : '') + '. Tests write to the per-process temp data dirs (DATA_DIR etc.) or .test-tmp/.');
      error.code = 'WINLEW_PLAIN_SUITE_WRITE_REFUSED';
      process.stderr.write(error.message + '\n');
      throw error;
    }
  }
}

const rawRm = fs.rmSync.bind(fs); // captured before wrapping; used only for our own temp dir on exit
const SINGLE = ['writeFileSync', 'appendFileSync', 'truncateSync', 'createWriteStream', 'mkdirSync', 'mkdtempSync', 'rmSync', 'rmdirSync',
  'unlinkSync', 'chmodSync', 'utimesSync', 'writeFile', 'appendFile', 'truncate', 'mkdir', 'mkdtemp', 'rm', 'rmdir', 'unlink', 'chmod', 'utimes'];
const DOUBLE = ['renameSync', 'copyFileSync', 'linkSync', 'cpSync', 'rename', 'copyFile', 'link', 'cp'];
const REMOVALS = new Set(['rmSync', 'rmdirSync', 'unlinkSync', 'rm', 'rmdir', 'unlink']);
function wrap(target, name, indexes) {
  const original = target && target[name];
  if (typeof original !== 'function') return;
  target[name] = function guardedWrite(...args) {
    indexes.forEach((i, n) => ((REMOVALS.has(name) || (name.startsWith('rename') && n === 0)) ? checkRemove : checkWrite)(args[i]));
    return Reflect.apply(original, this, args);
  };
}
for (const target of [fs, fs.promises]) {
  for (const name of SINGLE) wrap(target, name, [0]);
  // rename modifies both paths (the source disappears); copy, cp and link only create the destination.
  for (const name of DOUBLE) wrap(target, name, name.startsWith('rename') ? [0, 1] : [1]);
  wrap(target, 'symlinkSync', [1]); wrap(target, 'symlink', [1]);
  for (const name of ['open', 'openSync']) {
    const original = target[name];
    if (typeof original !== 'function') continue;
    target[name] = function guardedOpen(file, flags, ...rest) {
      const f = flags ?? 'r';
      if ((typeof f === 'string' && /[wax+]/.test(f)) || (typeof f === 'number' && (f & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)))) checkWrite(file);
      return Reflect.apply(original, this, [file, flags, ...rest]);
    };
  }
}
require('node:module').syncBuiltinESMExports();

// Remove our own directory only: it must be the exact directory created above, under the OS temp dir.
process.on('exit', () => {
  if (path.dirname(root) === TMP_REAL && path.basename(root).startsWith('winlew-plain-')) {
    try { rawRm(root, { recursive: true, force: true }); } catch {}
  }
});
