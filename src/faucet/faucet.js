import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '.env'), override: true });
dotenv.config({ path: path.resolve(process.cwd(), '.env'), override: false });

import { PublicKey } from '@solana/web3.js';
import { getMint, getOrCreateAssociatedTokenAccount, transfer } from '@solana/spl-token';

if (!process.env.WINLEW_MINT) {
  throw new Error('Missing WINLEW_MINT in .env!');
}

const TOKEN_MINT = new PublicKey(process.env.WINLEW_MINT);
const DRIP_AMOUNT = Number(process.env.DRIP_AMOUNT) || 1000;

if (Number.isNaN(DRIP_AMOUNT) || DRIP_AMOUNT <= 0) {
  throw new Error('Invalid DRIP_AMOUNT in .env! It must be a positive number.');
}

let cachedDecimals = null;

async function getMintDecimals(connection) {
  if (cachedDecimals !== null) return cachedDecimals;
  const mintInfo = await getMint(connection, TOKEN_MINT);
  cachedDecimals = mintInfo.decimals;
  return cachedDecimals;
}

export async function dripTokens(connection, payerKeypair, recipientPubkey) {
  const decimals = await getMintDecimals(connection);
  const rawAmount = BigInt(Math.round(DRIP_AMOUNT * (10 ** decimals)));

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
