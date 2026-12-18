// Regression tests for test/support/plain-suite-guard.cjs, the data boundary of the plain suite.
// Each probe runs in a child process with the guard preloaded, exactly as `npm test` loads it. Every
// "blocked" probe targets a path that does not exist (inside .test-guard-probe-*) so that, even if the guard
// regressed, nothing real is overwritten; the probe directory is removed afterwards.
import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(REPO, 'test', 'support', 'plain-suite-guard.cjs');
const PROBE = `.test-guard-probe-${process.pid}`; // a fresh, never-real name inside the repository
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-probe-'));

after(() => {
  fs.rmSync(outside, { recursive: true, force: true });
  // If a regression ever let a probe write land, remove only the probe's own directory.
  const leaked = path.join(REPO, PROBE);
  if (fs.existsSync(leaked)) { fs.rmSync(leaked, { recursive: true, force: true }); assert.fail(`a probe write landed in ${leaked}`); }
});

function run(code, { cwd = REPO, env = {} } = {}) {
  const r = spawnSync(process.execPath, ['--require', GUARD, '-e', code], {
    cwd, encoding: 'utf8', timeout: 30000,
    env: { ...process.env, WINLEW_TEST_ISOLATED: '', ...env },
  });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const blocked = (r) => r.status === 86 && /refused write inside the repository/.test(r.out);
const js = (s) => JSON.stringify(s);

describe('plain-suite guard: writes', () => {
  test('a write inside the repository is refused, even if the test swallows the error', () => {
    const r = run(`const fs=require('fs');try{fs.mkdirSync(${js(PROBE)});}catch{} console.log('continued');`);
    assert.equal(blocked(r), true, r.out);
  });
  test('../ traversal from the temp data dir back into the repository is refused', () => {
    const rel = path.relative(os.tmpdir(), path.join(REPO, PROBE, 'x.json'));
    const r = run(`require('fs').writeFileSync(require('path').join(require('os').tmpdir(), ${js(rel)}), '{}');`);
    assert.equal(blocked(r), true, r.out);
  });
  test('a junction or symlink in the temp dir that leads into the repository is refused', () => {
    const link = path.join(outside, 'alias');
    fs.symlinkSync(path.join(REPO, 'test'), link, 'junction');
    const r = run(`require('fs').writeFileSync(${js(path.join(link, PROBE + '.json'))}, '{}');`);
    assert.equal(blocked(r), true, r.out);
    // Deleting THROUGH the link reaches the repository: refused. Deleting the link itself does not: allowed.
    assert.equal(blocked(run(`require('fs').rmSync(${js(path.join(link, PROBE))}, {recursive:true, force:true});`)), true);
    const own = path.join(outside, 'own-alias');
    fs.symlinkSync(path.join(REPO, 'test'), own, 'junction');
    const removeLink = run(`require('fs').rmSync(${js(own)}, {recursive:true, force:true}); console.log('link removed');`);
    assert.equal(removeLink.status, 0, removeLink.out);
    assert.equal(fs.existsSync(path.join(REPO, 'test', 'support', 'plain-suite-guard.cjs')), true, 'the link target must be untouched');
  });
  test('rename out of the repository and destructive cleanup inside it are refused', () => {
    assert.equal(blocked(run(`require('fs').renameSync(${js(path.join(REPO, PROBE))}, ${js(path.join(outside, 'moved'))});`)), true);
    assert.equal(blocked(run(`require('fs').rmSync(${js(path.join(REPO, PROBE))}, {recursive:true, force:true});`)), true);
  });
  test('async and stream writes are refused too', () => {
    assert.equal(blocked(run(`require('fs').promises.writeFile(${js(PROBE + '.json')}, '{}').catch(()=>{});`)), true);
    assert.equal(blocked(run(`try{require('fs').createWriteStream(${js(PROBE + '.log')})}catch{}`)), true);
  });
  test('writes to the temp data dirs, .test-tmp and outside the repository are allowed', () => {
    const r = run(`const fs=require('fs'),p=require('path');
      fs.writeFileSync(p.join(process.env.DATA_DIR,'x.json'),'{}');
      fs.writeFileSync(${js(path.join(outside, 'ok.txt'))},'ok');
      fs.mkdirSync('.test-tmp',{recursive:true}); const d=fs.mkdtempSync('.test-tmp/guard-probe-'); fs.rmSync(d,{recursive:true});
      console.log('ok');`);
    assert.equal(r.status, 0, r.out); assert.match(r.out, /ok/);
  });
});

describe('plain-suite guard: configuration', () => {
  test('every data location is a fresh directory under the OS temp dir, never the repository', () => {
    const r = run(`console.log(JSON.stringify({d:process.env.DATA_DIR,l:process.env.LINKED_WALLETS_DIRS,f:process.env.FAUCET_DATA_DIR,
      q:process.env.QUIZ_DATA_DIR,g:process.env.GAME_PAYOUT_LEDGER_DIR,root:process.env.WINLEW_PLAIN_SUITE_ROOT}))`,
    { env: { DATA_DIR: path.join(REPO, 'data'), QUIZ_DATA_DIR: path.join(REPO, 'src', 'quiz', 'data') } });
    assert.equal(r.status, 0, r.out);
    const v = JSON.parse(r.out.trim().split('\n').pop());
    const tmp = fs.realpathSync(os.tmpdir()).toLowerCase();
    for (const p of [v.d, ...v.l.split(path.delimiter), v.f, v.q, v.g]) {
      assert.ok(p.toLowerCase().startsWith(tmp), `${p} is not under the temp dir`);
      assert.ok(p.startsWith(v.root), `${p} is not under this process's root`);
    }
  });
  test('.env is never loaded and the live database is off', () => {
    const r = run(`require('dotenv/config'); console.log(JSON.stringify({m:process.env.MONGO_ENABLED,u:process.env.MONGO_URI??null,p:process.env.DOTENV_CONFIG_PATH}))`,
      { env: { MONGO_URI: 'mongodb+srv://would-be-production.example' } });
    assert.equal(r.status, 0, r.out);
    const v = JSON.parse(r.out.trim().split('\n').pop());
    assert.equal(v.m, 'false'); assert.equal(v.u, null); assert.equal(fs.existsSync(v.p), false);
  });
  test('running from a directory other than the repository root fails fast', () => {
    const r = run(`console.log('should not run')`, { cwd: outside });
    assert.equal(r.status, 87, r.out); assert.match(r.out, /run tests from the repository root/);
  });
  test('the guard removes its own temp directory on exit', () => {
    const r = run(`console.log(process.env.WINLEW_PLAIN_SUITE_ROOT)`);
    const root = r.out.trim().split('\n').pop();
    assert.ok(root.includes('winlew-plain-'), r.out);
    assert.equal(fs.existsSync(root), false, `${root} was left behind`);
  });
  test('under the supervised isolation guard it stands aside', () => {
    const r = spawnSync(process.execPath, ['--require', GUARD, '-e', 'console.log(process.env.WINLEW_PLAIN_SUITE_ROOT ?? "none")'],
      { cwd: REPO, encoding: 'utf8', env: { ...process.env, WINLEW_TEST_ISOLATED: '1', WINLEW_PLAIN_SUITE_ROOT: '' } });
    assert.equal(r.status, 0); assert.equal(r.stdout.trim(), '');
  });
});
