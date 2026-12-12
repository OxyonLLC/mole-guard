#!/usr/bin/env python3
"""Recompute the WinLEW "Buy & HODL or Add Liquidity" draw (event buy-hodl-or-lp-campaign-2026).

Standard library only. Three modes:

  python3 verify_draw.py vectors test_vectors.json
      Check the published test vectors (no network).
  python3 verify_draw.py offline entries.json <slot> <blockhash>
      Compute the winner from a block you looked up yourself.
  python3 verify_draw.py online entries.json <target_slot> [rpc_url]
      Find the deciding block from a Solana RPC, then compute the winner.

The procedure is specified in DRAW-PROCEDURE.md. In short:
  entries_text   = "".join(f"{i}:{wallet}:{route}\\n" for each entry, in published order)
  entries_sha256 = sha256(entries_text as UTF-8), lowercase hex
  seed           = f"{event_id}:{slot}:{blockhash}:{entries_sha256}" as UTF-8
  winner_index   = int.from_bytes(sha256(seed), "big") % len(entries)
"""
import hashlib, json, sys, urllib.request

EVENT_ID = "buy-hodl-or-lp-campaign-2026"


def entries_text(entries):
    for i, e in enumerate(entries):
        if e["index"] != i:
            raise ValueError(f"entry {i} has index {e['index']}: entries must be listed in index order from 0")
        for field in ("wallet", "route"):
            if ":" in e[field] or "\n" in e[field]:
                raise ValueError(f"entry {i}: {field} must not contain ':' or a newline")
    return "".join(f"{e['index']}:{e['wallet']}:{e['route']}\n" for e in entries)


def entries_sha256(entries):
    return hashlib.sha256(entries_text(entries).encode("utf-8")).hexdigest()


def draw(event_id, entries, slot, blockhash):
    if not entries:
        raise ValueError("no entries")
    eh = entries_sha256(entries)
    seed = f"{event_id}:{int(slot)}:{blockhash}:{eh}"
    digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()
    index = int(digest, 16) % len(entries)
    return {"event_id": event_id, "slot": int(slot), "blockhash": blockhash, "entries_sha256": eh,
            "seed": seed, "sha256": digest, "entry_count": len(entries), "winner_index": index,
            "winner": entries[index]}


def rpc(url, method, params):
    req = urllib.request.Request(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                 {"content-type": "application/json"})
    out = json.load(urllib.request.urlopen(req, timeout=60))
    if "error" in out:
        raise RuntimeError(out["error"])
    return out["result"]


def deciding_block(url, target_slot):
    """The first FINALIZED block at or after target_slot (skipped slots move forward deterministically)."""
    start = int(target_slot)
    while True:
        slots = rpc(url, "getBlocks", [start, start + 499, {"commitment": "finalized"}])
        if slots:
            slot = min(s for s in slots if s >= int(target_slot))
            block = rpc(url, "getBlock", [slot, {"commitment": "finalized", "transactionDetails": "none",
                                                 "rewards": False, "maxSupportedTransactionVersion": 0}])
            return slot, block["blockhash"]
        finalized = rpc(url, "getSlot", [{"commitment": "finalized"}])
        if finalized < start + 499:
            raise SystemExit(f"Slot {target_slot} is not finalized yet (finalized slot is {finalized}). Try again later.")
        start += 500


def load_entries(path):
    data = json.load(open(path, encoding="utf-8"))
    return data["event_id"], data["entries"]


def main(argv):
    if len(argv) >= 3 and argv[1] == "vectors":
        vectors = json.load(open(argv[2], encoding="utf-8"))
        bad = 0
        for v in vectors["vectors"]:
            r = draw(v["event_id"], v["entries"], v["slot"], v["blockhash"])
            ok = (r["entries_sha256"], r["sha256"], r["winner_index"]) == (v["expect"]["entries_sha256"], v["expect"]["sha256"], v["expect"]["winner_index"])
            bad += not ok
            print(("ok  " if ok else "BAD ") + v["name"] + f"  -> winner_index {r['winner_index']}")
        return 1 if bad else 0
    if len(argv) == 5 and argv[1] == "offline":
        event_id, entries = load_entries(argv[2])
        print(json.dumps(draw(event_id, entries, argv[3], argv[4]), indent=2))
        return 0
    if len(argv) in (4, 5) and argv[1] == "online":
        event_id, entries = load_entries(argv[2])
        url = argv[4] if len(argv) == 5 else "https://api.mainnet-beta.solana.com"
        slot, blockhash = deciding_block(url, argv[3])
        print(json.dumps(draw(event_id, entries, slot, blockhash), indent=2))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
