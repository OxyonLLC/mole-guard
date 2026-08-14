require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const fs = require('fs');
const path = require('path');
const { Connection, PublicKey, Keypair, Transaction } = require('@solana/web3.js');
const {
  getMint,
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
} = require('@solana/spl-token');
const db = require('./db');
const { getLinkedWallet } = require('./wallets');
const { resolvePayoutConfig, payoutModeLabel } = require('./payout-config');
const { initQuizStorage } = require('./storage');
const { confirmSignatureByPolling } = require('../shared/solanaConfirm.cjs');

const config = resolvePayoutConfig();
const WORKER_NAME = 'quiz-payout-worker';
let mintDecimals = null;
let running = false;
let signer = null;
let connection = null;
let timer = null;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveRuntimePath(targetPath) {
  if (!targetPath) return targetPath;
  if (path.isAbsolute(targetPath)) return targetPath;
  return path.resolve(__dirname, targetPath);
}

function getConnection() {
  if (connection) return connection;
  const rpcUrl = config.rpcUrl || 'https://solana-rpc.publicnode.com';
  connection = new Connection(rpcUrl, 'confirmed');
  return connection;
}

function getSigner() {
  if (signer) return signer;
  const keypairPath = resolveRuntimePath(config.keypairPath);
  const bytes = JSON.parse(fs.readFileSync(keypairPath, 'utf8'));
  signer = Keypair.fromSecretKey(Uint8Array.from(bytes));
  return signer;
}

async function getDecimals() {
  if (mintDecimals !== null) return mintDecimals;
  const mint = new PublicKey(config.mint);
  const info = await getMint(getConnection(), mint);
  mintDecimals = info.decimals;
  return mintDecimals;
}

function computeRetryMs(record, missingWallet = false) {
  const attempts = Number(record.attempts || 0) + 1;
  const base = missingWallet ? config.missingWalletRetryMs : config.baseRetryMs;
  const scaled = base * Math.min(attempts, 6);
  return Math.max(base, scaled);
}

async function sendWinlew(walletAddress, amountWinlew) {
  const conn = getConnection();
  const payoutSigner = getSigner();
  const mint = new PublicKey(config.mint);
  const recipient = new PublicKey(walletAddress);
  const decimals = await getDecimals();
  const rawAmount = BigInt(Math.round(Number(amountWinlew) * (10 ** decimals)));

  const fromAta = await getAssociatedTokenAddress(mint, payoutSigner.publicKey);
  if (!(await conn.getAccountInfo(fromAta, 'confirmed'))) {
    throw new Error(`source_ata_missing:${fromAta.toBase58()}`);
  }

  const toAta = await getAssociatedTokenAddress(mint, recipient);
  const tx = new Transaction();
  if (!(await conn.getAccountInfo(toAta, 'confirmed'))) {
    tx.add(createAssociatedTokenAccountInstruction(payoutSigner.publicKey, toAta, recipient, mint));
  }
  tx.add(createTransferInstruction(
    fromAta,
    toAta,
    payoutSigner.publicKey,
    rawAmount,
  ));

  const latest = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = latest.blockhash;
  tx.feePayer = payoutSigner.publicKey;
  tx.sign(payoutSigner);

  const signature = await conn.sendRawTransaction(tx.serialize());
  const result = await confirmSignatureByPolling(conn, {
    signature,
    lastValidBlockHeight: latest.lastValidBlockHeight,
    commitment: 'confirmed',
  });
  if (result?.value?.err) {
    throw new Error(`payout confirmed with on-chain error: ${JSON.stringify(result.value.err)}`);
  }

  return signature;
}


async function postDiscordAnnouncement(content) {
  if (!config.announceChannelId || !config.botToken) return { ok: false, skipped: true };
  const response = await fetch(`https://discord.com/api/v10/channels/${config.announceChannelId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bot ${config.botToken}`,
    },
    body: JSON.stringify({ content }),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    console.warn(`[payout] announcement failed status=${response.status} body=${body}`);
    return { ok: false, error: body || `status_${response.status}` };
  }
  return { ok: true };
}

function txUrl(tx) {
  return tx ? `https://solscan.io/tx/${tx}` : null;
}

function formatSettlementMessage(record, linked, amount, tx) {
  const lines = [
    '💸 **Quiz payout settled**',
    `• User: <@${record.userId}>`,
    `• Kind: ${record.kind === 'cycle_payout' ? `cycle ${record.cycleId}` : record.kind === 'leaderboard_payout' ? 'leaderboard residual' : 'redeem'}`,
    `• Points: **${record.amount}**`,
    `• WinLEW sent: **${amount}**`,
    `• Wallet: \`${linked.address}\``,
    `• Source: **${linked.source || 'linked_wallet'}**`,
    `• Record: \`${record.id}\``,
  ];
  if (tx) lines.push(`• TX: <${txUrl(tx)}>`);
  return lines.join('\n');
}


function formatMissingWalletMessage(record) {
  const points = Number(record.amount || 0);
  const estimated = Number(record.winlewDue ?? db.estimateWinlewForPoints(points));
  return [
    '⚠️ **Quiz payout waiting on wallet verification**',
    `• User: <@${record.userId}>`,
    `• Kind: ${record.kind === 'cycle_payout' ? `cycle ${record.cycleId}` : record.kind === 'leaderboard_payout' ? 'leaderboard residual' : 'redeem'}`,
    `• Points blocked: **${points}**`,
    `• WinLEW queued: **${estimated}**`,
    `• Record: \`${record.id}\``,
    '• Status: no linked payout wallet was found in Mole Guard or faucet saved-wallet stores yet.',
    '• Action: have the user verify through Mole Guard or use `!save <wallet>` / `!register <wallet>`, then requeue the payout.',
  ].join('\n');
}

function isKindEnabled(kind) {
  if (kind === 'cycle_payout') return config.autoCyclePayouts;
  if (kind === 'leaderboard_payout') return config.autoCyclePayouts;
  if (kind === 'user_redeem') return config.autoRedeems;
  return false;
}

async function settleRecord(record) {
  const linked = getLinkedWallet(record.userId);
  if (!linked || !linked.address) {
    const retryMs = computeRetryMs(record, true);
    const noted = db.noteSettlementAttempt({
      id: record.id,
      error: 'No linked payout wallet found. Link a wallet in Mole Guard or save one in faucet, then requeue if needed.',
      retryAfterMs: retryMs,
      maxAttempts: config.maxAttempts,
      walletAddress: null,
      walletSource: null,
    });
    console.warn(`[payout] ${record.id} user=${record.userId} missing wallet; retry in ${Math.round(retryMs/1000)}s`);
    if (noted && noted.ok && Number(noted.rec?.attempts || 0) === 1) {
      await postDiscordAnnouncement(formatMissingWalletMessage(record));
    }
    return;
  }

  const amount = Number(record.winlewDue ?? db.estimateWinlewForPoints(record.amount));
  if (!(amount > 0)) {
    db.noteSettlementAttempt({
      id: record.id,
      error: 'Calculated payout amount was not positive.',
      retryAfterMs: computeRetryMs(record, false),
      maxAttempts: config.maxAttempts,
      walletAddress: linked.address,
      walletSource: linked.source,
    });
    return;
  }

  if (config.dryRun) {
    console.log(`[payout][dry-run] ${record.id} -> ${linked.address} (${amount} WinLEW)`);
    db.noteSettlementAttempt({
      id: record.id,
      error: `Dry run only — would send ${amount} WinLEW to ${linked.address}`,
      retryAfterMs: config.scanMs,
      maxAttempts: Number.MAX_SAFE_INTEGER,
      walletAddress: linked.address,
      walletSource: linked.source,
    });
    return;
  }

  const tx = await sendWinlew(linked.address, amount);
  const result = db.markRedemptionPaidById({
    id: record.id,
    winlewSent: amount,
    tx,
    walletAddress: linked.address,
    walletSource: linked.source,
    settlementMode: 'auto_worker',
    settlementWorker: WORKER_NAME,
  });

  if (!result.ok) {
    throw new Error(result.error || 'mark_paid_failed');
  }

  console.log(`[payout] settled ${record.id} user=${record.userId} amount=${amount} tx=${tx}`);
  await postDiscordAnnouncement(formatSettlementMessage(record, linked, amount, tx));
}

async function scanOnce() {
  if (running) return;
  running = true;
  try {
    const candidates = db.listAutoSettlementCandidates({
      limit: config.maxBatch,
      allowKinds: [
        config.autoCyclePayouts ? 'cycle_payout' : null,
        config.autoCyclePayouts ? 'leaderboard_payout' : null,
        config.autoRedeems ? 'user_redeem' : null,
      ].filter(Boolean),
    });

    for (const record of candidates) {
      if (!isKindEnabled(record.kind)) continue;
      try {
        await settleRecord(record);
        await delay(350);
      } catch (err) {
        const retryMs = computeRetryMs(record, false);
        db.noteSettlementAttempt({
          id: record.id,
          error: err?.message || String(err),
          retryAfterMs: retryMs,
          maxAttempts: config.maxAttempts,
        });
        console.error(`[payout] failed ${record.id}:`, err?.message || err);
      }
    }
  } finally {
    running = false;
  }
}

function start() {
  console.log(`[payout] mode=${payoutModeLabel(config)} scan=${config.scanMs}ms batch=${config.maxBatch}`);
  if (!config.enabled) {
    console.log('[payout] Disabled. Set QUIZ_PAYOUTS_ENABLED=true to activate the worker.');
    return;
  }
  if (!config.mint) {
    console.error('[payout] WINLEW_MINT missing. Worker cannot start.');
    process.exit(1);
  }
  try {
    const pubkey = getSigner().publicKey.toBase58();
    console.log(`[payout] signer=${pubkey}`);
  } catch (err) {
    console.error('[payout] Failed to load payout signer:', err?.message || err);
    process.exit(1);
  }
  scanOnce().catch((err) => console.error('[payout] initial scan failed:', err));
  timer = setInterval(() => {
    scanOnce().catch((err) => console.error('[payout] scan failed:', err));
  }, Math.max(5_000, config.scanMs));
}

process.on('SIGINT', () => {
  if (timer) clearInterval(timer);
  process.exit(0);
});
process.on('SIGTERM', () => {
  if (timer) clearInterval(timer);
  process.exit(0);
});

initQuizStorage()
  .catch((error) => {
    console.warn('[quiz-storage] bootstrap failed:', error?.message || error);
  })
  .finally(() => {
    start();
  });
