// CI diagnostic: can the supervisor's browser configurations launch here?
// Mirrors tools/test-audit/browsers.cjs (same allowlisted env), then retries
// with HOME set to a disposable directory. Prints error messages only.
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { chromium, firefox, webkit } = require('playwright');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
  const base = {};
  for (const k of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'USERPROFILE', 'LOCALAPPDATA']) if (process.env[k]) base[k] = process.env[k];
  Object.assign(base, { TEMP: dir, TMP: dir, TMPDIR: dir });
  const configs = [['chrome', chromium, { channel: 'chrome' }], ['edge', chromium, { channel: 'msedge' }], ['firefox', firefox, {}], ['webkit', webkit, {}]];
  for (const [label, env] of [['supervisor env', base], ['supervisor env + HOME=disposable', { ...base, HOME: dir }]]) {
    for (const [name, type, options] of configs) {
      try { const s = await type.launchServer({ ...options, headless: true, env, host: '127.0.0.1', timeout: 20000 }); await s.close(); console.log(`ok    ${label}: ${name}`); }
      catch (e) { console.log(`FAIL  ${label}: ${name}: ${String(e.message).split('\n').slice(0, 3).join(' / ').slice(0, 300)}`); }
    }
  }
  // Exactly like the supervisor: TEMP inside the repo's .test-tmp, all four kept open together.
  const rdir = path.join(process.cwd(), '.test-tmp', 'diag-' + Date.now(), 'browser-runtime');
  fs.mkdirSync(rdir, { recursive: true });
  const env2 = { ...base, TEMP: rdir, TMP: rdir, TMPDIR: rdir };
  const open = [];
  for (const [name, type, options] of configs) {
    try { const s = await type.launchServer({ ...options, headless: true, env: env2, host: '127.0.0.1', timeout: 20000 }); open.push(s); console.log('ok    supervisor-exact (kept open): ' + name); }
    catch (e) { console.log('FAIL  supervisor-exact (kept open): ' + name + ': ' + String(e.message).split(/\r?\n/).slice(0, 4).join(' / ').slice(0, 400)); }
  }
  for (const s of open) await s.close();
})();
