// Where social posts go, and — more importantly — what happens when they
// cannot be delivered.
//
// The bug this pins: the tweet loop used to `continue` past every tweet when no
// webhook was configured, then advance lastTweetId anyway. Announcements were
// marked as seen without ever being posted, permanently lost, with the watcher
// reporting nothing wrong. Adding a second destination (a channel id that can
// be mistyped, deleted, or lack permissions) makes that failure far more likely
// to happen for real.
//
// bot.js boots a Discord client on import, so these assert against the source
// rather than executing it — the same approach navRouteCoverage.test.mjs and
// botPagesMirrorsNav.test.mjs already take for that file.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const bot = readFileSync(resolve(repoRoot, "src/faucet/bot.js"), "utf8");
const envExample = readFileSync(resolve(repoRoot, ".env.example"), "utf8");

/** Comments quote the old broken pattern to explain it; match code only. */
const code = bot
  .split("\n")
  .filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*"))
  .join("\n");

test("tweets are routed through postSocialUpdate, not straight at the general webhook", () => {
  assert.match(code, /async function postSocialUpdate\(/, "the routing helper must exist");
  assert.match(code, /postSocialUpdate\(\s*\n?\s*`🆕 New Tweet/, "the tweet loop must use it");
});

test("the social channel is preferred and the webhook is the fallback", () => {
  const fn = code.slice(code.indexOf("async function postSocialUpdate"), code.indexOf("async function postSocialUpdate") + 1400);
  assert.match(fn, /SOCIAL_POSTS_CHANNEL_ID/, "must read the channel id");
  assert.ok(
    fn.indexOf("channels.fetch") < fn.indexOf("generalWebhook"),
    "the channel must be tried BEFORE the webhook, or the whole point is lost"
  );
  assert.match(fn, /generalWebhook/, "the webhook must remain as a fallback so existing deploys keep working");
});

test("postSocialUpdate reports whether delivery actually happened", () => {
  const fn = code.slice(code.indexOf("async function postSocialUpdate"), code.indexOf("async function postSocialUpdate") + 1400);
  assert.match(fn, /return true;/, "must report success");
  assert.match(fn, /return false;/, "must report failure — a caller cannot check a void");
});

test("lastTweetId does NOT advance when a post could not be delivered", () => {
  // The whole bug. If this regresses, undelivered announcements are marked as
  // seen and never retried.
  const loopAt = code.indexOf("for (const tweet of newTweets");
  const loop = code.slice(loopAt, code.indexOf("} catch (e) {", loopAt));
  assert.match(loop, /if \(failed\)/, "delivery failure must be branched on");
  const advance = loop.indexOf("lastTweetId = tweets[0].id");
  const guard = loop.indexOf("if (failed)");
  assert.ok(guard !== -1 && advance > guard, "the marker must only advance inside the success branch");
  assert.match(loop, /else \{[\s\S]*?lastTweetId = tweets\[0\]\.id;/, "advancing belongs in the else branch");
});

test("a failed delivery stops the batch rather than skipping past it", () => {
  // Continuing would deliver tweet 3 while tweet 2 was lost, and then either
  // order is wrong or one is dropped. Stop, keep the marker, retry next tick.
  const loopAt = code.indexOf("for (const tweet of newTweets");
  const loop = code.slice(loopAt, code.indexOf("} catch (e) {", loopAt));
  assert.match(loop, /else \{ failed = true; break; \}/, "must break out of the loop on the first failure");
});

test("the channel id is documented with the bot-permission requirement", () => {
  assert.match(envExample, /SOCIAL_POSTS_CHANNEL_ID=/, ".env.example must document the variable");
  const block = envExample.slice(envExample.indexOf("SOCIAL_POSTS_CHANNEL_ID="), envExample.indexOf("SOCIAL_POSTS_CHANNEL_ID=") + 700);
  assert.match(block, /permission|see and send/i, "a channel id the bot cannot post in is the likeliest misconfiguration");
  assert.match(block, /GENERAL_WEBHOOK_URL/, "the fallback behaviour must be stated");
});
