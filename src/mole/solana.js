import { Connection, PublicKey } from '@solana/web3.js';

const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]+$/;

function assertBase58(label, v) {
  const s = String(v || '').trim();
  if (!s) throw new Error(`${label}_missing`);
  if (!BASE58_RE.test(s)) throw new Error(`${label}_not_base58`);
  return s;
}
import { getConfig } from './config.js';

export async function getSplBalance(ownerAddress, mintAddress) {
  const { SOLANA_RPC } = getConfig();
  const conn = new Connection(String(SOLANA_RPC || '').trim(), 'confirmed');

  // Validate/normalize early so errors are clean (and not "Non-base58 character" deep inside web3.js)
  const ownerStr = assertBase58('owner', ownerAddress);
  const mintStr = assertBase58('mint', mintAddress);

  const owner = new PublicKey(ownerStr);
  const mint = new PublicKey(mintStr);

  const resp = await conn.getParsedTokenAccountsByOwner(owner, { mint });
  let total = 0;
  for (const item of resp.value) {
    const info = item.account.data.parsed.info;
    total += Number(info.tokenAmount.uiAmount ?? 0);
  }
  return total;
}

// Read-only, on-chain snapshot for the Treasury page — SOL balance, WINLEW
// token balance, and the most recent confirmed transaction signatures for a
// wallet address. No secrets involved (public reads only); safe to call from
// the public web process, unlike anything touching the payout signer.
export async function getWalletTreasurySnapshot(address, { signatureLimit = 10 } = {}) {
  const { SOLANA_RPC, WINLEW_MINT } = getConfig();
  const conn = new Connection(String(SOLANA_RPC || '').trim(), 'confirmed');
  const addressStr = assertBase58('address', address);
  const owner = new PublicKey(addressStr);

  const [lamports, winlewBalance, signatures] = await Promise.all([
    conn.getBalance(owner),
    getSplBalance(addressStr, WINLEW_MINT).catch(() => 0),
    conn.getSignaturesForAddress(owner, { limit: signatureLimit }).catch(() => []),
  ]);

  return {
    address: addressStr,
    solBalance: lamports / 1_000_000_000,
    winlewBalance,
    recentTransactions: signatures.map((s) => ({
      signature: s.signature,
      slot: s.slot,
      blockTime: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
      err: s.err ? true : false,
    })),
  };
}

export function computeLewcrewFlags(balance) {
  const cfg = getConfig();
  return {
    token_holder: balance > 0,
    lewcrew_1m: balance >= cfg.THRESHOLD_1M,
    lewcrew_10m: balance >= cfg.THRESHOLD_10M,
    lewcrew_100m: balance >= cfg.THRESHOLD_100M,
  };
}
