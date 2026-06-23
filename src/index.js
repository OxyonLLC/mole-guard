import 'dotenv/config';
import { ensureDataDir, initMoleStorage } from './mole/storage.js';
import { startWeb } from './mole/web.js';
import { startBot } from './mole/bot.js';
import { startHeartbeatSender } from './mole/heartbeatSender.js';
import { runGuildRoleDiagnostics } from './mole/guildRoles.js';
import { syncAllLinkedWalletMirrors } from './mole/walletLink.js';
import { isMongoEnabled, pingMongo } from './lib/mongo.js';

async function main() {
  ensureDataDir();
  if (isMongoEnabled()) {
    try {
      const ping = await pingMongo();
      if (ping.ok) console.log(`[mongo] Mole-Guard connected to ${ping.database}`);
    } catch (error) {
      console.warn('[mongo] startup ping failed:', error?.message || error);
    }
  }

  await initMoleStorage().catch((error) => {
    console.warn('[mongo-storage] bootstrap failed:', error?.message || error);
  });

  syncAllLinkedWalletMirrors();

  await runGuildRoleDiagnostics().catch((e) => {
    console.warn('[guild-role-diagnostics] startup check failed:', e?.message || e);
  });
  const launches = [startWeb(), startBot(), startHeartbeatSender()];
  await Promise.all(launches);
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
