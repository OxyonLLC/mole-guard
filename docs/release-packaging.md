# Release packaging (offline)

How to assemble and verify a WinLEW release package without deploying anything. Since OA-049 (2026-12-04)
nothing in this chain pins an Android version: the release is derived from metadata, and
`test/mole/releaseVersionDrift.test.mjs` fails if a pin comes back.

None of these commands signs, builds or uploads an APK, starts the application, or contacts a production host.

## Where the Android release comes from

| Fact | Authoritative source |
|---|---|
| App version (versionName) | `mobile/package.json` `version` |
| versionCode | derived by `mobile/android/app/build.gradle`: MAJOR×10000 + MINOR×100 + PATCH |
| applicationId | `mobile/android/app/build.gradle` (`co.winlew.app`) |
| Published direct-download APK | `src/public/jdid93hf8dh/latest.json` (url, version, build, sha256) |
| What visitors see | `src/public/jdid93hf8dh/index.html` (must show the same file, version/build and checksum) |

`node tools/release/android-release.cjs` checks that these agree:
- the published build matches its version under the Gradle formula;
- the published APK is not newer than the source;
- the URL is an `.apk` under `/jdid93hf8dh/`;
- the download page matches;
- if the APK binary is present, its SHA-256 matches.

It notes, rather than fails, when the source is ahead of the download. Example: source 1.0.2 (10002, the Play internal-testing build) against download 1.0.1 (10001).

**The APK binary is gitignored and uploaded by hand.** It is usually absent from a checkout:
- **Absent:** reported as `absent`, never as verified.
- **Required:** use `--require-apk` when the binary must be present, for example when assembling the package that will be uploaded. Place the published file at the path `latest.json` names.

## Steps

```
node tools/release/android-release.cjs [--require-apk]
node tools/release/package.cjs [--checkpoint .test-tmp/completion-checkpoint-<id> | --no-historical-checkpoint]
#   -> .test-tmp/winlew3-rc-<id>/manifest.json ; review it, then note its sha256
node tools/deploy/build.cjs .test-tmp/winlew3-rc-<id> <manifest sha256>
#   -> .test-tmp/deployment-preparation-<id>/release (verified with tools/deploy/lib.cjs)
node tools/deploy/verify.cjs .test-tmp/winlew3-rc-<id> <manifest sha256>
#   builds twice (must be byte-identical), verifies, and lints host-check.php in a cached php:8.3-cli image
#   with --network none (no pulls)
```

- **Historical checkpoint.** `package.cjs` verifies a frozen list of historical audit files against a checkpoint.
  - That checkpoint exists only in the original development tree, so in another checkout pass `--no-historical-checkpoint`.
  - The skip is recorded in the candidate manifest (`"checkpoint": "SKIPPED ..."`), and `build.cjs` follows what the candidate recorded.
- **Trust anchor.** `build.cjs` refuses a candidate whose manifest digest differs from the one you supply.

## Rollback compatibility

`tools/deploy/lib.cjs` checks a package's APK against that package's **own** `latest.json`. On 2026-12-04, the three historical 0.2.1 deployment packages verified unchanged with the new code (1,293 files each, APK verified, release `winlew3-75736c899e1a6603`). A rollback package therefore still verifies. Those packages are in the original development tree's `.test-tmp/`, as are the original candidates.

## Validated 2026-12-04 (this checkout, offline)

- **Candidate:** `package.cjs --no-historical-checkpoint` built a current candidate: 604 public files, 114 runtime files.
  - Android recorded as published 1.0.1 (10001), source 1.0.2 (10002), APK absent.
- **Overlay:** `build.cjs` produced 1,327 files, release `winlew3-2629f8dba9b56669`.
  - Two builds were byte-identical.
  - A wrong manifest digest was refused.
- **`verify.cjs`:** ok, reproducible; PHP syntax, missing-config and synthetic-config checks pass; 0 app processes, 0 production requests, 0 deploys.

## Historical tools, kept

- `tools/release/verify-integration.cjs` and the `*-checkpoint.cjs` tools verify the frozen Phase 5 and integration baselines. They are kept as historical verifiers, and they fail by design once the engines or metadata move on.
- `verify-integration.cjs` no longer pins the Android version.

## Known limitation

The published 1.0.1 APK (live size 25,763,476 bytes) is not in this checkout, so its checksum was not verified offline. Doing that needs the file placed at `src/public/jdid93hf8dh/app-release.apk`, then a run with `--require-apk`.
