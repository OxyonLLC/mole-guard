import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: false });

import { PublicKey } from '@solana/web3.js';
import { getMint, getOrCreateAssociatedTokenAccount, transfer } from '@solana/spl-token';
import { parseDecimalAmountToBaseUnits, assertSafeDecimalAmount } from './amount.js';

if (!process.env.WINLEW_MINT) {
  throw new Error('Missing WINLEW_MINT in .env!');
}

const TOKEN_MINT = new PublicKey(process.env.WINLEW_MINT);
// Kept as the raw decimal string — the base-unit conversion below is exact
// string/BigInt arithmetic (src/faucet/amount.js), not floating point, so
// DRIP_AMOUNT must not be coerced through Number() before that conversion.
const DRIP_AMOUNT = String(process.env.DRIP_AMOUNT ?? '1000').trim() || '1000';
assertSafeDecimalAmount(DRIP_AMOUNT); // throws on a catastrophic misconfiguration

let cachedDecimals = null;

async function getMintDecimals(connection) {
  if (cachedDecimals !== null) return cachedDecimals;
  const mintInfo = await getMint(connection, TOKEN_MINT);
  cachedDecimals = mintInfo.decimals;
  return cachedDecimals;
}

export async function dripTokens(connection, payerKeypair, recipientPubkey) {
  const decimals = await getMintDecimals(connection);
  // Was: BigInt(Math.round(DRIP_AMOUNT * (10 ** decimals))) — floating-point
  // multiplication before the BigInt conversion, which silently loses
  // precision for many amount/decimals combinations. This is now exact.
  const rawAmount = parseDecimalAmountToBaseUnits(DRIP_AMOUNT, decimals);

  const fromAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payerKeypair,
    TOKEN_MINT,
    payerKeypair.publicKey
  );

  const toAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payerKeypair,
    TOKEN_MINT,
    recipientPubkey
  );

  const signature = await transfer(
    connection,
    payerKeypair,
    fromAta.address,
    toAta.address,
    payerKeypair.publicKey,
    rawAmount
  );

  console.log(`Sent ${DRIP_AMOUNT} $WinLEW → ${toAta.address.toBase58()}`);
  return signature;
}
