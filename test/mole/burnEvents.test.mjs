// Pure-function tests for the Burn Program data model. No I/O, no RPC — the
// seeded BURN_EVENTS are exact on-chain-verified records (see
// docs/burn-program.md); these tests exercise the summarization/progress
// math, not the underlying data's accuracy.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  BURN_EVENTS,
  BURN_EVENT_STATUSES,
  BURN_TARGET_BASE_UNITS,
  summarizeBurnEvents,
  computeBurnProgress,
  getBurnEventById,
} from '../../src/mole/burnEvents.js';

describe('burnEvents: seeded data integrity', () => {
  test('every seeded event has a unique id', () => {
    const ids = BURN_EVENTS.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  test('every seeded event has an amount as a string, never a number (no float risk)', () => {
    for (const event of BURN_EVENTS) {
      assert.equal(typeof event.amountBaseUnits, 'string');
      assert.doesNotThrow(() => BigInt(event.amountBaseUnits), `${event.id} amount must be a valid BigInt string`);
    }
  });

  test('every confirmed-burn event has a real explorer URL containing its own signature', () => {
    // Only CONFIRMED_BURN carries this guarantee. A PENDING_VERIFICATION
    // event (e.g. a claimed burn reconstructed from a supply delta rather
    // than a located transaction) legitimately has no signature yet — that
    // gap is exactly why it isn't CONFIRMED_BURN.
    for (const event of BURN_EVENTS) {
      if (event.status !== BURN_EVENT_STATUSES.CONFIRMED_BURN) continue;
      assert.ok(event.explorerUrl?.includes(event.signature), `${event.id}'s explorerUrl must reference its own signature`);
    }
  });

  test('every seeded event has a known, valid status', () => {
    const validStatuses = new Set(Object.values(BURN_EVENT_STATUSES));
    for (const event of BURN_EVENTS) {
      assert.ok(validStatuses.has(event.status), `${event.id} has an unrecognized status: ${event.status}`);
    }
  });
});

describe('burnEvents: summarizeBurnEvents', () => {
  test('empty input produces a zeroed, non-null summary', () => {
    const summary = summarizeBurnEvents([]);
    assert.equal(summary.eventCount, 0);
    assert.equal(summary.confirmedBurnedBaseUnits, '0');
    assert.equal(summary.stagedBaseUnits, '0');
  });

  test('only confirmed-burn events count toward the confirmed total', () => {
    const summary = summarizeBurnEvents([
      { amountBaseUnits: '1000000', status: BURN_EVENT_STATUSES.CONFIRMED_BURN },
      { amountBaseUnits: '500000', status: BURN_EVENT_STATUSES.TRANSFERRED_TO_BURN_WALLET },
      { amountBaseUnits: '250000', status: BURN_EVENT_STATUSES.PENDING_VERIFICATION },
    ]);
    assert.equal(summary.confirmedBurnedBaseUnits, '1000000');
    assert.equal(summary.confirmedEventCount, 1);
  });

  test('transferred-to-burn-wallet and queued events count as staged, never as confirmed', () => {
    const summary = summarizeBurnEvents([
      { amountBaseUnits: '2000000', status: BURN_EVENT_STATUSES.TRANSFERRED_TO_BURN_WALLET },
      { amountBaseUnits: '3000000', status: BURN_EVENT_STATUSES.QUEUED },
    ]);
    assert.equal(summary.confirmedBurnedBaseUnits, '0');
    assert.equal(summary.stagedBaseUnits, '5000000');
    assert.equal(summary.stagedEventCount, 2);
  });

  test('disputed and unknown events count toward neither confirmed nor staged', () => {
    const summary = summarizeBurnEvents([
      { amountBaseUnits: '9999999', status: BURN_EVENT_STATUSES.DISPUTED },
      { amountBaseUnits: '9999999', status: BURN_EVENT_STATUSES.UNKNOWN },
    ]);
    assert.equal(summary.confirmedBurnedBaseUnits, '0');
    assert.equal(summary.stagedBaseUnits, '0');
    assert.equal(summary.eventCount, 2, 'they still count toward the raw event total, just not toward either sum');
  });

  test('the real seeded BURN_EVENTS sum to the independently-verified on-chain total', () => {
    // 2 original 2025 burns + 29 BOOST TWAP burns (2026-07-22, promoted from
    // PENDING_VERIFICATION once independently located and verified — see
    // docs/burn-program.md §7).
    const summary = summarizeBurnEvents();
    assert.equal(summary.confirmedBurnedBaseUnits, '34828845977231');
    assert.equal(summary.confirmedEventCount, 31);
  });

  test('default parameter uses the real seeded BURN_EVENTS when called with no arguments', () => {
    const summary = summarizeBurnEvents();
    assert.equal(summary.eventCount, BURN_EVENTS.length);
  });
});

describe('burnEvents: computeBurnProgress', () => {
  test('zero burned is zero percent, full remaining', () => {
    const progress = computeBurnProgress('0', '100000000000000');
    assert.equal(progress.percentOfTarget, 0);
    assert.equal(progress.remainingBaseUnits, '100000000000000');
  });

  test('a value exactly at the target is 100%, zero remaining', () => {
    const progress = computeBurnProgress('100000000000000', '100000000000000');
    assert.equal(progress.percentOfTarget, 100);
    assert.equal(progress.remainingBaseUnits, '0');
  });

  test('a value beyond the target is clamped to 100%, remaining floors at zero (never negative)', () => {
    const progress = computeBurnProgress('999999999999999', '100000000000000');
    assert.equal(progress.percentOfTarget, 100);
    assert.equal(progress.remainingBaseUnits, '0');
  });

  test('percent is computed to one decimal place using integer arithmetic, not floating point', () => {
    // 1/3 of the target -> 33.3%, not a float-precision artifact like 33.33333333333333
    const progress = computeBurnProgress('33333333333333', '100000000000000');
    assert.equal(progress.percentOfTarget, 33.3);
  });

  test('the real seeded total against the real 100M target is 34.8%', () => {
    const progress = computeBurnProgress('34828845977231', BURN_TARGET_BASE_UNITS);
    assert.equal(progress.percentOfTarget, 34.8);
    assert.equal(progress.remainingBaseUnits, '65171154022769');
  });

  test('a non-positive target never divides by zero or throws', () => {
    assert.doesNotThrow(() => computeBurnProgress('500', '0'));
    assert.equal(computeBurnProgress('500', '0').percentOfTarget, 0);
  });
});

describe('burnEvents: getBurnEventById', () => {
  test('finds a real seeded event by id', () => {
    const event = getBurnEventById('burn-2025-02-22');
    assert.ok(event);
    assert.equal(event.amountBaseUnits, '1829373210000');
  });

  test('returns null for an unknown id, not undefined or a throw', () => {
    assert.equal(getBurnEventById('does-not-exist'), null);
  });
});
