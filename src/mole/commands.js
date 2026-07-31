import pkg from "discord.js";
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = pkg;

import { getConfig } from "./config.js";
import { createSession } from "./sessions.js";
import { getUserContributionSummary } from "./contributions.js";
import { getMintSnapshot } from "./solana.js";
import { getVotePriceInWinlew, USD_PER_VOTE, MAX_PURCHASED_VOTES_PER_PROPOSAL } from "./governancePricing.js";

function rolesFromFlags(flags = {}) {
  const roles = ["Verified Wallet"];
  if (flags.token_holder) roles.push("WinLEW Holder");
  if (flags.lewcrew_1m) roles.push("LewCrew 1M");
  if (flags.lewcrew_10m) roles.push("LewCrew 10M");
  if (flags.lewcrew_100m) roles.push("LewCrew 100M");
  if (flags.contributor) roles.push("Contributor");
  if (flags.governance_voter) roles.push("Governance Voter");
  return roles;
}

function getGamingHubUrl(cfg) {
  const configured = cfg.GAMING_HUB_URL || `${cfg.SITE_BASE_URL.replace(/\/$/, "")}/mole-hub/`;
  // Existing deployments may still carry the previous value in an untracked
  // .env file. Migrate that value in memory so a git pull is enough.
  return String(configured).replace(/\/gaming-hub\/?$/i, "/mole-hub/");
}

function buildSessionLinkedGamingHubUrl(cfg, discordUserId) {
  const url = new URL(getGamingHubUrl(cfg));
  const session = createSession(discordUserId, cfg.DISCORD_ACTIVITY_SESSION_TTL_SEC);
  url.searchParams.set("platform", "discord");
  url.searchParams.set("discord_activity", "1");
  url.searchParams.set("session", session);
  url.searchParams.set("app", "mole");
  return { url: url.toString(), sessionTtlSec: cfg.DISCORD_ACTIVITY_SESSION_TTL_SEC };
}

function formatSessionWindow(ttlSec) {
  const hours = Math.max(1, Math.round(Number(ttlSec || 0) / 3600));
  return hours === 1 ? "about 1 hour" : `about ${hours} hours`;
}

function canLaunchEmbeddedHub(interaction, cfg) {
  if (!cfg.DISCORD_ACTIVITY_ENABLED) return false;
  const appFlags = interaction.client.application?.flags?.toArray?.() || [];
  return appFlags.includes("Embedded");
}

async function apiJson(url, body) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { error: text }; }
  if (!r.ok) throw new Error(json?.error || text || `HTTP ${r.status}`);
  return json;
}

export const commandInventory = [
  { path: '/mole link [app]', description: 'Open the linked roles and wallet verification flow.', audience: 'all', category: 'Verification' },
  { path: '/mole sync [app]', description: 'Re-sync roles from the saved wallet link.', audience: 'all', category: 'Verification' },
  { path: '/mole status', description: 'Show Mole Guard endpoints and health links.', audience: 'all', category: 'Status' },
  { path: '/mole votes', description: 'Check your Governance Vote Fund total and purchased vote weight.', audience: 'all', category: 'Governance' },
  { path: '/game hub', description: 'Open the WinLEW Gaming Hub.', audience: 'all', category: 'Gaming' },
];

export const commandData = [
  new SlashCommandBuilder()
    .setName("mole")
    .setDescription("Mole Guard verification and status commands")
    .addSubcommand((sc) =>
      sc
        .setName("link")
        .setDescription("Open the linked roles and wallet verification flow")
        .addStringOption((opt) =>
          opt
            .setName("app")
            .setDescription("Which Discord app to link")
            .addChoices(
              { name: "The Mole Guard (Linked Roles)", value: "mole" },
              { name: "WinLEW Utility Bot (optional)", value: "utility" }
            )
            .setRequired(false)
        )
    )
    .addSubcommand((sc) =>
      sc
        .setName("sync")
        .setDescription("Re-sync roles from the saved wallet link")
        .addStringOption((opt) =>
          opt
            .setName("app")
            .setDescription("Which Discord app to sync")
            .addChoices(
              { name: "The Mole Guard (Linked Roles)", value: "mole" },
              { name: "WinLEW Utility Bot (optional)", value: "utility" }
            )
            .setRequired(false)
        )
    )
    .addSubcommand((sc) => sc.setName("status").setDescription("Show Mole Guard endpoints and health links"))
    .addSubcommand((sc) => sc.setName("votes").setDescription("Check your Governance Vote Fund total and purchased vote weight"))
    .toJSON(),
  new SlashCommandBuilder()
    .setName("game")
    .setDescription("WinLEW Gaming Hub commands")
    .addSubcommand((sc) =>
      sc
        .setName("hub")
        .setDescription("Open the WinLEW Gaming Hub")
    )
    .toJSON(),
];

export async function handleGame(interaction) {
  const cfg = getConfig();
  const sub = interaction.options.getSubcommand();
  const linkedHub = buildSessionLinkedGamingHubUrl(cfg, interaction.user.id);

  if (sub === "hub") {
    if (canLaunchEmbeddedHub(interaction, cfg)) {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel("Open Browser Fallback")
          .setURL(linkedHub.url),
      );

      try {
        await interaction.launchActivity();
        return interaction.followUp({
          ephemeral: true,
          content:
            `🎮 Discord Activity launched.
` +
            `Mole Hub now mints its own Discord rewards session inside the Activity, so WinLEW claims can attach automatically when the Activity opens.
` +
            `If the embedded launch has trouble on this client, the fallback button below opens the same hub in your browser with a rewards session pre-attached for ${formatSessionWindow(linkedHub.sessionTtlSec)}.`,
          components: [row],
        });
      } catch (error) {
        console.warn("[mole] /game hub activity launch failed, falling back to browser link:", error?.message || error);
        const payload = {
          ephemeral: true,
          content:
            `🎮 Discord couldn't launch the embedded Mole Hub on this client.
` +
            `Use the button below to open the same hub in your browser with a rewards session pre-attached for ${formatSessionWindow(linkedHub.sessionTtlSec)}.`,
          components: [row],
        };
        if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
        return interaction.reply(payload);
      }
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Open Gaming Hub").setURL(linkedHub.url)
    );
    const intro = cfg.DISCORD_ACTIVITY_ENABLED
      ? "🎮 The embedded Discord Activity is not available for this app/client, so the Mole Hub is opening in your browser instead."
      : "🎮 WinLEW Gaming Hub is ready.";

    return interaction.editReply({
      content:
        `${intro}
` +
        `Destination: ${linkedHub.url}
` +
        `This link already carries your Discord-linked rewards session for DigLEW, Pac-Mole, and the other Mole Hub games.`,
      components: [row],
    });
  }
}

export async function handleMole(interaction) {
  const cfg = getConfig();
  const sub = interaction.options.getSubcommand();

  if (sub === "status") {
    return interaction.editReply({
      content:
        `🛡️ Mole Guard online.
` +
        `API / OAuth: ${cfg.PUBLIC_BASE_URL}
` +
        `Verify UI: ${cfg.VERIFY_UI_URL}
` +
        `Bot Services: ${cfg.BOT_SERVICES_URL}
` +
        `Gaming Hub: ${getGamingHubUrl(cfg)}
` +
        `Health UI: ${cfg.WATCHDOG_URL}
` +
        `Bot sync endpoint: ${cfg.PUBLIC_BASE_URL}/api/roles/sync-bot`,
    });
  }

  if (sub === "link") {
    const appKey = interaction.options.getString("app") || "mole";
    const url =
      appKey === "utility"
        ? `${cfg.PUBLIC_BASE_URL}/linked-role/utility`
        : `${cfg.PUBLIC_BASE_URL}/linked-role/mole`;

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Start Verification").setURL(url)
    );

    return interaction.editReply({
      content: `🔗 Click to link your wallet + sync roles.
App: **${appKey}**`,
      components: [row],
    });
  }

  if (sub === "sync") {
    const appKey = interaction.options.getString("app") || "mole";

    if (!cfg.BOT_SYNC_SECRET) {
      return interaction.editReply(
        "❌ BOT_SYNC_SECRET is missing in .env (server + bot must share it)."
      );
    }

    try {
      const userId = interaction.user.id;

      const pushed = await apiJson(`${cfg.PUBLIC_BASE_URL}/api/roles/sync-bot`, {
        secret: cfg.BOT_SYNC_SECRET,
        userId,
        app: appKey,
      });

      const roles = rolesFromFlags(pushed.flags);
      const bal = Number(pushed.balance || 0);

      return interaction.editReply(
        `✅ Synced!
` +
          `App: **${appKey}**
` +
          `Wallet: \`${pushed.wallet}\`
` +
          `Balance: **${bal.toLocaleString()} WinLEW**
` +
          `Roles: ${roles.map((r) => `**${r}**`).join(", ")}`
      );
    } catch (e) {
      return interaction.editReply(`❌ Sync failed: ${e?.message || e}`);
    }
  }

  if (sub === "votes") {
    try {
      const [summary, mint] = await Promise.all([
        getUserContributionSummary(interaction.user.id),
        getMintSnapshot().catch(() => null),
      ]);
      const governanceTotal = Number(summary?.byCause?.governance || 0);
      const siteBase = String(cfg.SITE_BASE_URL || "").replace(/\/$/, "");

      if (governanceTotal <= 0) {
        return interaction.editReply(
          `🗳️ You haven't contributed to the Governance Vote Fund yet.\n` +
            `Every WinLEW sent there is worth roughly $${USD_PER_VOTE} of extra vote weight (capped at ${MAX_PURCHASED_VOTES_PER_PROPOSAL} per proposal), on top of your one free vote as a verified holder.\n` +
            `Contribute here: ${siteBase}/contribute/?cause=governance`
        );
      }

      const supply = Number(mint?.supply);
      const pricing = supply > 0 ? getVotePriceInWinlew({ supply }) : { ok: false };
      if (!pricing.ok) {
        return interaction.editReply(
          `🗳️ Governance Vote Fund total: **${governanceTotal.toLocaleString()} WinLEW**\n` +
            `Current vote pricing isn't available right now (no recent price samples) — check back shortly or see /governance/ for the live number.`
        );
      }

      // Overview only, not allocation-aware — the exact per-proposal number
      // (src/mole/governanceVoteCredits.js) also excludes whatever's already
      // committed to OTHER open proposals from the same shared pool, so the
      // real number on a specific proposal's page can be slightly lower.
      const theoreticalVotes = Math.min(MAX_PURCHASED_VOTES_PER_PROPOSAL, Math.floor(governanceTotal / pricing.winlewPerVote));
      return interaction.editReply(
        `🗳️ Governance Vote Fund total: **${governanceTotal.toLocaleString()} WinLEW**\n` +
          `Current price: ~${pricing.winlewPerVote.toLocaleString(undefined, { maximumFractionDigits: 0 })} WinLEW per vote ($${USD_PER_VOTE}, 3-day average)\n` +
          `Up to **${theoreticalVotes} purchased vote${theoreticalVotes === 1 ? "" : "s"}** available (capped at ${MAX_PURCHASED_VOTES_PER_PROPOSAL} per proposal), on top of your free vote as a verified holder.\n` +
          `_This is an overview — see the specific proposal on /governance/ for the exact live number, since funds already committed to another open proposal reduce what's available here._`
      );
    } catch (e) {
      return interaction.editReply(`❌ Couldn't check your vote weight: ${e?.message || e}`);
    }
  }
}
