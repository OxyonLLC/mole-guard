# CUNT Security Model

**Status: INCUBATION.** No token, no program, no pool, no funds at risk *in
$CUNT*. Several surfaces below are shared with $WinLEW, which **does** hold
value today — where that is true it is said explicitly, because a finding that
is theoretical for CUNT may be live for WinLEW.

Assessed 2026-08-08 against the repository, the chain and the running system.
Everything is evidence-based; where something could not be verified from this
machine it says so.

---

## 1. Severity scale

| | Meaning |
|---|---|
| **CRITICAL** | Funds or keys can be taken now, or a secret is already exposed |
| **HIGH** | A realistic path to loss, or a control the sprint explicitly requires that is absent |
| **MEDIUM** | Real weakness, currently bounded by something circumstantial (e.g. "the account is empty") |
| **LOW** | Defence-in-depth, or a weakness with no plausible path today |

A MEDIUM that is bounded only by "it holds nothing yet" becomes HIGH or
CRITICAL on the day it is funded. Those are marked **⏳**.

## 2. Summary

**No CRITICAL findings.** No private key is exposed, no live transaction has
been made, and both banked vanity addresses were re-checked on-chain and remain
unclaimed.

| Surface | Severity | One line |
|---|---|---|
| CI/CD | ~~HIGH~~ **CLOSED 2026-08-08** | Workflow added: secret scan, full test suite, dependency audit, on every push. |
| Dependencies | ~~HIGH~~ **CLOSED 2026-08-08** | 26 → 11 advisories, high 12 → 4. Remainder accepted in writing and gate-enforced. |
| Program upgrade authority | **HIGH** | Structurally dominates every other control. |
| Treasury custody | MEDIUM ⏳ | One key, one machine. Empty today. |
| Mint keypair | MEDIUM | Squat window between grinding and minting. |
| Backend availability | MEDIUM | A single ngrok tunnel is the entire backend's reachability. Demonstrated down today. |
| Registration authority | MEDIUM | Can admit sybils silently. |
| Vanity grinder | LOW | Official Anza CLI; no custom crypto. |
| Vanity user service | **ASSESSED 2026-08-08 — DO NOT BUILD AS DESCRIBED** | The construction that would make it safe does not exist on Ed25519. See `CUNT-VANITY-SERVICE-THREAT-MODEL.md`. |
| Bot | LOW | Holds no treasury key; reports rather than enforces. |
| Website | LOW | Static; all state comes from the API. |
| Deployment keys | LOW | On ext4, mode 600, outside the repo. |
| RPC | LOW | Read-only; no key ever transmitted. |
| Multisig | **DOES NOT EXIST** | Assumed by six authority-matrix rows. |

---

## 3. HIGH findings

### 3.1 ~~There is no CI~~ — CLOSED 2026-08-08

**Resolved.** `.github/workflows/ci.yml` now runs on every push and pull
request: a secret scan, the full test suite plus `modules:validate`, and a
dependency audit.

Three properties worth recording, each guarded by
`test/ci/workflowHygiene.test.mjs`:

- **Least privilege** — `permissions: contents: read`, so the write-capable
  default token is never handed to a job.
- **No secrets** — no step references `secrets.*`. These checks run on public
  code; a CI job holding a credential is a place one can leak from.
- **No third-party actions** — only `actions/checkout` and
  `actions/setup-node`. The secret scanner is our own dependency-free script,
  and its job deliberately has **no `npm ci`**, so a malicious package install
  cannot compromise the job that looks for leaked keys.

The scanner (`npm run scan:secrets`) reports rule name and location only and
**never prints matched text** — a scanner that echoes a secret into a public
build log has published the thing it guards. A test asserts no `console.log`
interpolates a match.

Building it found something worth keeping: the first version flagged **219
false positives** on a clean repository, because it treated any 60+ character
base58 run as a possible key — and a Solana **transaction signature is also 64
bytes**, hence also ~88 base58 characters. Length cannot separate a signature
from a secret key. That rule was removed rather than tuned; secrets are caught
by variable name and by filename shape (`solana-keygen grind` names its output
after the pubkey, so a live mint key lands as an ordinary-looking `.json`).

Verified by planting a keypair file, an inline 64-byte array and a quoted
mnemonic: all caught, nothing leaked into the output.

The original finding is preserved below because the reasoning still applies to
anything CI does not yet cover.

> **(Original finding.)** Nothing ran automatically on push. §56 asks for checks
> on secret files, key patterns, mnemonics, test failures, static analysis,
> dependency vulnerabilities and tokenomics invariants. All of those existed as
> code and none was enforced — the only thing between a keypair and a public
> repo was `.gitignore` plus manual review. That worked, and "it worked because
> someone checked" is not a control.

**Still not covered:** static analysis and formatting (§56) — no linter is
installed, and adding one is a separate decision.

### 3.2 ~~Dependency advisories~~ — CLOSED 2026-08-08

**Resolved.** 26 → 11 advisories, high 12 → 4. `axios` was removed entirely as
an unused direct dependency, non-breaking patches were applied, and the four
remaining highs are accepted in writing and enforced by `npm run audit:gate`.
Full detail in [`CUNT-DEPENDENCY-REVIEW.md`](CUNT-DEPENDENCY-REVIEW.md),
including the finding that `npm audit fix --force` would DOWNGRADE
@solana/web3.js from 1.98.4 to 0.0.3 while reporting a security improvement.

The original finding follows.

#### (Original) 26 advisories, of which 12 high

Measured with `npm audit`, not assumed. 0 critical, 12 high, 14 moderate.
**Five are direct dependencies**, not transitive.

The one worth naming:

> **`bigint-buffer` — buffer overflow via `toBigIntLE()`.**

Reachability was checked rather than assumed. The exact chain:

```
the-mole-guard
└─┬ @solana/spl-token@0.4.14        ← DIRECT dependency
  └─┬ @solana/buffer-layout-utils@0.2.0
    └── bigint-buffer@1.1.5          ← the advisory
```

and `buffer-layout-utils/lib/*/bigint.js` is exactly the module that decodes
u64/u128 fields — token amounts and balances. `@solana/spl-token` is used by
the faucet for real transfers today, so this is not a dormant transitive
package: it is in the live path every time a balance is parsed. It is the
advisory on this list with the most direct relationship to what the code does.

Others of note: `lodash` code injection via `_.template`, `ws` uninitialized
memory disclosure, `axios` NO_PROXY bypass, `http-proxy-middleware` multipart
field injection.

**This is live for $WinLEW today**, not just future CUNT — the faucet holds a
funded keypair and runs on these packages.

**Mitigation:** §57 asks for a documented dependency review with pinned
production versions. Do that before the program work, not after. Note §57's own
warning too: do not blind-upgrade during security-sensitive work — each of
these needs checking for a breaking change in the Solana packages.

### 3.3 Upgrade authority dominates every other control

Covered in full in `CUNT-AUTHORITY-MATRIX.md` §2.1 and repeated here because a
security model that omitted it would be misleading.

Every `PROGRAM_PDA` guarantee is a guarantee about *the currently deployed
bytecode*. "No human can empty the Tuesday vault" means "no human can empty it
without first upgrading the program."

**Mitigation:** the §50 lifecycle — developer → multisig → restricted — is the
real decentralisation timeline, and upgrade authority must be the most tightly
held key in the project. Do **not** make the program immutable before it is
tested: an immutable program with a claim bug strands the funds permanently.

---

## 4. MEDIUM findings

### 4.1 Treasury custody is one key on one machine ⏳

`13CrW3Tc…X3CUNT` — the designated Community CUNT treasury — is a single
keypair. Loss of that key loses the designation; theft of it would eventually
mean theft of the community allocation.

MEDIUM **only** because it holds nothing. It becomes CRITICAL the moment it is
funded.

**Mitigation:** §18's multisig, established **before** funding. Moving a funded
treasury is strictly riskier than re-pointing an empty designation.

### 4.2 The mint keypair's generate→mint window

A mint keypair only makes an address exist — mint and freeze authority are
separate pubkeys chosen at creation, so a leaked mint key cannot mint or freeze
anything. The real risk is **address squatting**: anyone who derives the key
before the mint is created can create it first and own the address.

Both banked keys have been idle since 2026-08-07 and were re-verified unclaimed
today.

**Mitigation:** grind → create the mint **in one session**. Do not grind in
September and mint in October. Never reuse a mint keypair for anything else; it
signs one transaction in its life.

### 4.3 The whole backend hangs off one ngrok tunnel

Not theoretical — demonstrated today. The Discord verification flow failed with
`ERR_NGROK_8012` because Node was not yet listening on `localhost:8787`, and
every `/api/*` path on `winlew.co` returns 404 by design: the only route to the
backend is `/verify/api-proxy.php` forwarding to the tunnel.

So the tunnel, the PHP proxy and one Node process are a **three-link chain with
no redundancy**, and the site's live data, verification and claims all depend on
all three.

For $CUNT this matters more than for a static page: a Tuesday claim window is
24 hours, and an outage inside it costs people a claim they cannot get back.

**Mitigation (design note, not this sprint):** claims must be **on-chain
transactions signed by the user**, not API calls through this chain. If the
website is down and the program is up, a claim must still be possible. That is
an argument for the program-enforced design and against any claim path that
routes through our infrastructure.

### 4.4 The registration authority can admit sybils

Created by the verified-wallet decision. It cannot mint, move or steal, but it
can exclude a real participant and — more importantly, because it is silent —
admit fabricated identities.

**Mitigation:** multisig, plus a **publicly auditable registry** so an
implausible burst of registrations is visible to everyone rather than only to
us.

### 4.5 The serving machine may run older code

The watchdog has previously been observed running from a separate, older
checkout. Could not be verified from this machine.

If true generally, security fixes merged to `main` do not necessarily reach the
running system, and "we fixed that" can be true of the repo and false of
production.

**Mitigation:** verify what commit each pm2 process is actually running before
relying on any fix. The deploy runbook's post-restart checks exist for this.

---

## 5. LOW findings, and what is already right

**The vanity grinder is not ours.** Both keys came from Anza's `solana-keygen`.
The 2022 Profanity disaster — 32 bits of entropy, every address brute-forceable,
~$3.3M drained — happened because a project used a *custom* generator. Using
the official CLI is the mitigation, and there is no bespoke key-generation code
in this repo to review.

**Key storage is correct, for a non-obvious reason.** Keys live at
`~/winlew-vanity/` on ext4, dir 700, files 600. They are deliberately **not**
in the repo, and specifically not in the `vanity/secrets/` layout §3 proposes —
because this repo sits on `/mnt/c`, where **`chmod` is a no-op**: `chmod 600`
reports `777`. An in-repo secrets directory would be world-readable while
appearing protected. This is the single most valuable local detail in this
document.

**No secret material in git.** Verified: no keypair-shaped byte arrays in
tracked files (the only 64-byte arrays are RIPEMD-160 tables in bundled
third-party JS), no grind-output `.json`, and the two public addresses appear
only in an internal doc.

**The bot cannot lose funds.** It holds no treasury key, it is not registered,
and §29 confines it to reporting. If it is compromised it can lie to users —
which is a reputational problem, not a financial one — and the chain remains the
record.

**No admin panel.** No `/admin` routes exist. There is no privileged web
surface to attack.

**RPC never sees a key.** All signing is local; RPC transports signed
transactions only. No mainnet financial transaction has been made this sprint.

---

## 6. The vanity wallet service — assessed, and recommended against

Full analysis in [`CUNT-VANITY-SERVICE-THREAT-MODEL.md`](CUNT-VANITY-SERVICE-THREAT-MODEL.md).

The hoped-for mitigation was "user-supplied entropy the server never learns" —
split-key generation, the construction that makes paid vanity services
defensible on Bitcoin. **It does not transfer to Solana.** On secp256k1 the
private key IS the scalar, so a user secret and a service offset combine into a
usable key the service never sees. On Ed25519 the importable private half is a
32-byte SEED and the signing scalar is a one-way hash of it, so the combined
scalar has no seed and no standard wallet can import the result.

Consequence, and it is structural rather than an implementation detail:

> **If we perform the computation, we hold the key.**

So "careful custodial" is the only custodial option, and it still means holding
customer keys — with a blast radius that grows with every sale and never
shrinks. Recommendation is to sell the **grinder**, not the key: client-side
generation, open source, nothing transmitted.

A test asserts the structural facts the finding rests on, so if Solana's key
format ever changes the conclusion is revisited rather than silently
inherited.

## 7. Before mainnet

Security preconditions, feeding `CUNT-MAINNET-GATE.md`:

1. ~~CI running tests, `npm audit` and a secret scan on every push.~~ **DONE.**
   Gate ratcheted from `critical` to high-with-written-exceptions.
2. ~~Dependency review complete, production versions pinned.~~ **DONE.**
   `bigint-buffer` chain remains unresolved upstream and is accepted in
   writing — re-check whenever @solana/spl-token publishes.
3. Multisig created and **tested** — six authority rows assume something that
   does not exist.
4. Treasury migrated to multisig **before** funding.
5. Mint created in the same session as the grind that produced it.
6. Freeze authority set to `None` at creation.
7. Mint authority revoked after genesis and verified on-chain.
8. Registration registry publicly auditable.
9. Program tested on devnet against the full Phase F list, including the
   Solana-runtime attacks the off-chain model cannot cover — wrong mint, fake
   token accounts, missing signer checks, account-ownership confusion, rent
   exemption, compute exhaustion, CPI reentrancy.
10. Independent external review. **Never** describe an internal review as a
    third-party audit (§38).
