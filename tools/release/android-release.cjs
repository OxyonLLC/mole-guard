'use strict';
// The WinLEW Android release, derived from authoritative metadata instead of hard-coded constants (OA-049).
//
// Sources, in order of authority:
//   mobile/package.json "version"         the app's own version. mobile/android/app/build.gradle derives
//                                         versionName and versionCode from it (MAJOR*10000 + MINOR*100 + PATCH).
//   mobile/android/app/build.gradle        applicationId, and the versionCode formula (checked, not assumed).
//   src/public/jdid93hf8dh/latest.json     the APK currently published for direct download (and read by the
//                                         app's self-update check).
//   src/public/jdid93hf8dh/index.html      the download page, which must show the same file and checksum.
//
// The release tooling used to pin the 0.2.1 beta ('winlew-beta-0.2.1.apk', build 201, its sha256). When the
// download moved to 1.0.1 every pin went stale at once and a correct deployment failed verification. Nothing
// here names a version; tests (test/mole/releaseVersionDrift.test.mjs) fail if a pin creeps back.
//
// The APK binary is gitignored and uploaded by hand, so it is usually absent from a checkout. Absence is
// reported as such ("absent"), never silently treated as verified; pass { requireArtifact: true } (CLI:
// --require-apk) where the binary must be present, e.g. when assembling a package for upload.
//
// Read-only: no network, no signing, no build, no upload.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DOWNLOAD_DIR = 'src/public/jdid93hf8dh';
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function versionCodeOf(version) {
  const m = SEMVER.exec(String(version));
  if (!m) throw new Error(`not a MAJOR.MINOR.PATCH version: ${version}`);
  const [major, minor, patch] = m.slice(1).map(Number);
  if (minor > 99 || patch > 99) throw new Error(`version ${version} overflows the MAJOR*10000 + MINOR*100 + PATCH code`);
  return major * 10000 + minor * 100 + patch;
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function readAppMetadata(repo) {
  const version = JSON.parse(fs.readFileSync(path.join(repo, 'mobile/package.json'), 'utf8')).version;
  const gradle = fs.readFileSync(path.join(repo, 'mobile/android/app/build.gradle'), 'utf8');
  const applicationId = (gradle.match(/applicationId\s+"([^"]+)"/) || [])[1];
  // The formula is checked against the Gradle source so this module cannot silently disagree with the build.
  const formulaMatches = /semver\[0\]\[1\]\.toInteger\(\)\s*\*\s*10000\s*\+\s*semver\[0\]\[2\]\.toInteger\(\)\s*\*\s*100\s*\+\s*semver\[0\]\[3\]\.toInteger\(\)/.test(gradle)
    && /versionCode\s+appVersionCode/.test(gradle) && /versionName\s+appVersionName/.test(gradle);
  return { versionName: version, versionCode: versionCodeOf(version), applicationId, formulaMatches };
}

function readPublished(repo) {
  const file = path.join(repo, DOWNLOAD_DIR, 'latest.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Returns { ok, errors[], notes[], app, published, artifact }. Never throws for a validation problem; the
// caller decides. `apkPath` overrides where the binary is looked for (default: the path latest.json names).
function checkAndroidRelease(repo, { requireArtifact = false, apkPath } = {}) {
  const errors = [], notes = [];
  const app = readAppMetadata(repo);
  const published = readPublished(repo);
  if (!app.applicationId) errors.push('build.gradle: applicationId not found');
  if (!app.formulaMatches) errors.push('build.gradle: versionCode/versionName no longer derive from mobile/package.json as expected');

  let publishedCode = null;
  try { publishedCode = versionCodeOf(published.version); } catch (e) { errors.push(`latest.json: ${e.message}`); }
  if (publishedCode !== null && published.build !== publishedCode) {
    errors.push(`latest.json: build ${published.build} does not match version ${published.version} (expected ${publishedCode})`);
  }
  if (publishedCode !== null && publishedCode > app.versionCode) {
    errors.push(`latest.json publishes ${published.version} (${published.build}), newer than the app source ${app.versionName} (${app.versionCode})`);
  } else if (publishedCode !== null && publishedCode < app.versionCode) {
    notes.push(`app source ${app.versionName} (${app.versionCode}) is ahead of the published download ${published.version} (${published.build}): no APK for it has been published here`);
  }
  if (!/^\/jdid93hf8dh\/[A-Za-z0-9._-]+\.apk$/.test(String(published.url))) errors.push(`latest.json: url ${published.url} is not an .apk under /jdid93hf8dh/`);
  if (!/^[0-9a-f]{64}$/.test(String(published.sha256))) errors.push('latest.json: sha256 is not 64 lowercase hex characters');

  const page = fs.readFileSync(path.join(repo, DOWNLOAD_DIR, 'index.html'), 'utf8');
  if (!page.includes(published.url)) errors.push('download page does not link the file latest.json names');
  if (!page.includes(published.sha256)) errors.push('download page does not show the checksum latest.json names');
  if (!page.includes(`${published.version} (build ${published.build})`)) errors.push('download page does not state the version and build latest.json names');

  const file = apkPath || path.join(repo, 'src/public', String(published.url).replace(/^\//, ''));
  const artifact = { path: path.relative(repo, file).replaceAll('\\', '/'), status: 'absent' };
  if (fs.existsSync(file)) {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) errors.push(`${artifact.path} is not a regular file`);
    else {
      artifact.bytes = st.size; artifact.sha256 = sha256(file);
      artifact.status = artifact.sha256 === published.sha256 ? 'verified' : 'MISMATCH';
      if (artifact.status === 'MISMATCH') errors.push(`${artifact.path}: sha256 ${artifact.sha256} does not match latest.json ${published.sha256}`);
    }
  } else if (requireArtifact) {
    errors.push(`${artifact.path} is absent (the APK is gitignored and uploaded by hand; place the published file here to verify it)`);
  } else {
    notes.push(`${artifact.path} is absent from this checkout; its checksum was not verified`);
  }
  return { ok: errors.length === 0, errors, notes, app, published, artifact };
}

module.exports = { checkAndroidRelease, versionCodeOf, readAppMetadata, readPublished, DOWNLOAD_DIR };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--require-apk')) throw new Error('Usage: node tools/release/android-release.cjs [--require-apk]');
  const result = checkAndroidRelease(path.resolve(__dirname, '../..'), { requireArtifact: args.includes('--require-apk') });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
