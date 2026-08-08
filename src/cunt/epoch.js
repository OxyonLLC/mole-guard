// Weekly CUNT — reference epoch state machine.
//
// THIS IS NOT PRODUCTION CODE AND IT NEVER RUNS ON CHAIN. It is an executable
// specification: a pure, dependency-free model of the Tuesday claim protocol so
// the rules can be attacked in tests before anyone writes Rust. The eventual
// on-chain program must satisfy the same tests in test/cunt/weeklyProtocol.test.mjs.
//
// Design notes that matter, and why:
//
//  * Amounts are BigInt. Token accounting in floating point is how you get
//    0.30000000000000004 of someone's reward. The repo already learned this —
//    src/faucet/amount.js exists for the same reason.
//
//  * A claim is identified by (epoch, claimant) and recorded in a Set. On chain
//    this is NOT a list the program scans — it is a PDA seeded by those two
//    values, and its EXISTENCE is the proof. Creating it twice fails in the
//    runtime before any of our logic runs, which is why INVARIANT 5 is cheap
//    and total rather than something we have to remember to check.
//
//  * There is deliberately NO function that removes tokens from the vault other
//    than by a claim, and none that edits a claim record. §16/§37, and the
//    authority matrix marks both NOBODY. Their absence here is the spec.
//
//  * Time is passed in, never read from a clock. On chain this is
//    Clock::get()?.unix_timestamp; in tests it is an argument. Nothing in the
//    model may depend on "now" implicitly.

export const EPOCH_STATUS = Object.freeze({
  UPCOMING: "UPCOMING",
  OPEN: "OPEN",
  CLOSED: "CLOSED",
  FINALIZED: "FINALIZED",
});

export const REJECT = Object.freeze({
  NO_SUCH_EPOCH: "no_such_epoch",
  NOT_OPEN: "not_open",
  BEFORE_WINDOW: "before_window",
  AFTER_WINDOW: "after_window",
  ALREADY_CLAIMED: "already_claimed",
  BUDGET_EXHAUSTED: "budget_exhausted",
  VAULT_INSUFFICIENT: "vault_insufficient",
  NOT_ELIGIBLE: "not_eligible",
});

class ProtocolError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const big = (v, field) => {
  let n;
  try {
    n = typeof v === "bigint" ? v : BigInt(v);
  } catch {
    throw new TypeError(`${field} must be an integer amount, got ${String(v)}`);
  }
  if (n < 0n) throw new RangeError(`${field} may not be negative`);
  return n;
};

/**
 * A fresh protocol state. `vaultBalance` is what the reward vault PDA holds.
 * Nothing here has an owner or a key — that is the point of a PDA.
 */
export function createState({ vaultBalance = 0n } = {}) {
  return {
    epochs: new Map(),
    claims: new Set(), // "<epoch>:<claimant>" — models the ClaimRecord PDA
    vaultBalance: big(vaultBalance, "vaultBalance"),
    totalClaimed: 0n,
  };
}

/**
 * Fund the vault. Human-authorised on purpose: funding can only ever increase
 * what participants can claim (§16, authority matrix `fund_tuesday_vault`).
 * There is no matching withdraw — that absence is deliberate.
 */
export function fundVault(state, amount) {
  const a = big(amount, "amount");
  state.vaultBalance += a;
  return state.vaultBalance;
}

export function createEpoch(state, { epochNumber, startTs, endTs, rewardBudget, rewardPerClaim }) {
  if (!Number.isInteger(epochNumber) || epochNumber < 1) {
    throw new TypeError("epochNumber must be a positive integer");
  }
  if (state.epochs.has(epochNumber)) throw new Error(`epoch ${epochNumber} already exists`);
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) throw new TypeError("timestamps must be numbers");
  if (endTs <= startTs) throw new RangeError("epoch window must end after it starts");

  const budget = big(rewardBudget, "rewardBudget");
  const perClaim = big(rewardPerClaim, "rewardPerClaim");
  if (perClaim === 0n) throw new RangeError("rewardPerClaim must be greater than zero");
  if (perClaim > budget) throw new RangeError("rewardPerClaim may not exceed the epoch budget");

  const epoch = {
    epochNumber,
    startTs,
    endTs,
    rewardBudget: budget,
    rewardPerClaim: perClaim,
    remainingBudget: budget,
    claimsCompleted: 0,
    uniqueClaimers: 0,
    status: EPOCH_STATUS.UPCOMING,
  };
  state.epochs.set(epochNumber, epoch);
  return epoch;
}

/**
 * Status derived from the clock, not from an operator pressing a button.
 * The authority matrix marks open_epoch/close_epoch as PROGRAM_PDA precisely so
 * a missed press cannot cancel everyone's week, and an early press cannot
 * become a denial-of-claim power.
 */
export function statusAt(epoch, nowTs) {
  if (epoch.status === EPOCH_STATUS.FINALIZED) return EPOCH_STATUS.FINALIZED;
  if (nowTs < epoch.startTs) return EPOCH_STATUS.UPCOMING;
  if (nowTs >= epoch.endTs) return EPOCH_STATUS.CLOSED;
  return EPOCH_STATUS.OPEN;
}

const claimKey = (epochNumber, claimant) => `${epochNumber}:${claimant}`;

export function hasClaimed(state, epochNumber, claimant) {
  return state.claims.has(claimKey(epochNumber, claimant));
}

/**
 * The Tuesday claim. Returns the amount paid, or throws a ProtocolError whose
 * `.reason` is one of REJECT.
 *
 * `isEligible` is injected rather than assumed: eligibility rules are NOT
 * decided yet (§24/§25), and baking one in here would quietly make it look
 * settled.
 */
export function claim(state, { epochNumber, claimant, nowTs, isEligible = () => true }) {
  const epoch = state.epochs.get(epochNumber);
  if (!epoch) throw new ProtocolError(REJECT.NO_SUCH_EPOCH);
  if (!claimant || typeof claimant !== "string") throw new TypeError("claimant must be an address string");

  const status = statusAt(epoch, nowTs);
  if (status === EPOCH_STATUS.UPCOMING) throw new ProtocolError(REJECT.BEFORE_WINDOW);
  if (status === EPOCH_STATUS.CLOSED) throw new ProtocolError(REJECT.AFTER_WINDOW);
  if (status === EPOCH_STATUS.FINALIZED) throw new ProtocolError(REJECT.NOT_OPEN);

  // INVARIANT 5 — one claim per identity per epoch. On chain the ClaimRecord
  // PDA's existence enforces this in the runtime; here the Set models it.
  if (hasClaimed(state, epochNumber, claimant)) throw new ProtocolError(REJECT.ALREADY_CLAIMED);

  if (!isEligible(claimant, epoch)) throw new ProtocolError(REJECT.NOT_ELIGIBLE);

  // INVARIANT 6 — the epoch cannot distribute more than its authorized budget.
  // Checked BEFORE any mutation so a rejected claim leaves no trace.
  if (epoch.remainingBudget < epoch.rewardPerClaim) throw new ProtocolError(REJECT.BUDGET_EXHAUSTED);

  // The vault is a separate constraint from the budget: an epoch may be
  // authorized to pay more than the vault actually holds.
  if (state.vaultBalance < epoch.rewardPerClaim) throw new ProtocolError(REJECT.VAULT_INSUFFICIENT);

  epoch.remainingBudget -= epoch.rewardPerClaim;
  state.vaultBalance -= epoch.rewardPerClaim;
  state.totalClaimed += epoch.rewardPerClaim;
  epoch.claimsCompleted += 1;
  epoch.uniqueClaimers += 1; // equal by construction — INVARIANT 5 guarantees it
  state.claims.add(claimKey(epochNumber, claimant));

  return epoch.rewardPerClaim;
}

/**
 * Finalize a closed epoch. Unclaimed budget is released back — it was only ever
 * *authorized*, not spent (§7's "released does not mean dumped into wallets").
 * Finalizing is idempotent-safe: it throws rather than double-releasing.
 */
export function finalizeEpoch(state, { epochNumber, nowTs }) {
  const epoch = state.epochs.get(epochNumber);
  if (!epoch) throw new ProtocolError(REJECT.NO_SUCH_EPOCH);
  if (epoch.status === EPOCH_STATUS.FINALIZED) throw new Error(`epoch ${epochNumber} already finalized`);
  if (statusAt(epoch, nowTs) !== EPOCH_STATUS.CLOSED) throw new ProtocolError(REJECT.NOT_OPEN);

  const unclaimed = epoch.remainingBudget;
  epoch.status = EPOCH_STATUS.FINALIZED;
  return { unclaimed, distributed: epoch.rewardBudget - unclaimed };
}

/** Total ever distributed. Used by tests to assert conservation. */
export function accounting(state) {
  let authorized = 0n;
  let remaining = 0n;
  for (const e of state.epochs.values()) {
    authorized += e.rewardBudget;
    remaining += e.remainingBudget;
  }
  return { authorized, remaining, distributed: authorized - remaining, totalClaimed: state.totalClaimed };
}

export { ProtocolError };
