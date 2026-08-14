const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { confirmSignatureByPolling } = require('../../src/shared/solanaConfirm.cjs');

const SIGNATURE =
  'mk9ggdxsxpnXkwuN3rr9R9CAEKq6CpbYdK8BKs1Hyf5LhNJbivPbd5E6M9aaXCzyJ5ybayDYfdSFSPidTMkVidH';

describe('confirmSignatureByPolling', () => {
  test('confirms by polling HTTP RPC methods and never calls confirmTransaction', async () => {
    let statusCalls = 0;
    let confirmTransactionCalls = 0;
    const connection = {
      async getSignatureStatuses() {
        statusCalls += 1;
        return {
          value: [statusCalls === 1
            ? { confirmationStatus: 'processed', confirmations: 1, err: null, slot: 123 }
            : { confirmationStatus: 'confirmed', confirmations: 0, err: null, slot: 124 }],
        };
      },
      async getBlockHeight() {
        return 100;
      },
      async confirmTransaction() {
        confirmTransactionCalls += 1;
        throw new Error('should_not_be_called');
      },
    };

    const result = await confirmSignatureByPolling(connection, {
      signature: SIGNATURE,
      lastValidBlockHeight: 200,
      pollIntervalMs: 0,
      timeoutMs: 1_000,
    });

    assert.deepEqual(result, { value: { err: null } });
    assert.equal(statusCalls, 2);
    assert.equal(confirmTransactionCalls, 0);
  });

  test('surfaces on-chain status errors from polling', async () => {
    const connection = {
      async getSignatureStatuses() {
        return { value: [{ confirmationStatus: 'confirmed', confirmations: 0, err: { InstructionError: [0, 'x'] }, slot: 123 }] };
      },
      async getBlockHeight() {
        return 100;
      },
    };

    const result = await confirmSignatureByPolling(connection, {
      signature: SIGNATURE,
      lastValidBlockHeight: 200,
      pollIntervalMs: 0,
      timeoutMs: 1_000,
    });

    assert.deepEqual(result, { value: { err: { InstructionError: [0, 'x'] } } });
  });

  test('treats block-height expiry as an error', async () => {
    const connection = {
      async getSignatureStatuses() {
        return { value: [null] };
      },
      async getBlockHeight() {
        return 201;
      },
    };

    await assert.rejects(
      () => confirmSignatureByPolling(connection, {
        signature: SIGNATURE,
        lastValidBlockHeight: 200,
        pollIntervalMs: 0,
        timeoutMs: 1_000,
      }),
      /block height exceeded/i,
    );
  });
});
