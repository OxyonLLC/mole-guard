#!/usr/bin/env node
// `node src/scripts/commitments-report.mjs [--json]`: publicly promised obligations not yet paid.
// READ-ONLY. Reports; never pays or changes anything.
import { EVENTS } from "../mole/eventsData.js";
import { outstandingCommitments } from "../mole/eventObligations.js";

const rows = outstandingCommitments(EVENTS);
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), outstanding: rows }, null, 2));
} else {
  console.log(`Outstanding public commitments: ${rows.length}`);
  for (const r of rows) {
    const amt = r.amount != null ? `${Number(r.amount).toLocaleString("en-US")} ${r.token || ""}`.trim() : "-";
    console.log(`- ${r.id} [${r.kind}/${r.state}] ${amt}${r.dueIso ? ` due ${r.dueIso.slice(0, 10)}` : ""}${r.warnings.length ? `  !! ${r.warnings.join(", ")}` : ""}`);
  }
}
