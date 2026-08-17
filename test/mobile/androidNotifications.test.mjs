// Android notification permissions.
//
// Reported 2026-08-16: notifications did not work in the APK. The cause was a
// missing manifest line, and the failure mode is the nastiest kind — silent and
// misattributed. On Android 13+ POST_NOTIFICATIONS is a runtime permission, and
// an UNDECLARED permission cannot be granted: requestPermissions() returns
// denied without ever showing a prompt, schedule() resolves normally, and
// nothing appears. notify.js then correctly reports "no_permission" and the app
// tells the user Android is blocking it — true, but it reads as the user's
// fault rather than a one-line omission.
//
// Nothing in the JS could have been fixed to make it work.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => readFileSync(resolve(repoRoot, p), "utf8");

const manifestRaw = read("mobile/android/app/src/main/AndroidManifest.xml");
// Strip XML comments. The manifest deliberately NAMES the exact-alarm
// permissions in a comment explaining why they are absent — matching that prose
// would fail the very test that documents the decision. This exact mistake
// (a guard matching its own explanation) has now happened more than once in
// this repo; strip first, match second.
const manifest = manifestRaw.replace(/<!--[\s\S]*?-->/g, "");
const variables = read("mobile/android/variables.gradle");
const plugins = JSON.parse(read("mobile/android/app/src/main/assets/capacitor.plugins.json"));
const notify = read("src/public/app/notify.js");

const targetSdk = Number((variables.match(/targetSdkVersion\s*=\s*(\d+)/) || [])[1]);

test("targetSdkVersion is readable — the rest of this file depends on it", () => {
  assert.ok(Number.isFinite(targetSdk) && targetSdk > 0, "could not parse targetSdkVersion");
});

test("POST_NOTIFICATIONS is declared whenever targetSdk >= 33", () => {
  if (targetSdk < 33) return; // not required below Android 13
  assert.match(
    manifest,
    /uses-permission android:name="android\.permission\.POST_NOTIFICATIONS"/,
    `targetSdkVersion is ${targetSdk}, so POST_NOTIFICATIONS is a runtime permission and MUST be ` +
      "declared. Without it the OS denies instantly, no prompt is shown, and notifications silently " +
      "never appear — with nothing in the JS able to fix it."
  );
});

test("the local-notifications plugin is actually installed", () => {
  // The permission is useless without the plugin, and vice versa.
  assert.ok(
    plugins.some((p) => p.pkg === "@capacitor/local-notifications"),
    "@capacitor/local-notifications must be in capacitor.plugins.json"
  );
});

test("exact-alarm permissions are NOT declared", () => {
  // notify.js deliberately avoids `allowWhileIdle` so exact alarms are never
  // used. Both of these carry Play Store policy restrictions, and adding one
  // without needing it invites a review rejection. If exact timing is ever
  // required, that trade-off should be made deliberately — not by someone
  // adding permissions while debugging.
  for (const perm of ["SCHEDULE_EXACT_ALARM", "USE_EXACT_ALARM"]) {
    assert.ok(
      !manifest.includes(perm),
      `${perm} is declared but notify.js avoids exact alarms. Remove it, or change notify.js ` +
        "deliberately and update this test with the reason."
    );
  }
  assert.ok(!/allowWhileIdle:\s*true/.test(notify), "notify.js must not request allowWhileIdle");
});

test("notify.js still handles a denied permission rather than assuming success", () => {
  assert.match(notify, /checkPermissions\(\)/, "must check before requesting");
  assert.match(notify, /requestPermissions\(\)/, "must request when the state is prompt");
  assert.match(notify, /no_permission/, "must report a denial instead of pretending it scheduled");
});
