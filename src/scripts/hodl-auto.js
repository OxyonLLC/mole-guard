#!/usr/bin/env node
// Autonomous weekly HODL payouts: `node src/runner.js hodlpayouts` (pm2: winlew-hodlpayouts).
//
// It runs the SAME script a person runs by hand (src/scripts/hodl-pay.js), in a child process, so every
// safety property of that script still holds: stored snapshots are authoritative, unresolved chunks are
// reconciled against the chain before anything is sent, and a paid transfer is never sent twice.
//
// What this adds is the schedule, guardrails and a Discord record:
//   1. On the payout day (HODL_AUTO_CRON, default Tuesday 09:00 America/Denver), run a DRY RUN for the
//      current week, as of its boundary.
//   2. Refuse to send unless the plan is clean: computed without errors, nothing unresolved from an earlier
//      run, total under HODL_AUTO_MAX_TOTAL and recipient count under HODL_AUTO_MAX_TRANSFERS.
//   3. In live mode, run it with --apply. If the batch ends partial, retry later the same day (each retry
//      reconciles first, so it only sends what is still unpaid).
//   4. Post the outcome to the Discord site log: planned, paid, partial, refused (with the reason) or failed.
//
// HODL_AUTO_MODE: off | dry-run (default) | live.  Nothing is sent unless it is exactly "live".

import path from "path";
import { spawn } from "child_process";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAY_SCRIPT = path.join(ROOT, "src", "scripts", "hodl-pay.js");

export function readConfig(env = process.env) {
  const num = (v, d) => (Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : d);
  const mode = String(env.HODL_AUTO_MODE || "dry-run").trim().toLowerCase();
  return {
    mode: ["off", "dry-run", "live"].includes(mode) ? mode : "off", // an unrecognised value is treated as off
    cron: env.HODL_AUTO_CRON || "0 0 9 * * 2",
    timezone: env.HODL_AUTO_TZ || "America/Denver",
    maxTotal: num(env.HODL_AUTO_MAX_TOTAL, 25000),
    maxTransfers: num(env.HODL_AUTO_MAX_TRANSFERS, 200),
    retries: num(env.HODL_AUTO_RETRIES, 3),
    retryMinutes: num(env.HODL_AUTO_RETRY_MINUTES, 60),
  };
}

/** The HODL_SUMMARY line from hodl-pay's output, or null. */
export function parseSummary(output) {
  const line = String(output || "").split(/\r?\n/).reverse().find((l) => l.startsWith("HODL_SUMMARY "));
  if (!line) return null;
  try { return JSON.parse(line.slice("HODL_SUMMARY ".length)); } catch { return null; }
}

/** May this dry-run plan be sent? Returns { ok, reason }. Pure, so it is tested directly. */
export function decide(plan, config) {
  if (!plan) return { ok: false, reason: "no_summary" };
  if (plan.outcome === "skipped") return { ok: false, reason: plan.reason || "skipped", quiet: true };
  if (plan.outcome !== "planned") return { ok: false, reason: plan.reason || plan.outcome || "dry_run_failed" };
  if (Number(plan.unresolved || 0) > 0) return { ok: false, reason: "unresolved_chunks" };
  if (!Number(plan.pending || 0)) return { ok: false, reason: "nothing_to_send", quiet: true, alreadyPaid: Number(plan.confirmed || 0) > 0 };
  if (!(Number(plan.total) <= config.maxTotal)) return { ok: false, reason: "over_max_total" };
  if (!(Number(plan.transfers) <= config.maxTransfers)) return { ok: false, reason: "over_max_transfers" };
  return { ok: true, reason: null };
}

const fmt = (v) => Number(v || 0).toLocaleString("en-US");

/** The Discord site-log event for an outcome. Counts and amounts only. */
export function describe({ stage, plan, result, decision, config }) {
  const s = result || plan || {};
  const week = s.epochId ? `${s.epochId} week ${s.week ?? "?"}` : "this week";
  const base = { source: "HODL", fields: { Week: week, Mode: config.mode } };
  if (stage === "refused") return { ...base, type: "hodl-auto-refused", outcome: "fail",
    title: `HODL payout NOT sent automatically: ${decision.reason}`,
    fields: { ...base.fields, Planned: `${fmt(s.total)} WinLEW to ${fmt(s.transfers)}`, Cap: `${fmt(config.maxTotal)} WinLEW`, Action: "a person runs npm run hodl:pay" } };
  if (stage === "planned") return { ...base, type: "hodl-auto-planned", icon: "🧪",
    title: `HODL payout planned (dry run): ${fmt(s.total)} WinLEW to ${fmt(s.transfers)}`, fields: { ...base.fields, Sent: "nothing (dry-run mode)" } };
  if (stage === "paid") return { ...base, type: "hodl-auto-paid", icon: "💸",
    title: `HODL payout sent: ${fmt(s.paidAmount)} WinLEW to ${fmt(s.transfers)}`, fields: { ...base.fields, Chunks: `${s.confirmed}/${s.totalChunks} confirmed` } };
  if (stage === "partial") return { ...base, type: "hodl-auto-partial", outcome: "fail",
    title: `HODL payout incomplete: ${fmt(s.paidAmount)} of ${fmt(s.total)} WinLEW sent`,
    fields: { ...base.fields, Chunks: `${s.confirmed}/${s.totalChunks} confirmed, ${s.unresolved || 0} unresolved`, Next: "retries automatically; never re-sends a paid chunk" } };
  return { ...base, type: "hodl-auto-error", outcome: "fail", title: `HODL payout run failed: ${s.reason || "unknown"}`,
    fields: { ...base.fields, Action: "check winlew-hodlpayouts logs" } };
}

function runPay(extraArgs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [PAY_SCRIPT, "--week=current", "--json-summary", ...extraArgs], { cwd: ROOT, env: process.env });
    let out = "";
    child.stdout.on("data", (d) => { out += d; process.stdout.write(d); });
    child.stderr.on("data", (d) => process.stderr.write(d));
    child.on("close", (code) => resolve({ code, summary: parseSummary(out) }));
    child.on("error", () => resolve({ code: -1, summary: null }));
  });
}

/** One scheduled attempt. `deps` is injected by tests; production uses the real child process and site log. */
export async function runOnce(config, deps = {}) {
  const pay = deps.runPay || runPay;
  const post = deps.post || (async (e) => (await import("../mole/siteLog.js")).logSiteEvent(e));
  const send = (event) => Promise.resolve().then(() => post(event)).catch(() => {});
  if (config.mode === "off") return { stage: "off" };

  const { summary: plan } = await pay([]);
  const decision = decide(plan, config);
  if (!decision.ok) {
    if (!decision.quiet) await send(describe({ stage: "refused", plan, decision, config }));
    return { stage: decision.quiet ? "skipped" : "refused", reason: decision.reason, alreadyPaid: decision.alreadyPaid };
  }
  if (config.mode !== "live") { await send(describe({ stage: "planned", plan, config })); return { stage: "planned" }; }

  const { summary: result } = await pay(["--apply"]);
  const stage = result?.outcome === "paid" ? "paid" : result?.outcome === "partial" ? "partial" : "error";
  await send(describe({ stage, plan, result: result || { reason: "no_summary" }, config }));
  return { stage };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") }); // fills only what pm2 did not set
  const config = readConfig();
  const cron = (await import("node-cron")).default;
  console.log(`[hodl-auto] mode=${config.mode} cron="${config.cron}" tz=${config.timezone} cap=${config.maxTotal} WinLEW / ${config.maxTransfers} transfers`);
  let running = false;
  const attempt = async (n = 0) => {
    if (running) return;
    running = true;
    let outcome;
    try { outcome = await runOnce(config); } catch (e) { outcome = { stage: "error" }; console.error("[hodl-auto] run failed:", String(e?.message || e).slice(0, 120)); }
    finally { running = false; }
    console.log(`[hodl-auto] ${new Date().toISOString()} ${outcome.stage}${outcome.reason ? ` (${outcome.reason})` : ""}`);
    if ((outcome.stage === "partial" || outcome.stage === "error") && n < config.retries) {
      setTimeout(() => attempt(n + 1), config.retryMinutes * 60000);
    }
  };
  cron.schedule(config.cron, () => attempt(0), { timezone: config.timezone });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error("[hodl-auto] startup failed:", String(e?.message || e).slice(0, 120)); process.exit(1); });
}
