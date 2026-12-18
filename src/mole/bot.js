import pkg from 'discord.js';
const { Client, GatewayIntentBits } = pkg;

import { getConfig } from './config.js';
import { handleMole, handleGame, handleMoleAutocomplete, handleMoleProposeModal } from './commands.js';

export async function startBot() {
  const cfg = getConfig();
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  client.on('clientReady', () => {
    console.log(`🕵️‍♂️ The Mole Guard online as ${client.user.tag}`);
    startVerificationReminders(client).catch((e) => console.warn('[reminders] not started:', e?.message || e));
  });

  // Helpful diagnostics so you can see why an interaction might fail
  process.on('unhandledRejection', (e) => console.error('[mole] unhandledRejection', e));
  process.on('uncaughtException', (e) => console.error('[mole] uncaughtException', e));

  client.on('interactionCreate', async (interaction) => {
    // Governance autocomplete (/mole vote|myvote option suggestions) —
    // must respond fast and never with a visible message.
    if (interaction.isAutocomplete()) {
      if (interaction.commandName !== 'mole') return;
      await handleMoleAutocomplete(interaction).catch((e) => {
        console.warn('[mole] autocomplete failed:', e?.message || e);
        interaction.respond([]).catch(() => {});
      });
      return;
    }

    // /mole propose modal submit — arrives as its own interaction type.
    if (interaction.isModalSubmit()) {
      if (String(interaction.customId || '').startsWith('mole-propose:')) {
        await handleMoleProposeModal(interaction).catch((e) => console.error('[mole] propose modal error:', e));
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;
    if (!['mole', 'game'].includes(interaction.commandName)) return;
    try {
      const subcommand = interaction.options.getSubcommand(false);
      const appFlags = interaction.client.application?.flags?.toArray?.() || [];
      const launchActivityDirectly =
        interaction.commandName === 'game'
        && subcommand === 'hub'
        && cfg.DISCORD_ACTIVITY_ENABLED
        && appFlags.includes('Embedded');

      // /mole propose answers with a modal, which Discord only accepts as
      // the FIRST response — deferring first would break it.
      const answersWithModal = interaction.commandName === 'mole' && subcommand === 'propose';

      // Discord requires *some* response quickly. Defer immediately.
      if (!launchActivityDirectly && !answersWithModal && !interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral: true });
      }
      if (interaction.commandName === 'mole') await handleMole(interaction);
      if (interaction.commandName === 'game') await handleGame(interaction);
    } catch (e) {
      console.error(e);
      const msg = '❌ Mole Guard error.';
      if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(()=>{});
      else await interaction.reply({ content: msg, ephemeral: true }).catch(()=>{});
    }
  });

  await client.login(cfg.DISCORD_TOKEN);
  await client.application?.fetch().catch((error) => {
    console.warn('[mole] application fetch failed:', error?.message || error);
  });
}

// Opt-in verification/HODL reminders (src/mole/verificationReminders.js). Does nothing unless
// VERIFICATION_REMINDERS_ENABLED=true, so deploying this code sends no DM. Hourly; each reminder is sent at most once.
async function startVerificationReminders(client) {
  const R = await import('./verificationReminders.js');
  if (!R.remindersEnabled()) { console.log('[reminders] disabled (VERIFICATION_REMINDERS_ENABLED is not true)'); return; }
  const { listLinkedProfiles, getWalletVerificationStatus } = await import('./walletLink.js');
  const { myHodlStatus, liveHodlDeps } = await import('./hodlMyStatus.js');
  const hodl = await import('./hodlStore.js');
  const siteBase = String(getConfig().SITE_BASE_URL || '').replace(/\/$/, '');
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const prefs = R.readPrefs();
      const nowSec = Math.floor(Date.now() / 1000);
      const people = listLinkedProfiles()
        .filter((p) => prefs[String(p.discordUserId)]?.optedIn)
        .map((p) => ({ discordUserId: p.discordUserId, expiresAtSec: Number(getWalletVerificationStatus(p.record, nowSec)?.expires_at || 0) }));
      if (!people.length) return;
      await hodl.refreshHodlStore().catch(() => {});
      const epoch = hodl.getActiveEpoch();
      const deps = epoch ? await liveHodlDeps() : null;
      const plan = await R.planReminders({
        prefs, people, nowSec, verifyUrl: `${siteBase}/verify/`,
        forecast: epoch ? (id) => myHodlStatus({ discordUserId: id, epoch, ...deps }) : null,
      });
      const results = await R.runReminders({
        plan,
        send: async (id, text) => { try { await (await client.users.fetch(String(id))).send(text); return true; } catch { return false; } },
      });
      if (results.length) console.log(`[reminders] ${results.filter((r) => r.delivered).length}/${results.length} delivered`);
    } catch (e) {
      console.warn('[reminders] tick failed:', e?.message || e);
    } finally {
      running = false;
    }
  };
  setInterval(tick, 60 * 60 * 1000).unref?.();
  setTimeout(tick, 60 * 1000).unref?.();
}

