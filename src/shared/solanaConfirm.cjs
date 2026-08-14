const CONFIRMATION_POLL_INTERVAL_MS = 1_000;
const CONFIRMATION_TIMEOUT_MS = 30_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isStatusConfirmed(status) {
  if (!status) return false;
  if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') return true;
  return status.confirmations === null && status.slot != null && !status.err;
}

async function confirmSignatureByPolling(
  connection,
  {
    signature,
    lastValidBlockHeight,
    commitment = 'confirmed',
    pollIntervalMs = CONFIRMATION_POLL_INTERVAL_MS,
    timeoutMs = CONFIRMATION_TIMEOUT_MS,
  },
) {
  const startedAt = Date.now();

  for (;;) {
    const statuses = await connection.getSignatureStatuses([signature]);
    const status = statuses?.value?.[0] ?? null;

    if (status?.err) return { value: { err: status.err } };
    if (isStatusConfirmed(status)) return { value: { err: null } };

    const blockHeight = await connection.getBlockHeight(commitment);
    if (blockHeight > lastValidBlockHeight) {
      throw new Error(`Signature ${signature} has expired: block height exceeded`);
    }

    if (Date.now() - startedAt >= timeoutMs) {
      throw new Error(`Transaction was not confirmed in ${(timeoutMs / 1000).toFixed(2)} seconds`);
    }

    await sleep(pollIntervalMs);
  }
}

module.exports = {
  confirmSignatureByPolling,
};
