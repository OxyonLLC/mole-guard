import test from "node:test";
import assert from "node:assert/strict";
import { createHomepageSummary } from "../../src/mole/homepageSummary.js";

test("homepage summary caches normalized public fields and coalesces refreshes", async () => {
  let clock = Date.parse("2026-10-09T12:00:00.000Z");
  let reads = 0;
  const build = createHomepageSummary({
    now: () => clock,
    sources: {
      price: {
        ttlMs: 60_000,
        evidence: "/links/",
        read: async () => { reads += 1; return { priceUsd: 0.01, secret: "never-copy", fetchedAt: "2026-10-09T11:59:55.000Z" }; },
        normalize: (raw) => ({ priceUsd: raw.priceUsd }),
        sourceAt: (raw) => raw.fetchedAt,
      },
    },
  });
  const [a, b] = await Promise.all([build(), build()]);
  assert.equal(reads, 1);
  assert.equal(a.items.price.priceUsd, 0.01);
  assert.equal(a.items.price.secret, undefined);
  assert.equal(a.items.price.state, "live");
  assert.deepEqual(a, b);
});

test("homepage summary serves expired last-known-good data only as stale", async () => {
  let clock = Date.parse("2026-10-09T12:00:00.000Z");
  let fail = false;
  const build = createHomepageSummary({
    now: () => clock,
    sources: {
      health: {
        ttlMs: 1_000,
        evidence: "/health/",
        read: async () => { if (fail) throw new Error("private upstream detail"); return { reachableCount: 18, checkedAt: iso(clock) }; },
        normalize: (raw) => ({ reachableCount: raw.reachableCount }),
        sourceAt: (raw) => raw.checkedAt,
      },
    },
  });
  const first = await build();
  fail = true;
  clock += 1_001;
  const second = await build();
  assert.equal(second.items.health.state, "stale");
  assert.equal(second.items.health.reachableCount, 18);
  assert.equal(second.items.health.sourceAt, first.items.health.sourceAt);
  assert.equal(second.items.health.error, "source_unavailable");
});

test("homepage summary isolates a failed source", async () => {
  const build = createHomepageSummary({
    sources: {
      events: { ttlMs: 300_000, evidence: "/events/", read: async () => { throw new Error("hostname must not leak"); }, normalize: () => ({}) },
      modules: { ttlMs: 900_000, evidence: "/modules/", read: async () => ({ live: 3 }), normalize: (raw) => raw },
    },
  });
  const result = await build();
  assert.equal(result.ok, true);
  assert.deepEqual(result.items.events, { state: "unavailable", error: "source_unavailable", evidence: "/events/" });
  assert.equal(result.items.modules.state, "live");
});

test("homepage summary enforces a deadline when a source ignores abort", async () => {
  const build = createHomepageSummary({
    timeoutMs: 10,
    sources: {
      health: {
        ttlMs: 60_000,
        evidence: "/health/",
        read: async () => new Promise(() => {}),
        normalize: (raw) => raw,
      },
    },
  });
  const result = await build();
  assert.deepEqual(result.items.health, { state: "unavailable", error: "source_timeout", evidence: "/health/" });
});

function iso(ms) { return new Date(ms).toISOString(); }
