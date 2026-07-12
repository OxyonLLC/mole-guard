// WinLEW Governance Module v1 — mutable vote storage and server-side result
// computation. Backed by src/mole/storage.js's Mongo-synced managed-JSON
// pattern (the same one sessions/wallet-links already use), storing under
// 'governance_votes.json'. See docs/governance-v1.md.
//
// Vote records are keyed by wallet address within a proposal, which makes
// "one wallet, one vote, latest choice wins" true by construction — a
// second vote from the same wallet simply overwrites the object at that
// key, there is no separate duplicate-detection step to get wrong.
//
// Every read/write here happens synchronously within a single Express
// request handler with no `await` between the read and the write, so a
// same-process race between two near-simultaneous requests for the same
// wallet cannot interleave (Node's single-threaded run-to-completion
// semantics) — the same reasoning src/quiz/db.js's mutateDb() already
// relies on for its own file-backed mutations.
import { readJson, writeJson } from "./storage.js";
import {
  VOTABLE_STATUSES,
  computeApprovalThreshold,
  getProposalById,
} from "./governanceData.js";

const VOTES_FILE = "governance_votes.json";

function readAllVotes() {
  return readJson(VOTES_FILE, {});
}

function writeAllVotes(votes) {
  writeJson(VOTES_FILE, votes);
}

function nowIso() {
  return new Date().toISOString();
}

/**
 * Casts (or updates) a vote. Caller must have already resolved walletAddress
 * server-side (never from the client) and already checked eligibility for
 * THIS proposal — this function re-checks the voting window and the choice
 * validity itself as a second, independent guard, but does not re-check
 * token balance (that's an RPC call; the caller owns that check and its
 * caching).
 */
function castVote({ proposal, walletAddress, discordUserId, choice }) {
  if (!proposal) return { ok: false, error: "proposal_not_found" };
  if (!VOTABLE_STATUSES.includes(proposal.status)) {
    return { ok: false, error: "voting_not_open" };
  }
  const now = Date.now();
  if (proposal.votingStartIso && now < Date.parse(proposal.votingStartIso)) {
    return { ok: false, error: "voting_not_started" };
  }
  if (proposal.votingEndIso && now > Date.parse(proposal.votingEndIso)) {
    return { ok: false, error: "voting_closed" };
  }
  if (!Array.isArray(proposal.choices) || !proposal.choices.includes(choice)) {
    return { ok: false, error: "invalid_choice" };
  }
  if (!walletAddress) return { ok: false, error: "wallet_required" };

  const votes = readAllVotes();
  if (!votes[proposal.id]) votes[proposal.id] = {};
  const existing = votes[proposal.id][walletAddress];
  const record = {
    choice,
    discordUserId: String(discordUserId || ""),
    castAtIso: existing?.castAtIso || nowIso(),
    updatedAtIso: nowIso(),
  };
  votes[proposal.id][walletAddress] = record;
  writeAllVotes(votes);

  return { ok: true, vote: { choice: record.choice, castAtIso: record.castAtIso, updatedAtIso: record.updatedAtIso } };
}

/** Read-only — a single wallet's own vote on one proposal (never another wallet's). */
function getWalletVote(proposalId, walletAddress) {
  if (!walletAddress) return null;
  const votes = readAllVotes();
  return votes[proposalId]?.[walletAddress] || null;
}

/**
 * Server-calculated, aggregate-only results. Never returns a per-wallet
 * choice mapping — that would violate the private-individual-choice /
 * public-aggregate privacy rule. Callers that need "did wallet X vote"
 * must call getWalletVote() for that ONE wallet specifically (used only
 * for the "my vote" endpoint, scoped to the authenticated caller).
 */
function computeResults(proposal) {
  if (!proposal) return null;
  const votes = readAllVotes()[proposal.id] || {};
  const entries = Object.values(votes);
  const votesByChoice = {};
  for (const choice of proposal.choices || []) votesByChoice[choice] = 0;
  for (const entry of entries) {
    votesByChoice[entry.choice] = (votesByChoice[entry.choice] || 0) + 1;
  }
  const totalEligibleVotesCast = entries.length;

  const percentByChoice = {};
  for (const [choice, count] of Object.entries(votesByChoice)) {
    percentByChoice[choice] = totalEligibleVotesCast > 0 ? Number(((count / totalEligibleVotesCast) * 100).toFixed(2)) : 0;
  }

  const minVotesForQuorum = Number(proposal.quorumRule?.minVotes || 0);
  const quorumMet = totalEligibleVotesCast >= minVotesForQuorum;

  const threshold = computeApprovalThreshold(proposal);
  const topChoice = Object.entries(votesByChoice).sort((a, b) => b[1] - a[1])[0];
  const topChoiceShare = totalEligibleVotesCast > 0 && topChoice ? topChoice[1] / totalEligibleVotesCast : 0;
  const approvalPassed = quorumMet && topChoiceShare > threshold;

  return {
    totalEligibleVotesCast,
    votesByChoice,
    percentByChoice,
    quorumMet,
    quorumMinVotes: minVotesForQuorum,
    approvalThreshold: threshold,
    approvalPassed,
    weightingMethod: proposal.votingMethod,
    dataLastUpdatedIso: nowIso(),
  };
}

/** Re-fetches the live proposal + live results together, by id. */
function getLiveProposalResults(id, proposals) {
  const proposal = getProposalById(id, proposals);
  if (!proposal) return null;
  return computeResults(proposal);
}

export {
  castVote,
  getWalletVote,
  computeResults,
  getLiveProposalResults,
  readAllVotes,
};
