// Governance v1.2 ballot rules (src/mole/governanceRules.js) and their integration into the existing store.
// Every result condition: winner, exact ties (2- and 3-way), insufficient turnout with and without extension,
// duplicate votes, weighted vs unweighted proposals, the rules lock, runoffs, and v1 backward compatibility.
// Storage is a temporary DATA_DIR with Mongo disabled; nothing touches real votes.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.MONGO_ENABLED = "false";
delete process.env.MONGO_URI;
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "gov-rules-"));

const { test, describe, after } = await import("node:test");
const assert = (await import("node:assert/strict")).default;
const R = await import("../../src/mole/governanceRules.js");
const { castVote, computeResults } = await import("../../src/mole/governanceStore.js");
const D = await import("../../src/mole/governanceData.js");

after(() => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

const GAMES = ["Root Glide", "Dig Lew", "Grub Drop", "Burrow Blaster", "Mole Spades", "Tunnel Tap", "PacMole"];
const DAY = 24 * 60 * 60 * 1000;
let n = 0;

/** The approved design of the first community ballot (owner, 2026-12-05). A fixture only: not in PROPOSALS. */
function gameBallot(overrides = {}) {
  const start = Date.now() - 60_000;
  const p = {
    id: `__test_game_ballot_${Date.now()}_${n += 1}__`,
    schemaVersion: 1,
    title: "Which WinLEW game should receive our next dedicated improvement sprint?",
    summary: "Advisory: the winning game's documented improvement scope is prioritised for the next sprint.",
    category: D.PROPOSAL_CATEGORIES.GAMES,
    governanceMode: D.GOVERNANCE_MODES.ADVISORY,
    status: D.PROPOSAL_STATUSES.ACTIVE,
    authorType: D.AUTHOR_TYPES.MAINTAINER,
    votingStartIso: new Date(start).toISOString(),
    votingEndIso: new Date(start + 7 * DAY).toISOString(),
    choices: [...GAMES],
    votingMethod: "one-wallet-one-vote",
    decisionRule: "plurality",
    allowPurchasedWeight: false,
    quorumRule: { type: "fixed", minVotes: 10, extension: { days: 7, max: 1 } },
    tieRule: { type: "runoff", days: 3 },
    ...overrides,
  };
  p.rulesPublishedIso = new Date(start - DAY).toISOString();
  p.rulesHash = R.ballotRulesFingerprint(p);
  return p;
}
const wallet = (i) => `__test_wallet_${n}_${i}_${Math.random().toString(16).slice(2)}__`;
function voteMany(p, plan) {
  let i = 0;
  for (const [choice, count] of Object.entries(plan)) {
    for (let k = 0; k < count; k += 1) {
      i += 1;
      assert.equal(castVote({ proposal: p, walletAddress: wallet(i), discordUserId: `9000000000${n}${i}`, choice }).ok, true);
    }
  }
}

describe("the approved game ballot is valid as designed", () => {
  test("seven options, record validation and rule validation both pass", () => {
    const p = gameBallot();
    assert.equal(p.choices.length, 7);
    assert.deepEqual(D.validateProposalRecord(p).errors, []);
    assert.deepEqual(R.validateBallotRules(p).errors, []);
  });
  test("the public rules text states every approved rule before voting", () => {
    const text = R.describeBallotRules(gameBallot()).join(" ");
    for (const phrase of ["One eligible participant, one vote", "most valid votes wins", "At least 10 unique eligible voters",
      "extended once by 7 days", "advisory feedback", "3-day runoff", "advisory"]) {
      assert.ok(text.includes(phrase), phrase);
    }
  });
});

describe("result conditions (plurality, unweighted)", () => {
  test("clear plurality winner, even far below 50%", () => {
    const p = gameBallot();
    voteMany(p, { "Root Glide": 4, "Dig Lew": 3, "Grub Drop": 2, PacMole: 1 });
    const o = computeResults(p).outcome;
    assert.equal(o.status, "winner"); assert.equal(o.winner, "Root Glide"); assert.equal(o.final, false);
  });
  test("exact two-way tie: no winner is picked; runoff between exactly the tied leaders", () => {
    const p = gameBallot();
    voteMany(p, { "Dig Lew": 4, "Tunnel Tap": 4, "Root Glide": 2 });
    const o = computeResults(p).outcome;
    assert.equal(o.status, "tie"); assert.equal(o.winner, undefined);
    assert.deepEqual(o.leaders, ["Dig Lew", "Tunnel Tap"]);
    assert.deepEqual(o.nextStep, { action: "runoff", choices: ["Dig Lew", "Tunnel Tap"], days: 3 });
  });
  test("OA-061: the first-listed option no longer wins a tie silently", () => {
    const p = gameBallot();
    voteMany(p, { "Root Glide": 5, PacMole: 5 });
    const res = computeResults(p);
    assert.equal(res.outcome.status, "tie");
    assert.notEqual(res.outcome.winner, "Root Glide");
  });
  test("three-way tie", () => {
    const p = gameBallot();
    voteMany(p, { "Grub Drop": 4, "Burrow Blaster": 4, "Mole Spades": 4 });
    assert.deepEqual(computeResults(p).outcome.leaders, ["Grub Drop", "Burrow Blaster", "Mole Spades"]);
  });
  test("insufficient turnout: extend once by 7 days", () => {
    const p = gameBallot();
    voteMany(p, { "Root Glide": 6, "Dig Lew": 3 });
    const o = computeResults(p).outcome;
    assert.equal(o.status, "quorum-not-met"); assert.deepEqual(o.nextStep, { action: "extend", days: 7 });
  });
  test("still insufficient after the one extension: advisory feedback, no community decision", () => {
    const base = gameBallot();
    voteMany(base, { "Root Glide": 9 }); // cast before the extension, under the locked rules
    const p = { ...base, quorumRule: { ...base.quorumRule, extensionsApplied: [{ endIso: new Date(Date.parse(base.votingEndIso) + 7 * DAY).toISOString(), reason: "turnout" }] } };
    const o = computeResults(p).outcome;
    assert.equal(o.status, "quorum-not-met"); assert.deepEqual(o.nextStep, { action: "publish-as-advisory-feedback" });
  });
  test("no votes", () => {
    assert.equal(computeResults(gameBallot()).outcome.status, "no-votes");
  });
  test("duplicate votes: the same person voting again (any wallet) counts once, latest choice", () => {
    const p = gameBallot({ quorumRule: { type: "fixed", minVotes: 1 } });
    const w1 = wallet("a"); const w2 = wallet("b");
    castVote({ proposal: p, walletAddress: w1, discordUserId: "777000000000000001", choice: "Dig Lew" });
    castVote({ proposal: p, walletAddress: w1, discordUserId: "777000000000000001", choice: "PacMole" });
    castVote({ proposal: p, walletAddress: w2, discordUserId: "777000000000000001", choice: "Tunnel Tap" });
    const res = computeResults(p);
    assert.equal(res.totalEligibleVotesCast, 1);
    assert.equal(res.outcome.winner, "Tunnel Tap");
  });
  test("result is final only after the effective end, including an applied extension", () => {
    const past = Date.now() - 20 * DAY;
    const p = gameBallot({ votingStartIso: new Date(past).toISOString(), votingEndIso: new Date(past + 7 * DAY).toISOString() });
    assert.equal(R.decideOutcome({ proposal: p, votesByChoice: {}, weightByChoice: {}, voters: 0, threshold: 0.5 }).final, true);
    const ext = { ...p, quorumRule: { ...p.quorumRule, extensionsApplied: [{ endIso: new Date(Date.now() + DAY).toISOString() }] } };
    assert.equal(R.decideOutcome({ proposal: ext, votesByChoice: {}, weightByChoice: {}, voters: 0, threshold: 0.5 }).final, false);
  });
});

describe("weighted versus unweighted", () => {
  test("an unweighted ballot stores weight 1 whatever the caller passes", () => {
    const p = gameBallot({ quorumRule: { type: "fixed", minVotes: 1 } });
    const r = castVote({ proposal: p, walletAddress: wallet("w"), discordUserId: "777000000000000002", choice: "Dig Lew", weight: 11 });
    assert.equal(r.vote.weight, 1);
    assert.equal(computeResults(p).outcome.countBasis, "votes");
  });
  test("a weighted (v1) proposal still applies Vote Fund weight, and counts by weight", () => {
    const p = gameBallot({ allowPurchasedWeight: undefined, decisionRule: "plurality", quorumRule: { type: "fixed", minVotes: 1 } });
    castVote({ proposal: p, walletAddress: wallet("x"), discordUserId: "777000000000000003", choice: "Dig Lew", weight: 5 });
    castVote({ proposal: p, walletAddress: wallet("y"), discordUserId: "777000000000000004", choice: "PacMole" });
    castVote({ proposal: p, walletAddress: wallet("z"), discordUserId: "777000000000000005", choice: "PacMole" });
    const res = computeResults(p);
    assert.equal(res.outcome.countBasis, "weight");
    assert.equal(res.outcome.winner, "Dig Lew"); // 5 weight beats 2 votes: the existing weighted rule, unchanged
  });
  test("the same votes on the unweighted ballot: most voters wins", () => {
    const p = gameBallot({ quorumRule: { type: "fixed", minVotes: 1 } });
    castVote({ proposal: p, walletAddress: wallet("x2"), discordUserId: "777000000000000006", choice: "Dig Lew", weight: 5 });
    castVote({ proposal: p, walletAddress: wallet("y2"), discordUserId: "777000000000000007", choice: "PacMole" });
    castVote({ proposal: p, walletAddress: wallet("z2"), discordUserId: "777000000000000008", choice: "PacMole" });
    assert.equal(computeResults(p).outcome.winner, "PacMole");
  });
});

describe("backward compatibility with v1 proposals", () => {
  test("a v1 proposal (no new fields) resolves to the v1 rules", () => {
    const r = R.resolveBallotRules({ quorumRule: { minVotes: 2 } });
    assert.equal(r.decisionRule, "approval-threshold"); assert.equal(r.allowPurchasedWeight, true); assert.equal(r.tieRule.type, "report");
  });
  test("v1 approval threshold: >50% passes, exactly 50/50 is a reported tie that does not pass", () => {
    const yes = R.decideOutcome({ proposal: { choices: ["Yes", "No"], quorumRule: { minVotes: 1 } }, votesByChoice: { Yes: 2, No: 1 }, weightByChoice: { Yes: 2, No: 1 }, voters: 3, threshold: 0.5 });
    assert.equal(yes.status, "passed"); assert.equal(yes.winner, "Yes");
    const tie = R.decideOutcome({ proposal: { choices: ["Yes", "No"], quorumRule: { minVotes: 1 } }, votesByChoice: { Yes: 1, No: 1 }, weightByChoice: { Yes: 1, No: 1 }, voters: 2, threshold: 0.5 });
    assert.equal(tie.status, "not-passed"); assert.equal(tie.tied, true); assert.equal(tie.winner, null);
  });
  test("every published proposal still passes validation (no rules lock is required without a voting window)", () => {
    for (const p of D.PROPOSALS) {
      assert.deepEqual(D.validateProposalRecord(p).errors, [], p.id);
      assert.deepEqual(R.validateBallotRules(p, D.PROPOSALS).errors, [], p.id);
    }
  });
});

describe("rules cannot change silently after a ballot opens", () => {
  for (const [what, change] of [
    ["the decision rule", (p) => { p.decisionRule = "approval-threshold"; }],
    ["the weighting", (p) => { p.allowPurchasedWeight = true; }],
    ["the quorum", (p) => { p.quorumRule = { ...p.quorumRule, minVotes: 3 }; }],
    ["the tie rule", (p) => { p.tieRule = { type: "report" }; }],
    ["the options", (p) => { p.choices = p.choices.slice(0, 6); }],
    ["the end date", (p) => { p.votingEndIso = new Date(Date.parse(p.votingEndIso) + DAY).toISOString(); }],
  ]) {
    test(`editing ${what} breaks the published fingerprint`, () => {
      const p = gameBallot(); change(p);
      assert.ok(R.validateBallotRules(p).errors.includes("rules_changed_after_publication"));
    });
  }
  test("rules must be published before voting opens", () => {
    const p = gameBallot(); p.rulesPublishedIso = new Date(Date.parse(p.votingStartIso) + 1000).toISOString();
    assert.ok(R.validateBallotRules(p).errors.includes("rules_published_after_voting_opened"));
    const q = gameBallot(); delete q.rulesHash;
    assert.ok(R.validateBallotRules(q).errors.includes("rules_hash_required"));
  });
  test("an applied extension is not a rule change, but must follow the declared policy", () => {
    const p = gameBallot();
    const ok = { ...p, quorumRule: { ...p.quorumRule, extensionsApplied: [{ endIso: new Date(Date.parse(p.votingEndIso) + 7 * DAY).toISOString() }] } };
    assert.deepEqual(R.validateBallotRules(ok).errors, []);
    const wrongLength = { ...p, quorumRule: { ...p.quorumRule, extensionsApplied: [{ endIso: new Date(Date.parse(p.votingEndIso) + 10 * DAY).toISOString() }] } };
    assert.ok(R.validateBallotRules(wrongLength).errors.includes("extension_length_mismatch"));
    const twice = { ...ok, quorumRule: { ...ok.quorumRule, extensionsApplied: [...ok.quorumRule.extensionsApplied, { endIso: new Date(Date.parse(p.votingEndIso) + 14 * DAY).toISOString() }] } };
    assert.ok(R.validateBallotRules(twice).errors.includes("too_many_extensions"));
  });
  test("votes are accepted during an applied extension and refused after it", () => {
    const past = Date.now() - 8 * DAY;
    const base = gameBallot({ votingStartIso: new Date(past).toISOString(), votingEndIso: new Date(past + 7 * DAY).toISOString() });
    assert.equal(castVote({ proposal: base, walletAddress: wallet("e1"), discordUserId: "777000000000000009", choice: "Dig Lew" }).error, "voting_closed");
    const extended = { ...base, quorumRule: { ...base.quorumRule, extensionsApplied: [{ endIso: new Date(past + 14 * DAY).toISOString() }] } };
    assert.equal(castVote({ proposal: extended, walletAddress: wallet("e2"), discordUserId: "777000000000000010", choice: "Dig Lew" }).ok, true);
  });
});

describe("the fingerprint cannot be swapped together with the rules", () => {
  test("internal: rules edited without a new hash are refused at vote time", () => {
    const p = gameBallot(); p.quorumRule = { ...p.quorumRule, minVotes: 2 };
    assert.equal(castVote({ proposal: p, walletAddress: wallet("m1"), discordUserId: "777000000000000020", choice: "Dig Lew" }).error, "rules_fingerprint_mismatch");
  });
  test("internal: rules AND hash replaced after the first vote: every later vote is refused", () => {
    const p = gameBallot();
    assert.equal(castVote({ proposal: p, walletAddress: wallet("l1"), discordUserId: "777000000000000021", choice: "Dig Lew" }).ok, true);
    const lock = computeResults(p).rulesLock;
    assert.equal(lock.rulesHash, p.rulesHash);
    const swapped = { ...p, quorumRule: { ...p.quorumRule, minVotes: 1 } };
    swapped.rulesHash = R.ballotRulesFingerprint(swapped); // the "replace both" attack: source validation passes
    assert.deepEqual(R.validateBallotRules(swapped).errors, []);
    assert.equal(castVote({ proposal: swapped, walletAddress: wallet("l2"), discordUserId: "777000000000000022", choice: "PacMole" }).error, "rules_changed_after_opening");
    assert.notEqual(computeResults(swapped).rulesLock.rulesHash, swapped.rulesHash, "the published lock exposes the swap");
  });
  test("outsider: sha256 of the published canonical text reproduces the fingerprint, with no project code", async () => {
    const { createHash } = await import("node:crypto");
    const p = gameBallot();
    const canonicalText = R.ballotRulesCanonical(p); // what the API publishes as rulesCanonical
    assert.equal(`sha256:${createHash("sha256").update(canonicalText, "utf8").digest("hex")}`, p.rulesHash);
    const parsed = JSON.parse(canonicalText); // and it is readable: the outsider sees exactly which rules were fixed
    assert.deepEqual(parsed.choices, GAMES);
    assert.equal(parsed.rules.allowPurchasedWeight, false);
    assert.equal(parsed.rules.quorumMinVotes, 10);
  });
  test("outsider: a swapped ballot no longer matches the fingerprint posted before opening", () => {
    const posted = gameBallot().rulesHash; // e.g. in the announcement, before voting
    const p = gameBallot(); p.tieRule = { type: "report" }; p.rulesHash = R.ballotRulesFingerprint(p);
    assert.notEqual(p.rulesHash, posted);
  });
});

describe("runoffs", () => {
  function runoffFor(parent, choices, overrides = {}) {
    const start = Date.parse(parent.votingEndIso);
    const p = {
      ...gameBallot(), id: `${parent.id}_runoff`, runoffOf: parent.id, choices,
      votingStartIso: new Date(start).toISOString(), votingEndIso: new Date(start + 3 * DAY).toISOString(),
      tieRule: { type: "report" }, quorumRule: { type: "fixed", minVotes: 10 }, ...overrides,
    };
    p.rulesPublishedIso = new Date(start - 1000).toISOString();
    p.rulesHash = R.ballotRulesFingerprint(p);
    return p;
  }
  test("a runoff between the tied options, 3 days, after the parent closes, same weighting: valid", () => {
    const parent = gameBallot();
    assert.deepEqual(R.validateBallotRules(runoffFor(parent, ["Dig Lew", "Tunnel Tap"]), [parent]).errors, []);
  });
  test("invalid runoffs are refused", () => {
    const parent = gameBallot();
    const errs = (p) => R.validateBallotRules(p, [parent]).errors;
    assert.ok(errs(runoffFor(parent, ["Dig Lew", "Not A Game"])).includes("runoff_choices_not_from_parent"));
    assert.ok(errs(runoffFor(parent, ["Dig Lew", "PacMole"], { allowPurchasedWeight: true })).includes("runoff_weighting_differs_from_parent"));
    const early = runoffFor(parent, ["Dig Lew", "PacMole"]);
    early.votingStartIso = new Date(Date.parse(parent.votingEndIso) - DAY).toISOString();
    assert.ok(errs(early).includes("runoff_starts_before_parent_closes"));
    assert.ok(R.validateBallotRules(runoffFor(parent, ["Dig Lew", "PacMole"]), []).errors.includes("runoff_parent_missing"));
    const noRule = gameBallot({ tieRule: { type: "report" } });
    assert.ok(R.validateBallotRules(runoffFor(noRule, ["Dig Lew", "PacMole"]), [noRule]).errors.includes("parent_has_no_runoff_rule"));
  });
  test("owner limits: same turnout minimum, never extended, ties reported, no runoff of a runoff", () => {
    const parent = gameBallot();
    const errs = (p, ps = [parent]) => R.validateBallotRules(p, ps).errors;
    assert.ok(errs(runoffFor(parent, ["Dig Lew", "PacMole"], { quorumRule: { type: "fixed", minVotes: 5 } })).includes("runoff_quorum_differs_from_parent"));
    assert.ok(errs(runoffFor(parent, ["Dig Lew", "PacMole"], { quorumRule: { type: "fixed", minVotes: 10, extension: { days: 7, max: 1 } } })).includes("runoff_cannot_be_extended"));
    assert.ok(errs(runoffFor(parent, ["Dig Lew", "PacMole"], { tieRule: { type: "runoff", days: 3 } })).includes("runoff_ties_must_be_reported"));
    const first = runoffFor(parent, ["Dig Lew", "PacMole"]);
    const second = runoffFor({ ...first, tieRule: { type: "runoff", days: 3 } }, ["Dig Lew", "PacMole"]);
    assert.ok(errs(second, [parent, { ...first, tieRule: { type: "runoff", days: 3 } }]).includes("runoff_of_a_runoff_not_allowed"));
  });
  test("a runoff short of turnout is published as advisory feedback (no extension)", () => {
    const ro = runoffFor(gameBallot(), ["Dig Lew", "Tunnel Tap"]);
    const o = R.decideOutcome({ proposal: ro, votesByChoice: { "Dig Lew": 5, "Tunnel Tap": 3 }, weightByChoice: { "Dig Lew": 5, "Tunnel Tap": 3 }, voters: 8, threshold: 0.5 });
    assert.equal(o.status, "quorum-not-met"); assert.deepEqual(o.nextStep, { action: "publish-as-advisory-feedback" });
  });
  test("no random or developer tiebreak exists in the module", () => {
    const src = fs.readFileSync(new URL("../../src/mole/governanceRules.js", import.meta.url), "utf8");
    assert.ok(!/Math\.random|randomInt|randomBytes|tiebreak(er)?\s*[:=]/i.test(src));
  });
  test("a tie inside the runoff is reported, never resolved silently", () => {
    const parent = gameBallot();
    const ro = runoffFor(parent, ["Dig Lew", "Tunnel Tap"]);
    const o = R.decideOutcome({ proposal: ro, votesByChoice: { "Dig Lew": 6, "Tunnel Tap": 6 }, weightByChoice: { "Dig Lew": 6, "Tunnel Tap": 6 }, voters: 12, threshold: 0.5 });
    assert.equal(o.status, "tie"); assert.deepEqual(o.nextStep, { action: "report-tie" });
  });
});

describe("Vote Fund weighting is neither previewed nor allocated for an unweighted ballot", () => {
  test("resolveVoteWeightInfo short-circuits before reading contributions or allocating", () => {
    const src = fs.readFileSync(new URL("../../src/mole/web.js", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("export async function resolveVoteWeightInfo"));
    const guard = fn.indexOf("!allowsPurchasedWeight(proposalForWeight)");
    assert.ok(guard > 0);
    assert.ok(guard < fn.indexOf("getUserContributionSummary"), "must return before contributions are read");
    assert.ok(guard < fn.indexOf("allocateVoteWeight"), "must return before any allocation");
  });
});
