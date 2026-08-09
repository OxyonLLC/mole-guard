# Multisig Design (§18, §50)

**Status: DESIGNED, NOT CREATED.** No multisig exists on any network.

Six authority-matrix rows assume one. This closes the design half of that gap.

---

## 1. The distinction that decides everything

Owner's answer 2026-08-08: signers would be *"me, the dev"*, with a **separate
wallet** for the second key.

The separate wallet is a real improvement and worth doing. But it is worth
being exact about what it buys, because the two things get conflated and only
one of them can be published:

| | Protects against | Does the separate wallet help? |
|---|---|---|
| **Key-security multisig** | one key stolen, one key lost, one machine compromised | **Yes — completely** |
| **Governance multisig** | one *person* acting unilaterally | **No — not at all** |

If both keys are held by the same person, no arrangement of them prevents that
person from signing twice. N keys, one human, one decision.

**That is fine.** Key-security is the more likely failure by a wide margin — a
compromised laptop is a far more probable way to lose a treasury than a founder
deciding to take it. A 2-of-3 the owner fully controls is a genuine and
worthwhile upgrade on a single key.

**What is not fine is describing it as the other thing.** §43 forbids
manufactured decentralisation. "Treasury secured by 2-of-3 multisig" reads to
almost everyone as *distributed control*. If one person holds every key, the
honest sentence is:

> "The treasury is held in a 2-of-3 multisig. All three keys are currently
> controlled by the project owner on separate devices, so this protects against
> key loss and device compromise — not against the owner."

If that sentence is unacceptable to publish, the fix is a genuinely independent
signer, not a softer sentence.

## 2. Recommended: 2-of-3

| Key | Held by | Stored on |
|---|---|---|
| **A** | owner | hardware wallet, daily-use device |
| **B** | owner | **separate wallet on separate hardware**, offline, not the serving machine |
| **C** | owner | third device or a sealed offline backup, offsite |

**2-of-3, not 2-of-2.** A 2-of-2 has no recovery: lose either key and the
treasury is frozen permanently. 2-of-3 survives losing any one key, which is
the failure this is mostly defending against.

### The one hard rule about the third key

**Key C must not live on the serving machine**, and must not be an existing
system/automation wallet.

That was the specific problem with *"we could use the system wallets"*: those
keys already exist, already sit on the machine that runs the bots, and are used
by automation. Reusing one means an attacker who compromises that machine
obtains **two signatures at once** — which is precisely the event a multisig
exists to survive. It converts a 2-of-3 into a 1-of-1 for anyone who gets in.

## 3. Two different multisigs are needed

This is a technical finding, not a preference. Verified against
`@solana/spl-token`:

### SPL Token native multisig — for token authorities

`createInitializeMultisigInstruction` exists in the **SPL Token program
itself**. No external program, no upgrade authority, no additional trust.

Verified offline (no funds needed):

```
program              SPL Token (native)
account size         355 bytes
threshold m=2        encodes correctly with 3 signers
rent-exempt cost     0.00336168 SOL, one-off
max signers          11
```

It can hold **mint authority** and **freeze authority** directly, which are the
two most dangerous token-level powers.

**But it only authorises SPL Token instructions.** It cannot approve a program
upgrade, manage an LP position, or sign an arbitrary transaction.

### General-purpose multisig — for everything else

Program upgrade authority, LP management and treasury transfers of anything
that is not a plain SPL transfer need a general-purpose multisig (Squads is the
usual Solana choice).

**Not verified here** — it is third-party software and would need its own
review before holding value. Recorded as a decision, not a recommendation.

### Which covers what

| Authority | Multisig type |
|---|---|
| Mint authority | SPL native — then **revoked entirely** after genesis |
| Freeze authority | never set (§21) — no multisig needed |
| Community treasury | SPL native — a **token account at `13Cr…CUNT` owned by the multisig** (§4a) |
| Tuesday vault funding | SPL native |
| LP position | general-purpose |
| Program upgrade | general-purpose — the most powerful row |
| Registration authority | general-purpose |

## 4. Enforcement — PROVEN 2026-08-08

Run, not reasoned about. §60's exit criterion was **a failed M−1 attempt**, and
that is what this is.

**Environment:** a **local validator** (`solana-test-validator` **4.1.1**), not
devnet. Devnet's faucet returned 429 repeatedly and Alchemy devnet 403. The
substitution is arguably an improvement: the local validator runs **4.1.1**,
while devnet runs **4.2.0-rc.0** — a release candidate *ahead* of mainnet's
**4.1.0**. Throwaway keys, ledger destroyed afterwards.

| # | Test | Result |
|---|---|---|
| 1 | Create 2-of-3 | `m=2`, `n=3`, initialized |
| 2 | Mint authority = the multisig | ✓, freeze authority `None` at creation (§21) |
| 3 | **ONE of three signers mints** | **REJECTED**, supply stayed 0 |
| 4 | **TWO of three (A+B) mints** | **ACCEPTED**, supply 1 |
| 5 | **A different pair (B+C) mints** | **ACCEPTED**, supply 2 |
| 6 | Revoke mint authority, then mint | **REJECTED** |

### Why it was rejected matters as much as that it was

A generic "simulation failed" proves nothing — it could be a fee, a blockhash,
a malformed account. The program logs were read:

```
Program TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA invoke [1]
Program log: Error: MissingRequiredSignature
Program ...failed: missing required signature for instruction
```

That is the **SPL Token program itself** refusing for the **correct reason**.

Test 5 matters independently: it shows *any* two signers work, not just the
first two. A design where only one specific pair functions would have passed
test 4 and still been broken.

Test 6 was not planned and proves a second gate item: **mint authority
revocation actually works**, and minting is impossible afterwards.

### What this does NOT prove

**Our multisig does not exist.** Three real keys on three devices have not been
created on any network. This proves the *mechanism* enforces — not that we have
configured one. The gate item is `partial`, not `done`, for exactly that
reason.

## 4a. The treasury keeps its vanity address — PROVEN 2026-08-08

`13Cr…CUNT` was recorded as `custody: SINGLE_KEY`, a MEDIUM finding. The
obvious fix — "migrate it to a multisig later" — **is not available**: migrating
means moving funds to a *different* address, which discards the vanity.

The real fix is to create an SPL **token account at that address** whose `owner`
field is the 2-of-3. The vanity keypair signs `SystemProgram.createAccount`
once and is then inert, exactly like a mint keypair.

Run on a local validator, logs read rather than inferred:

| # | Test | Result |
|---|---|---|
| 1 | Token account created **at** the vanity address | ✓ not an ATA |
| 2 | Owner is the 2-of-3 multisig | ✓ |
| 3 | **The vanity key tries to spend** | **REJECTED** — `Error: owner does not match` (`0x4`) |
| 4 | One of three signers spends | **REJECTED** — `MissingRequiredSignature` |
| 5 | A different pair (B+C) spends | **ACCEPTED** |

This **closes** the finding rather than mitigating it: the key stops mattering
instead of being better guarded.

Two caveats that must travel with the decision:

- A token account is **mint-specific**. This address holds `$CUNT` and nothing
  else — no SOL, no other tokens. A general wallet here would mean keeping the
  key forever, which reopens the finding.
- It is **not an ATA**. Senders must use this literal address; anything
  deriving an ATA from the multisig computes a different one.

## 5. Sequence

The full procedure is **`CUNT-KEY-CEREMONY.md`**, with `npm run
cunt:multisig-verify` checking each step. In outline:

1. Create the three keys **on three devices**. Never all on one machine, even
   temporarily — and never all from one seed phrase at different derivation
   paths, which looks unrelated on-chain and is a 1-of-1.
2. `check` the three public keys: off-curve (a PDA silently makes this a
   2-of-2), near-duplicates, and reuse of any WinLEW address.
3. `possession` — prove each device can actually sign. An address written down
   is not a key you can use.
4. `plan` — measure loss **and** compromise separately. Two keys in one place
   fails both.
5. Test recovery from the backup **before** it matters (§59).
6. Create the multisig, then the treasury token account at `13Cr…CUNT`.
7. **Migrate the treasury designation before funding**, not after.
8. Publish the arrangement, including who holds what, per §19.

Steps 6–8 are mainnet actions and stay behind the §61 gate. Steps 1–5 sign
nothing on-chain and can be done at any time.

## 6. Settled: this is key-security only

Owner, 2026-08-08: **"it's just me, no dev."**

So all three keys are held by one person. That closes the question in §1 and
fixes the disclosure:

> **This is a key-security multisig, not a governance one.** It protects
> against key loss, key theft and device compromise. It does not protect
> against the owner, and must never be published as distributed control.

**Independent signers: 0.** That is recorded in the manifest as a number rather
than as prose, so adding one is a deliberate change rather than a gradual
reinterpretation.

It is still worth building. A single key is one bad laptop away from losing the
treasury; a 2-of-3 across three devices is not. That is the realistic threat,
and this closes it.

## 7. Open

- Whether to introduce a genuinely independent signer later. Only then may
  `control_model` change from `KEY_SECURITY_ONLY`, and only then may the
  disclosure sentence be rewritten.
- Whether to adopt Squads for the general-purpose role, and reviewing it if so.
- 2-of-3 now; revisit 3-of-5 if the signer set ever becomes genuinely
  independent.
