# Draw procedure: "Buy & HODL or Add Liquidity — 1,000,000 WinLEW Draw"

**PUBLISHED 2026-12-12 at 01:40 UTC, with the owner's approval.** Eligibility and the 4 entries were approved by the owner on 2026-12-04. The target slot below was fixed at publication and will not change.

## 1. What is being drawn

**Event identifier:** `buy-hodl-or-lp-campaign-2026` (the id on winlew.co/events/).

**Reward:** 1,000,000 WinLEW to the account holding the winning entry, as committed in August.
- The conditional 6,000,000 three-winner pool is **not** activated. Its published condition ("if participation warrants it") was not met.

**Separate from the December 7 anniversary airdrop.** Nothing is deducted from or combined with it.

**Rules:** the original published rules, unchanged.
- Open: 2026-08-18T02:31:22Z. Close: 2026-10-01T00:00Z.
- Verified accounts only.
- **Position route:** a position increase of 1,500 WinLEW or more, still held at the close, earns 1 entry.
- **Liquidity route:** an increase in WinLEW/SOL Raydium LP, still held at the close, earns 1 entry, and also earns the position entry.
- Maximum 2 entries per account.
- Project-owned and off-curve addresses are excluded.

**Developer waiver:** the project owner voluntarily waives every entry held by the owner's developer-controlled account. That waiver removes only the owner's own chance and changes no one else's eligibility.

## 2. How eligibility was established

**The closing snapshot was not taken on 1 October.** The closing state was reconstructed afterwards from public Solana transaction history.
- For every wallet of every verified account, each token account's history was read.
- Its balance was taken after the last transaction at or before the opening slot, and after the last transaction before the close.
- The reconstruction script, `recon.py`, is published alongside this document. It reads a `wallets.txt` of the wallets to check and the two opening snapshots.

**Self-check:** all 14 reconstructed opening balances (7 wallets × WinLEW and LP) equal the opening snapshots published in August, exactly, to the base unit.
- WinLEW at slot 439971290, sha256 `22391a97…`.
- LP at slot 439971320, sha256 `aaba0d8f…`.

**Evidence for each qualifying increase** (anyone can open these on Solscan):

| Wallet | Route | Increase over the window | Transactions |
|---|---|---|---|
| `64SpqFh6…umR3kTp` | liquidity, which also earns position | LP 0 → 37.472033223, held at the close | add-liquidity `3YSrN5L9BmUhrpzA8FCEVrRDG5iTQg9Ni1u6RtC7Ehv9fyAsf9D3xDyF8U6aD9PRqQJLQUbgJgETUAFUgZqq5VqS` |
| `HGgDeqFj…3wocowWTyfsi` | position | +1,008,185.604527 WinLEW, held at the close | buys `5f6Sx4V1qud4SqTQmDzsXzMKnxqFRQ8zcYZohdBpe2R9X7ZMTEtyGsk3igFgRCcLAtBdrfkSFqvaLUnSamcJzwcb`, `3K32wUJ2htXnzm9YkWbFf4nja74M9ZGhGrA7gvtfjjMH5DrRYuwHYRXXAC1qKbWASqNUDiqNrX91SUHyfNHNgC4c` |
| `9JGvjo1b…LvSawB39k` | position | +2,999 WinLEW, held at the close | faucet claims `rqpNmB5HEnrxaLLHD9vsvMjF8satMbJSKU227GdL3znm59teM2Zdwi6D4tqBg9UpD9Yyh9GB6DeMu1xFJ9a6BVv`, `2AvZ454bAVxF71w2NC6U82vA7f1BTd22QiUerhFnquShBsFRRoYe6yga9mvUeLNvGisSp9KXjC8ExgqvgYWDME9X` |

**Verification records** are internal account data and are not published. The account behind each wallet is verified at winlew.co, and private identifiers are withheld. The published rules require that the wallet be verified at winlew.co and set no verification deadline, so every account verified at winlew.co whose position qualified over the window holds its entries. The rules don't restrict where an increase comes from (purchases, liquidity or faucet claims).

**No further entries will be accepted.** This list is final.

## 3. Entries

**Order:** sorted by wallet address, compared as ASCII bytes, then by route name (`liquidity` before `position`). Numbered from 0.

**Entries file:** `entries.json` (final, 4 entries):

```
0:64SpqFh68V3Yn5qa43Hfc8esnQhj3LHi2kJs7umR3kTp:liquidity
1:64SpqFh68V3Yn5qa43Hfc8esnQhj3LHi2kJs7umR3kTp:position
2:9JGvjo1bu4WAiuSCB2neW6aKniqFECGuJ3DLvSawB39k:position
3:HGgDeqFjHz9FbJZz79F9xibvLB1zBtYx3wocowWTyfsi:position
```

- **Entry count N:** 4. The winner calculation uses **modulo 4**.
- **entries_sha256:** `90205707cf7db0ba25d6c01a1458468e8182e7d52af41ec49ea8107923aee527`.
- **Chances:** wallet `64SpqF…` holds entries 0 and 1 (2 in 4); `9JGvjo…` holds entry 2 (1 in 4); `HGgDeq…` holds entry 3 (1 in 4). This is the sha256 of the lines above, exactly as written: UTF-8, each line ending in `\n`, no other whitespace.

## 4. Randomness source

**Target slot S:** **481423899** on Solana mainnet.
- Computed at publication (2026-12-12T01:40:59Z) as finalized slot 480423899 + 1,000,000.
- Estimated time: about 2026-12-14 13:09 UTC (about 59 hours after publication, at the recent average of 0.214 s per slot). This is an estimate only.
- S is chosen at publication as the then-current finalized slot + 1,000,000.
- At the recent average of about 0.21 s per slot that is roughly 59 hours away, more than 48 hours. (An earlier draft used + 500,000 at 0.4 s per slot; Solana slots are now faster, so the offset was doubled to keep the 48-hour minimum.)
- The date and time are stated as an estimate only. **The slot number is the commitment, not the clock time.**
- S is computed **at the moment of publication**, from the finalized slot an RPC reports then; that slot is stated alongside S.
  - If publication is delayed after S was computed, S is recomputed before anything is published.
  - S is never changed after publication.
- "Finalized" means the Solana `finalized` commitment level: the block has been rooted by a supermajority and cannot be rolled back.

**Deciding block:** the first block at or after slot S that is **finalized**.

**Skipped slots:** if no block was produced in slot S, the next produced, finalized slot decides. This rule is mechanical and leaves no choice to anyone.

**No re-selection:** S, the entries and this method are fixed at publication. If anything here turns out to be wrong after the block exists, the correction is published openly. A different block is never chosen.

## 5. Calculation

1. `entries_text` = the entry lines in section 3, each `index:wallet:route\n`, encoded as UTF-8.
2. `entries_sha256` = SHA-256 of `entries_text`, written as 64 lowercase hex characters.
3. `seed` = the UTF-8 string `buy-hodl-or-lp-campaign-2026:<slot>:<blockhash>:<entries_sha256>`.
   - `<slot>` is the **deciding block's** slot (which may be later than S, if S was skipped), in decimal with no leading zeros.
   - `<blockhash>` is its `blockhash` exactly as the RPC returns it (base58).
4. `digest` = SHA-256 of `seed`, read as a **big-endian unsigned 256-bit integer**.
5. `winner_index` = `digest mod 4`.
6. **Winner:** the entry at `winner_index`. The reward goes to that wallet's verified account. An account's two entries are two chances at one reward, never two rewards.

The modulo bias is below 2⁻²⁵³ and has no practical effect.

## 6. Reproduce it yourself

With Python 3, no extra packages:

```
python3 verify_draw.py vectors test_vectors.json                        # check the implementation
python3 verify_draw.py online entries.json 481423899                          # from a public Solana RPC
python3 verify_draw.py offline entries.json <slot> <blockhash>          # from a block you looked up
```

**Without the script:** look up the first finalized block at or after S on any explorer, then compute the two SHA-256 values in section 5 with any tool.

The published test vectors are **synthetic**, with invented wallets and blockhashes. They let you check an implementation before the real block exists. The four 4-entry vectors cover every possible winner index, 0 to 3. One of them was confirmed independently with Node.js `crypto` and `BigInt`.

## 7. Limits of block-derived randomness (read this)

**This method stops the project from choosing the winner. It is not absolutely manipulation-proof.**

- **The project runs no Solana validator.** Once S, the entries and the method are published, the project has no step at which it can influence the result.
- **The leader of slot S can influence it in principle:**
  - It can skip producing the block, which moves the draw to the next slot.
  - It can influence the hash through which transactions it includes.
  - A leader colluding with an entrant could therefore try to bias the outcome, at the cost of block rewards and with limited control.
  - With a prize this size and N this small, that is unlikely, but it is possible.
- **Publication timing matters.** The method is only as strong as the proof that S and the entries were public before S existed. Publication is timestamped by a commit to the public WinLEW repository and posts on the official channels.
- **The eligibility reconstruction is the project's own work.** It is reproducible from public chain data with the published script. Verification records are not public.

## 8. After the draw

**Published with the result:**
- the deciding slot and blockhash;
- the winning entry;
- the recipient: the winning account's verified wallet.

**Payment:**
- The owner sends 1,000,000 WinLEW from a stated reserve wallet.
- The transfer is independently verified on-chain: amount, recipient, mint and finality.
- Only then is the event marked **Completed**, with the draw and the payment linked as evidence.
