# READ-ONLY reconstruction of per-wallet WinLEW and LP balances at the draw's opening slot and closing time,
# from public Solana transaction history. Validates itself against the published opening snapshots.
import json, sys, time, urllib.request
RPC = "https://api.mainnet-beta.solana.com"
MINTS = {"winlew": "DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump", "lp": "8y5pTux9v3tPYrZXoq6muPo7gaUmfD8bzSBVYJ1uEnm4"}
OPEN_SLOT = {"winlew": 439971290, "lp": 439971320}
CLOSE_TS = 1790812800  # 2026-10-01T00:00:00Z
D = sys.argv[1]
def rpc(m, p):
    for a in range(8):
        try:
            r = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": m, "params": p}).encode(), {"content-type": "application/json"})
            j = json.load(urllib.request.urlopen(r, timeout=60))
            if "error" in j: raise RuntimeError(j["error"])
            time.sleep(0.4); return j["result"]
        except Exception as e:
            time.sleep(3 * (a + 1)); last = e
    raise last
def sigs(addr):
    out, before = [], None
    while True:
        p = {"limit": 1000}; 
        if before: p["before"] = before
        r = rpc("getSignaturesForAddress", [addr, p]); out += r
        if len(r) < 1000: return out
        before = r[-1]["signature"]
def bal_after(tx, acct):
    keys = [k["pubkey"] if isinstance(k, dict) else k for k in tx["transaction"]["message"]["accountKeys"]]
    if acct not in keys: return None
    i = keys.index(acct)
    for b in tx["meta"].get("postTokenBalances") or []:
        if b["accountIndex"] == i: return int(b["uiTokenAmount"]["amount"])
    return 0  # touched but absent from post balances: closed
def balance_at(acct, s, pred):
    cand = [x for x in s if pred(x)]
    for x in cand:  # newest first
        tx = rpc("getTransaction", [x["signature"], {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 0}])
        if tx is None: continue
        v = bal_after(tx, acct)
        if v is not None: return v, x["signature"]
    return 0, None
wallets = open(f"{D}/wallets.txt").read().split()
snap = {k: json.load(open(f"{D}/{k}-slot-{OPEN_SLOT[k]}.json")) for k in MINTS}
result = {}
for w in wallets:
    result[w] = {}
    for k, mint in MINTS.items():
        accts = {a["tokenAccount"] for a in snap[k]["accounts"] if a["owner"] == w}
        snap_open = sum(int(a["amountRaw"]) for a in snap[k]["accounts"] if a["owner"] == w)
        excluded = [a.get("label") for a in snap[k]["accounts"] if a["owner"] == w and a.get("excluded")]
        now = rpc("getTokenAccountsByOwner", [w, {"mint": mint}, {"encoding": "jsonParsed"}])["value"]
        accts |= {a["pubkey"] for a in now}
        o = c = 0; ev = []
        for a in sorted(accts):
            s = sigs(a)
            ob, osig = balance_at(a, s, lambda x: x["slot"] <= OPEN_SLOT[k])
            cb, csig = balance_at(a, s, lambda x: (x.get("blockTime") or 0) < CLOSE_TS)
            o += ob; c += cb; ev.append({"tokenAccount": a, "open": ob, "openSig": osig, "close": cb, "closeSig": csig, "sigCount": len(s)})
        result[w][k] = {"snapshotOpen": snap_open, "reconOpen": o, "reconClose": c, "excludedLabels": excluded, "accounts": ev}
        print(w[:6], k, "snap", snap_open, "recon-open", o, "close", c, "match" if o == snap_open else "MISMATCH", flush=True)
json.dump(result, open(f"{D}/reconstruction.json", "w"), indent=1)
