import { readFile } from 'node:fs/promises';
import { normalizeWallet } from './reward-engine.js';

// GeoHackers' bot store is written only after the wallet challenge succeeds.
// Discovery/anchoring of a typed address alone is not an ownership proof.
export function verifiedXl1Wallet(database, identityId) {
  const record = database?.users?.[String(identityId)];
  if (!record || record.discordUserId !== String(identityId)) return null;
  if (record.xl1?.mode !== 'wallet-signature' || record.xl1?.source !== 'xl1-wallet-signature') return null;
  if (!record.updatedAt || !Number.isFinite(Date.parse(record.updatedAt))) return null;
  return normalizeWallet(record.xl1.xl1Address);
}

export async function getVerifiedXl1Wallet(identityId, file = process.env.XL1_VERIFICATION_FILE) {
  if (!file) return null;
  try {
    return verifiedXl1Wallet(JSON.parse(await readFile(file, 'utf8')), identityId);
  } catch {
    throw new Error('xl1_verification_unavailable');
  }
}
