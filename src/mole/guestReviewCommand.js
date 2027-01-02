// The moderators' command for guest balances only the browser knew about.
// Text in, text out; who may call it is decided in the bot, like !quizreview.
import { decideGuestReview, guestReviewId, isUnverifiedClaim, listGuestReviewRows, listRecordedGuestRounds } from "./rewardHistory.js";
import { listAccountIdsForUser } from "./userAccounts.js";
import { refreshManagedFile } from "./storage.js";

export const GUEST_REVIEW_EVIDENCE = "**What supports a release:** something our own side recorded, such as rounds in the reward history or a server log entry. "
  + "**Not enough:** the amount itself, a screenshot, the player's word, or another account claiming the same. If nothing supports it, hold or refuse it.";

const ERRORS = {
  unknown_decision: "Use `release`, `refuse` or `hold`.",
  reviewer_required: "The reviewer could not be identified.",
  reason_required: "Write what you checked and what it shows (at least 15 characters). It is kept with the claim.",
  not_found: "No such claim.",
  own_claim: "This is your own claim. Another reviewer has to decide it.",
  already_released: "This claim was already released or paid. Nothing changed.",
  already_refused: "This claim is already refused. Nothing changed.",
  being_decided: "Another reviewer is releasing this claim right now. Look again in a few minutes.",
  refused_reopen_first: "This claim was refused. Reopen it with `hold` first.",
  changed_meanwhile: "The claim changed while you decided. Nothing was released. Look at it again.",
  already_released_elsewhere: "Another claim of the same guest or person was already released or is being released. This one stays withheld.",
};
const amountText = (value) => `${Number(value || 0).toLocaleString("en-US")} WinLEW`;
const stateOf = (row) => (row.paid === true ? "paid" : row.review?.status || "pending");

export async function runGuestReviewCommand(args = [], { by, prefix = "!" } = {}) {
  const usage = `\`${prefix}guestreview\` · \`${prefix}guestreview <id>\` · \`${prefix}guestreview <id> release <amount> <evidence>\` · \`… refuse <reason>\` · \`… hold <note>\``;
  // Account links are written by another process; decide on the current ones.
  await refreshManagedFile("account_merges.json");
  const [id, decision, ...rest] = args;
  if (decision) {
    const release = decision === "release";
    const result = await decideGuestReview({ id, decision, by, amount: release ? rest[0] : undefined, note: (release ? rest.slice(1) : rest).join(" ") });
    if (!result.ok) {
      return `❌ ${result.error === "invalid_amount" ? `The amount must be above 0 and at most ${amountText(result.claimed)}.` : ERRORS[result.error] || result.error}\n${usage}`;
    }
    console.log("[guest-review]", JSON.stringify({ id, status: result.status, amount: result.amount, by }));
    if (result.status === "refused") return `🚫 Refused \`${id}\`. It was never payable and stays that way.`;
    if (result.status === "pending") return `⏸️ \`${id}\` stays withheld. Your note is saved.`;
    return `✅ Released ${amountText(result.amount)} for <@${result.discordUserId}> (\`${id}\`).`
      + (result.stillWithheld ? `\n⛔ It is still withheld for another reason: ${result.stillWithheld}. This release did not change that.` : " It follows the normal payout rules from now on.");
  }

  const rows = await listGuestReviewRows();
  if (!id) {
    const open = rows.filter((row) => isUnverifiedClaim(row) && stateOf(row) !== "refused");
    if (!open.length) return "✅ No guest balance is waiting for review.";
    return [`🔎 **${open.length} guest balance(s) waiting for review**`,
      ...open.slice(0, 15).map((row) => `• \`${guestReviewId(row)}\` <@${row.discordUserId}> ${amountText(row.payout)} · since ${String(row.claimedAt || "").slice(0, 10)}`),
      GUEST_REVIEW_EVIDENCE, usage].join("\n");
  }
  const row = rows.find((item) => guestReviewId(item) === id);
  if (!row) return `❌ ${ERRORS.not_found}\n${usage}`;
  const claim = row.meta?.migration || {}, guest = String(claim.guestId || "");
  const rounds = guest ? await listRecordedGuestRounds(guest) : [];
  const people = listAccountIdsForUser(String(row.discordUserId));
  const related = rows.filter((other) => other !== row && ((guest && other.meta?.migration?.guestId === guest) || people.includes(String(other.discordUserId))));
  return [`🔎 **Guest balance \`${id}\`** · ${stateOf(row)}`,
    `Account: <@${row.discordUserId}> · guest \`${guest.slice(0, 8) || "unknown"}…\` · ${String(row.claimedAt || "").slice(0, 16)}`,
    `The browser reported ${amountText(claim.localTotal)}. Our records then held ${amountText(claim.guestServerTotal)}. Claimed without a record: **${amountText(row.review?.claimed ?? row.payout)}**${claim.capped ? " (limited by the cap)" : ""}`,
    `Recorded rounds of this guest: ${rounds.length}, ${amountText(rounds.reduce((sum, r) => sum + Number(r.payout || 0), 0))}. Those are already credited by themselves, never add them again.`,
    related.length ? `⚠️ Related claims: ${related.map((other) => `\`${guestReviewId(other)}\` (${stateOf(other)})`).join(", ")}. A similar claim is no evidence.` : "Related claims: none",
    row.withheld === true && row.withheldReason !== "guest_balance_review" ? `⛔ Also withheld: ${row.withheldReason || "unknown reason"}` : "",
    ...(row.review?.history || []).slice(-5).map((h) => `• ${String(h.at).slice(0, 16)} ${h.status}${h.by ? ` by <@${h.by}>` : ""}${h.note ? `: ${String(h.note).slice(0, 200)}` : ""}`),
    GUEST_REVIEW_EVIDENCE, usage].filter(Boolean).join("\n");
}
