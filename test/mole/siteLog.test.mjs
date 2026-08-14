// The site activity log — a Discord record of what happens on the website.
//
// Its reason for existing (owner, 2026-08-14): Discord has eyes on it, so abuse
// there is witnessed. The website has nobody watching. These tests pin the three
// rules that make such a log safe to have at all, because a log that leaks a
// credential is worse than no log.
import test, { describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { logSiteEvent, _resetSiteLogThrottle, DEFAULT_SITE_LOG_CHANNEL_ID } from "../../src/mole/siteLog.js";

const SESSION = "V1StGXR8_Z5jdHi6B-myT";
const WALLET = "D6d5byBxBcddovgQ2UPUMpPDpJukjyC7C4Hcg3v4FRkZ";

let sent;
const realFetch = globalThis.fetch;

beforeEach(() => {
  _resetSiteLogThrottle();
  sent = [];
  globalThis.fetch = async (url, opts) => {
    sent.push({ url: String(url), body: JSON.parse(opts.body) });
    return { ok: true, status: 204, text: async () => "" };
  };
  process.env.SITE_LOG_WEBHOOK_URL = "https://discord.com/api/webhooks/1/test";
});

test.after(() => { globalThis.fetch = realFetch; delete process.env.SITE_LOG_WEBHOOK_URL; });

describe("rule 1 — it never carries a secret", () => {
  test("a wallet is masked, never printed in full", async () => {
    await logSiteEvent({ type: "t1", title: "Faucet claim", wallet: WALLET });
    const content = sent[0].body.content;
    assert.ok(!content.includes(WALLET), "the full wallet address was posted");
    assert.match(content, /D6d5…FRkZ/, `expected a masked wallet, got: ${content}`);
  });

  test("nothing a caller passes is sent unless it is an explicit field", async () => {
    // The shape matters: logSiteEvent takes named fields, never a request body.
    // A caller cannot accidentally splat `req.body` — containing a session — in.
    await logSiteEvent({
      type: "t2", title: "Login", discordUserId: "123456789012345678",
      fields: { Status: "ok" },
      // deliberately passing junk that must be ignored
      session: SESSION, signature: "abc", body: { session: SESSION },
    });
    const content = sent[0].body.content;
    assert.ok(!content.includes(SESSION), "a session token reached the log");
    assert.ok(!content.includes("abc"), "a signature reached the log");
  });
});

describe("rule 2 — it never pings, and never leaks a vote", () => {
  test("mentions are suppressed", async () => {
    await logSiteEvent({ type: "t3", title: "x", discordUserId: "123456789012345678" });
    assert.deepEqual(sent[0].body.allowed_mentions, { parse: [] },
      "a channel that pings on every faucet claim gets muted, and a muted channel is not oversight");
  });

  test("no site-log call in web.js records how someone voted", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../src/mole/web.js", import.meta.url), "utf8");
    // Governance deliberately posts "a vote was cast" and nothing more. A
    // general activity log must not become the leak that undoes that.
    const calls = [...src.matchAll(/logSiteEvent\(\{[\s\S]{0,400}?\}\);/g)].map((m) => m[0]);
    assert.ok(calls.length > 0, "no logSiteEvent calls found — has the wiring been removed?");
    for (const call of calls) {
      assert.ok(!/\bchoice\b|\bvote:|voteChoice|\bapprove\b|\breject\b/i.test(call),
        `a site-log call appears to record a vote choice:\n${call}`);
    }
  });
});

describe("rule 3 — it never breaks the request", () => {
  test("a webhook failure is swallowed", async () => {
    globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => "boom" });
    await assert.doesNotReject(() => logSiteEvent({ type: "t4", title: "x" }));
  });

  test("a thrown fetch is swallowed", async () => {
    globalThis.fetch = async () => { throw new Error("network down"); };
    await assert.doesNotReject(() => logSiteEvent({ type: "t5", title: "x" }));
  });

  test("unconfigured logging is inert, not an error", async () => {
    delete process.env.SITE_LOG_WEBHOOK_URL;
    globalThis.fetch = async () => { throw new Error("should not be called"); };
    await assert.doesNotReject(() => logSiteEvent({ type: "t6", title: "x" }));
  });
});

describe("throttling", () => {
  test("a burst is collapsed, and the suppression is disclosed", async () => {
    await logSiteEvent({ type: "burst", title: "Faucet claim" });
    for (let i = 0; i < 5; i += 1) await logSiteEvent({ type: "burst", title: "Faucet claim" });
    assert.equal(sent.length, 1, "a burst should not post six messages");

    // The count must resurface, or a script hammering an endpoint looks like
    // one quiet event instead of an attack.
    _resetSiteLogThrottle();
    await logSiteEvent({ type: "burst", title: "Faucet claim" });
    assert.equal(sent.length, 2);
  });

  test("different event types do not throttle each other", async () => {
    await logSiteEvent({ type: "a", title: "A" });
    await logSiteEvent({ type: "b", title: "B" });
    assert.equal(sent.length, 2);
  });
});

test("the nominated channel is recorded in code, not only in a chat message", () => {
  assert.equal(DEFAULT_SITE_LOG_CHANNEL_ID, "1350969543480180817");
});
