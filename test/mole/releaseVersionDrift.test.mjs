// OA-049: release tooling must derive the Android release from metadata, never pin a version.
// The tooling pinned the 0.2.1 beta (file name, build and checksum) in five places; when the download moved
// to 1.0.1 every pin went stale at once and a correct deployment failed verification. These tests fail if a
// pin comes back, if the metadata sources disagree, and if a mismatched or missing APK passes silently.
// Synthetic repositories and packages only, in a temporary directory; no network, no real APK.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const release = require('../../tools/release/android-release.cjs');
const lib = require('../../tools/deploy/lib.cjs');
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

const GRADLE = fs.readFileSync(path.join(repoRoot, 'mobile/android/app/build.gradle'), 'utf8');

function syntheticRepo({ appVersion = '1.4.2', published = { version: '1.4.1', build: 10401 }, apk = null, page } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-drift-'));
  const apkBytes = Buffer.from('synthetic apk bytes, not an Android package');
  const meta = { url: '/jdid93hf8dh/app-release.apk', sha256: sha(apkBytes), sizeMb: 1, ...published };
  fs.mkdirSync(path.join(root, 'mobile/android/app'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/public/jdid93hf8dh'), { recursive: true });
  fs.writeFileSync(path.join(root, 'mobile/package.json'), JSON.stringify({ version: appVersion }));
  fs.writeFileSync(path.join(root, 'mobile/android/app/build.gradle'), GRADLE);
  fs.writeFileSync(path.join(root, 'src/public/jdid93hf8dh/latest.json'), JSON.stringify(meta));
  fs.writeFileSync(path.join(root, 'src/public/jdid93hf8dh/index.html'),
    page ?? `<a href="${meta.url}">x</a><dd>${meta.version} (build ${meta.build})</dd><dd>${meta.sha256}</dd>`);
  if (apk === 'match') fs.writeFileSync(path.join(root, 'src/public/jdid93hf8dh/app-release.apk'), apkBytes);
  if (apk === 'wrong') fs.writeFileSync(path.join(root, 'src/public/jdid93hf8dh/app-release.apk'), Buffer.from('tampered'));
  return root;
}

describe('the repository release metadata is consistent', () => {
  test('mobile/package.json, build.gradle, latest.json and the download page agree', () => {
    const result = release.checkAndroidRelease(repoRoot);
    assert.deepEqual(result.errors, []);
    assert.equal(result.app.applicationId, 'co.winlew.app');
    assert.equal(result.app.formulaMatches, true);
  });

  test('the versionCode formula matches build.gradle', () => {
    assert.equal(release.versionCodeOf('1.0.1'), 10001);
    assert.equal(release.versionCodeOf('1.0.2'), 10002);
    assert.equal(release.versionCodeOf('2.13.7'), 21307);
    assert.throws(() => release.versionCodeOf('1.0'), /MAJOR.MINOR.PATCH/);
    assert.throws(() => release.versionCodeOf('1.100.0'), /overflows/);
  });

  test('no release tooling or test pins an APK version, file name, checksum or size', () => {
    const roots = ['tools/release', 'tools/deploy', 'test/ui/androidCompatibility.test.mjs', 'test/ui/winlew3Journeys.test.mjs', 'test/mole/deploymentPreparation.test.mjs'];
    const files = roots.flatMap((rel) => {
      const full = path.join(repoRoot, rel);
      return fs.statSync(full).isDirectory() ? fs.readdirSync(full).filter((n) => /\.(c|m)?js$/.test(n)).map((n) => path.join(full, n)) : [full];
    });
    const pins = [/winlew-beta-\d+\.\d+\.\d+\.apk/, /['"`]\d+\.\d+\.\d+['"`]/, /cbe67a8de3f14a4dadde8019db24e30e052be94ae618ed2dd32a1a7d891d10d7/,
      /ece79bfb73c10e4b7ec7ee3328c95de05e5df6dfaa99532216d59b1b5f96c7f1/, /\b25840435\b|\b25763476\b/];
    const offenders = [];
    for (const file of files) {
      // Comments may explain history; only code may not pin.
      const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, ''));
      code.forEach((line, i) => { if (pins.some((re) => re.test(line))) offenders.push(`${path.relative(repoRoot, file)}:${i + 1}: ${line.trim().slice(0, 100)}`); });
    }
    assert.deepEqual(offenders, [], 'derive the Android release from tools/release/android-release.cjs instead');
  });
});

describe('drift and artifact failures are caught (synthetic repositories)', () => {
  test('a consistent repository with the APK present verifies it', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ apk: 'match' }));
    assert.deepEqual(r.errors, []); assert.equal(r.artifact.status, 'verified');
  });
  test('an absent APK is reported, and refused when required', () => {
    const root = syntheticRepo();
    const r = release.checkAndroidRelease(root);
    assert.equal(r.ok, true); assert.equal(r.artifact.status, 'absent');
    assert.ok(r.notes.some((n) => /absent/.test(n)));
    assert.equal(release.checkAndroidRelease(root, { requireArtifact: true }).ok, false);
  });
  test('an APK that does not match its checksum fails', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ apk: 'wrong' }));
    assert.equal(r.artifact.status, 'MISMATCH'); assert.equal(r.ok, false);
  });
  test('a build number that disagrees with its version fails', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ published: { version: '1.4.1', build: 201 } }));
    assert.ok(r.errors.some((e) => /does not match version/.test(e)));
  });
  test('a published APK newer than the app source fails', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ appVersion: '1.4.0' }));
    assert.ok(r.errors.some((e) => /newer than the app source/.test(e)));
  });
  test('the source being ahead of the download is a note, not an error', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ appVersion: '1.5.0' }));
    assert.equal(r.ok, true); assert.ok(r.notes.some((n) => /ahead of the published download/.test(n)));
  });
  test('a download page that does not show the checksum or version fails', () => {
    const r = release.checkAndroidRelease(syntheticRepo({ page: '<a href="/jdid93hf8dh/app-release.apk">x</a>' }));
    assert.ok(r.errors.some((e) => /checksum/.test(e)));
    assert.ok(r.errors.some((e) => /version and build/.test(e)));
  });
});

describe('deployment packages check the APK against their own metadata', () => {
  function pkg({ apk }) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-pkg-'));
    const dir = path.join(root, 'public/jdid93hf8dh'); fs.mkdirSync(dir, { recursive: true });
    const bytes = Buffer.from('synthetic apk');
    fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ version: '9.9.9', build: 90909, url: '/jdid93hf8dh/any-name.apk', sha256: sha(bytes) }));
    if (apk === 'match') fs.writeFileSync(path.join(dir, 'any-name.apk'), bytes);
    if (apk === 'wrong') fs.writeFileSync(path.join(dir, 'any-name.apk'), Buffer.from('other'));
    return root;
  }
  test('any version and file name verify when the bytes match', () => {
    const root = pkg({ apk: 'match' });
    assert.equal(lib.androidInPackage(root, lib.inventory(root)).artifact, 'verified');
  });
  test('a package without the APK says so', () => {
    const root = pkg({ apk: null });
    assert.equal(lib.androidInPackage(root, lib.inventory(root)).artifact, 'absent');
  });
  test('a mismatched APK is refused', () => {
    const root = pkg({ apk: 'wrong' });
    assert.throws(() => lib.androidInPackage(root, lib.inventory(root)), /APK discrepancy/);
  });
});
