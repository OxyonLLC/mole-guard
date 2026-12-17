import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const androidRelease = createRequire(import.meta.url)('../../tools/release/android-release.cjs');
const app = fs.readFileSync('src/public/app/index.html', 'utf8');
const latest = JSON.parse(fs.readFileSync('src/public/jdid93hf8dh/latest.json', 'utf8'));
test('published Android metadata and download page agree', () => {
  // Version, build, file name and checksum are checked for consistency with the app's own metadata by
  // tools/release/android-release.cjs, not pinned here (pins went stale with every release: OA-049).
  const check = androidRelease.checkAndroidRelease(process.cwd());
  assert.deepEqual(check.errors, []);
  const download = fs.readFileSync('src/public/jdid93hf8dh/index.html', 'utf8');
  assert.ok(download.includes(latest.url)); assert.ok(download.includes(latest.sha256));
  assert.match(download, /noindex,nofollow,noarchive/);
});
// The APK is uploaded to the host by hand and is never committed (.gitignore), so a plain checkout and CI
// cannot hash it. Where the binary is present (a release machine), its bytes must match the metadata.
const apkPath = 'src/public/jdid93hf8dh/app-release.apk';
test('local Android package matches published integrity metadata',
  { skip: !fs.existsSync(apkPath) && 'APK binary not in this checkout (it is gitignored and uploaded by hand)' }, () => {
  // The checksum covers the size. A hard-coded byte count used to sit here; it was the 0.2.1 beta's size
  // (25840435) carried over to 1.0.1, whose real size is 25763476, so it would have failed the right file.
  const bytes = fs.readFileSync(apkPath);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), latest.sha256);
});
test('3.0 keeps app discovery and native entry route without replacing the beta', () => {
  assert.match(fs.readFileSync('src/public/index.html', 'utf8'), /href="\/app\/"/);
  const build = fs.readFileSync('src/public/build/index.html', 'utf8');
  assert.match(build, /href="\/app\/"/); assert.match(build, /href="\/jdid93hf8dh\/"/);
  assert.match(app, /completeNativeHandoff/); assert.match(app, /href="\/jdid93hf8dh\/"/);
  const config = JSON.parse(fs.readFileSync('mobile/capacitor.config.json', 'utf8'));
  // 1.0.1+: the app starts at /app/start/ (welcome + 18+ confirmation), which then opens /app/.
  assert.ok(['/app', '/app/start'].includes(new URL(config.server.url).pathname.replace(/\/$/, '')), config.server.url);
});
const updater = app.slice(app.indexOf('async function checkForUpdate()'), app.indexOf('async function finishHandoff('));
async function updateFixture(build, native = true) {
  const calls = []; const elements = {};
  const element = id => elements[id] ||= { attributes: {}, classList: { remove: value => calls.push(['show', value]) }, setAttribute: (key, value) => elements[id].attributes[key] = value };
  const context = { window: { Capacitor: native ? { Plugins: { App: { getInfo: async () => ({ build, version: 'synthetic' }) }, Browser: { open: async value => calls.push(['open', value.url]) } } } : undefined },
    location: { origin: 'http://127.0.0.1:12345' }, URL, $: element,
    fetch: async (url, options) => { calls.push(['fetch', url, options.cache]); return { ok: true, json: async () => latest }; } };
  await vm.runInNewContext(updater + '\ncheckForUpdate();', context);
  return { calls, elements };
}
test('older native build offers existing local APK through explicit browser handoff', async () => {
  const fixture = await updateFixture(200);
  assert.equal(fixture.elements.btnUpdate.attributes.href, 'http://127.0.0.1:12345' + latest.url);
  let prevented = false; fixture.elements.btnUpdate.onclick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(fixture.calls.at(-1)[0], 'open');
  assert.equal(fixture.calls.at(-1)[1], 'http://127.0.0.1:12345' + latest.url);
});
test('current native build has no update banner; ordinary browser makes no update request', async () => {
  const current = await updateFixture(latest.build); assert.equal(current.elements.btnUpdate, undefined);
  // Play builds (10000+) never offer the APK, even when the page lists a newer one.
  assert.equal((await updateFixture(10000)).elements.btnUpdate, undefined);
  assert.equal(current.calls.length, 1);
  assert.deepEqual((await updateFixture(0, false)).calls, []);
});
