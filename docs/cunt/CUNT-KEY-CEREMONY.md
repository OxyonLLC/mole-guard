# Key Ceremony (§18, §50, §59)

**Status: NOT PERFORMED.** No key exists. This is the procedure, not a record.

Four secrets, three devices, one afternoon. Everything here is verifiable by a
tool that never sees a private key: `npm run cunt:multisig-verify`.

---

## 0. The rule the whole ceremony exists to protect

> **Each key is generated ON the device that will hold it. Never all on one
> machine, even temporarily.**

A 2-of-3 whose three keys were born in one process, on one laptop, in one
sitting has never once existed as a 2-of-3. For the length of that window it
was a 1-of-1, and the window is the part attackers care about.

This is also why **nobody generates these for you** — not a script, not an
agent, not GeoWallet. A hardware wallet creates its seed *inside the device*
and never exports it. If a phrase is generated elsewhere and typed in, the
device's only real property has been thrown away before it was used once.

`src/scripts/cunt-multisig-verify.js` is enforced read-only by a test: it may
not reference `Keypair.generate`, `secretKey`, `sendTransaction` or
`createMultisig`. It cannot create your keys even by accident.

## 1. What you are making

| # | Key | Where it is generated | Kept |
|---|---|---|---|
| 1 | **Signer A** | on the hardware wallet | forever |
| 2 | **Signer B** | on a second, separate device | forever |
| 3 | **Signer C** | third device, or `solana-keygen new` on an offline machine | forever |
| 4 | **Hot wallet** | anywhere; trivial balance | rotatable |

Plus three keypairs that are **created and then irrelevant** — the mint, the
multisig account, and the treasury token account. Their private keys stop being
able to authorise anything the moment the account is initialised, which is why
vanity addresses are safe *there* and nowhere else.

**Three phrases, not six.** The same three signers serve both the SPL native
multisig and the general-purpose one. With `independent_signers: 0`, separate
signer sets buy nothing against the real threat.

### The shortcut that ruins it

**Do not derive the three signers from one seed phrase at different derivation
paths.** The addresses look unrelated on-chain, which is exactly what makes it
feel safe. One phrase compromised is all three keys, and the on-chain evidence
will never tell you they were related.

GeoWallet's `wallet-core` is single-seed by design (`m/44'/501'/0'/0'`) — the
right architecture for a user wallet, the wrong one for a 2-of-3. Its crypto is
sound (`@scure/bip39`, `@noble/curves`, key material zeroed after use); it is
the *shape* that doesn't fit, not the quality.

## 1a. The declared plan (2026-08-09)

Dry-run through `plan` **before any key exists**, which is the only cheap time
to find out an arrangement is wrong.

| | Device | Wallet / OS | Location | Cloud backup |
|---|---|---|---|---|
| **A** | phone 1 | **Phantom / iOS** | home | **disabled** |
| **B** | phone 2 | **Solflare / Android** | offsite — *not yet chosen* | disabled, or a different account |
| **C** | steel/paper, **no device** | none | second offsite — *not yet chosen* | n/a |

### Different wallet, different OS — a fourth axis

Splitting A and B across **Phantom/iOS** and **Solflare/Android** buys
independence that location and device count cannot: different vendor, different
operating system, different app store, different cloud ecosystem. A malicious
or simply broken Phantom release cannot reach B; an iOS-specific compromise
cannot reach B either.

Two phones running the *same* wallet app are two devices sharing **one update
channel** — which is a single point of failure that no amount of physical
separation fixes.

Both are BIP39, so either phrase restores into any standard wallet. The
diversity costs nothing in recoverability and is not vendor lock-in.

### If you buy a hardware wallet, it replaces A or B — not C

**Hardware belongs where signing happens, not where a backup sits.** C is a cold
key touched almost never, and a device stored at a relative's house can arrive
with a dead battery, a pending firmware update, or having been helpfully tidied
away. Steel has no battery and no failure mode.

Upgrading a frequently-used software key to hardware buys far more than
upgrading a cold backup, and costs the same.

Owner inventory: this PC, the serving PC, a child's gaming PC, ~6 phones.

**Device count was never the constraint.** The first arrangement built from that
list — three keys, three devices, all at home, phones on one cloud account —
measured **3 keys at one location and two single points of failure**. The same
three keys, moved apart, measure clean. Nothing about the keys changed.

Excluded, and why:

| Machine | Reason |
|---|---|
| This PC | dev machine, and `/mnt/c` is v9fs where `chmod` is a no-op |
| The serving PC | `$hard_rule` — it runs the bots |
| The gaming PC | mods, trainers, installers: the highest-malware-exposure machine in a household |

Two things this plan depends on:

- **Phones behind one Apple ID or Google account are one key.** The matrix shows
  it exactly — a shared-cloud breach loses *zero* keys and still hands over the
  threshold, because compromise takes **either** copy while loss needs **both**.
  Independent hardware behind one password is not independent.
- **A phone is a software key.** Above a file on a laptop, below a hardware
  wallet. A real tradeoff, not a dealbreaker — just don't file it as hardware.

And the recovery phrases are keys too: **each phrase stays at its own device's
location**, never pooled in one drawer at home. Pooled, one breach exposes all
three; separated, any one location costs exactly one key, which a 2-of-3
survives.

### Signer C needs no device at all

Boot any machine — including the gaming PC — from a **Linux live USB with
networking off**. The host OS never runs, so none of what makes it untrusted is
loaded:

```
solana-keygen new --no-outfile     # prints the phrase, writes nothing to disk
```

Copy it by hand to steel, verify the derived pubkey, power off.

**The one thing not yet in hand is the two offsite locations.** Any two will do,
provided they do not burn in the same fire as the house or as each other.

## 2. Before you touch a device

Decide where each key will live, and write it down as a **blast radius, not a
room**:

> If two spots burn in one fire, or fall to one burglary, they are **one
> location**. "home-office" and "home-safe" are one location. Call them both
> `home`.

The tool warns when two location names share a leading token, because that is
precisely how this gets written down wrong — and a setup that only fails once
you notice the two names mean one house is the setup most likely to be believed.

## 3. The ceremony

**One device at a time. Finish each before starting the next.**

1. Generate the key on the device. Record only the **public** address.
2. Write the recovery phrase on the medium it will live on. Not a photo, not a
   password manager, not a note-to-self.
3. Move to the next device. Do not have two phrases visible at once.

Then, from the repo:

```bash
npm run cunt:multisig-verify -- check <A> <B> <C>
```

This checks each address structurally and against the whole repository. What it
catches that a human reading three base58 strings will not:

| Check | Why it exists |
|---|---|
| **Off-curve** | An off-curve address is a **PDA with no private key**. It can never sign. A 2-of-3 containing one is really a **2-of-2 with no recovery** — and everything looks fine until the day you need the third key. |
| **Near-duplicate** | Two addresses differing by one character are one address and a typo. Base58 drops `0 O I l` to prevent this; people still transpose. |
| **Reuse** | A `git grep` of every candidate across the repo. This is what caught `FtYVF55…` sitting in `src/faucet/faucet_claims.json` as a faucet claimant. |
| **Round-trip** | A leading `1` is a literal `0x00` byte, and base58 routed through a BigInt silently drops it, producing a *different* address. |
| **m = n** | A 2-of-2 has no recovery. That failure is worse than the theft it prevents. |
| **Vanity** | A ground address is a software keyfile. It cannot live on a hardware wallet, which is the entire point of a signer key. |

## 4. Prove each device can actually sign

The step almost everyone skips, and the reason ceremonies end holding a key
nobody can use — discovered later, when it matters.

```bash
npm run cunt:multisig-verify -- challenge <ADDRESS>
# sign the printed message on that device (Phantom: Settings → Sign Message,
# or `solana sign-offchain-message`)
npm run cunt:multisig-verify -- possession <ADDRESS> --nonce <N> --signature <SIG>
```

The nonce binds the signature to *this* ceremony, so a signature captured
anywhere else cannot be replayed in. Set `possession_proven: true` in the
manifest only after this passes — **an address written down is not a key you
can use.**

## 5. Measure the arrangement, not just the keys

```bash
npm run cunt:multisig-verify -- plan
```

Fill in `device`, `location`, `backup_location` and `online` for each signer
first. The tool then answers **two different questions**, which is the part
that is usually collapsed into one:

- **Loss** — the place burns down. A key survives only if its backup is
  somewhere else (**AND**). Recovery needs `m` survivors.
- **Compromise** — the place is breached. A key is exposed if **either** its
  device or its backup is there (**OR**). Theft needs `m` exposures.

> **Every backup you add makes loss less likely and theft more likely.**

They are not the same arithmetic, and a setup can pass one while failing the
other. Worked example — three keys, three devices, three location names, which
reads as a textbook 2-of-3:

```
  A  ledger-nano-x   home-office   backup: home-safe
  B  ledger-nano-s   home-safe
  C  paper           bank-vault

  MOST KEYS AT ONE LOCATION            2

  scenario                              lost  left  sign?  stolen?
  "home-safe" destroyed or breached      1     2    yes    YES
```

Signing survives. **Theft does not** — A's backup and B's device are both in
the safe, so one burglary reaches the threshold of 2. And `home-office` and
`home-safe` are one building anyway, which the tool flags separately.

The headline measurement:

> **`MOST KEYS AT ONE LOCATION` ≥ `threshold` means you have a 1-of-1.**

## 6. Test recovery before anything is funded

§59, and `$recovery_test_rule` in the manifest:

> Restore each backup onto a clean device and confirm it derives the expected
> public key — **before** the treasury is funded, and again every **180 days**.

`plan` fails while `last_recovery_test` is null and warns once it is over 180
days old. **A backup that has never been restored is a hope.**

## 7. Then, and only then

1. Create the SPL multisig — mechanism already proven (`CUNT-MULTISIG-DESIGN.md` §4).
2. Create the treasury token account **at `13Cr…CUNT`**, `owner` = the multisig.
3. Discard the mint, multisig-account and treasury-account keypairs.
4. Publish the arrangement per §19 — including the disclosure that this is
   **key-security, not governance**: three keys, one holder, `independent_signers: 0`.

Steps 1–3 are **mainnet actions and remain behind the §61 approval gate.** The
ceremony in §3–6 creates keys and signs nothing on-chain; it can be done at any
time, and until it is, `multisig_tested` stays `partial`.

## 8. What never happens

- No key is generated on the serving machine, or on `/mnt/c` — **v9fs, where
  `chmod` is a no-op** and a file reporting `600` is really `777`. This is why
  the banked vanity keys live in `~/winlew-vanity/`.
- No WinLEW key is reused. Branding linkage is free and reversible; key linkage
  is permanent and takes both treasuries with one compromise.
- No signer public key is committed to this repo. A test asserts it, and proves
  its own detection works first so it cannot pass by being vacuous.
