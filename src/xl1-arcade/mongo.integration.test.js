import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { MongoArcadeStore } from './mongo-store.js';
import { ArcadeRewardService, GAME_RULES } from './reward-engine.js';
import { getArcadeConfig } from './config.js';
import { getMongoClient, closeMongo } from '../lib/mongo.js';

test('Mongo ledger: concurrent cap, replay recovery across midnight, rejected stale session',
  { skip: process.env.XL1_ARCADE_MONGO_TEST !== '1' }, async () => {
    await import('dotenv/config');
    const client = await getMongoClient();
    assert.ok(client, 'MongoDB is required for this integration test');
    const db = client.db(`xl1_arcade_test_${crypto.randomBytes(8).toString('hex')}`);
    try {
      const sessions = db.collection('sessions');
      const days = db.collection('days');
      await days.createIndex({ identityId: 1, rewardDay: 1 }, { unique: true });
      const store = new MongoArcadeStore();
      store.collections = async () => ({ sessions, days });
      let now = new Date('2026-09-20T12:00:00Z');
      const service = new ArcadeRewardService({ store, now: () => now,
        config: getArcadeConfig({ XL1_REWARD_PER_POINT: '3', XL1_DAILY_REWARD_CAP: '10' }) });
      const inputs = [];
      for (const game of ['diglew', 'pacmole', 'rootglide', 'burrowblaster']) {
        const s = await service.start({ identityId: 'cap-user', wallet: '1'.repeat(40), game });
        inputs.push({ identityId: s.identityId, sessionId: s._id, nonce: s.nonce, rawScore: GAME_RULES[game].divisor });
      }
      now = new Date(now.getTime() + 40000);
      const results = await Promise.all(Array.from({ length: 40 }, (_, i) => service.complete(inputs[i % 4])));
      assert.equal(new Set(results.map(r => r.sessionId)).size, 4);
      const summary = await service.summary('cap-user');
      assert.equal(summary.earnedXl1, '10');
      assert.equal(summary.recent.length, 4);
      const stats = await store.publicStats('2026-09-20', 10000000n);
      assert.equal(stats.distributedLifetimeXl1, '0');
      assert.equal(stats.simulatedLifetimeXl1, '10');

      now = new Date('2026-09-20T23:58:00Z');
      const s = await service.start({ identityId: 'recover-user', wallet: '1'.repeat(40), game: 'diglew' });
      now = new Date('2026-09-20T23:59:00Z');
      const input = { identityId: s.identityId, sessionId: s._id, nonce: s.nonce, rawScore: 250 };
      const originalUpdate = days.findOneAndUpdate.bind(days);
      days.findOneAndUpdate = async () => { throw new Error('injected_write_failure'); };
      await assert.rejects(() => service.complete(input), /injected_write_failure/);
      days.findOneAndUpdate = originalUpdate;
      now = new Date('2026-09-21T03:00:00Z');
      const recovered = await service.complete(input);
      assert.equal(recovered.rewardDay, '2026-09-20');
      assert.equal(recovered.actualXl1, '3');
      assert.equal((await days.findOne({ identityId: s.identityId })).rewards.length, 1);

      const old = await service.start({ identityId: 'stale-user', wallet: '1'.repeat(40), game: 'diglew' });
      await service.start({ identityId: 'stale-user', wallet: '1'.repeat(40), game: 'diglew' });
      await assert.rejects(() => store.reserveReward({ session: old, requestedUnits: 1n, capUnits: 10n,
        rateUnits: 1n, day: '2026-09-21', status: 'SIMULATED', mode: 'dry-run', now,
        rawScore: 250, eligiblePoints: 1 }), /session_not_active/);
      assert.equal(await days.countDocuments({ identityId: 'stale-user' }), 0);
    } finally {
      await db.dropDatabase();
      await closeMongo();
    }
  });
