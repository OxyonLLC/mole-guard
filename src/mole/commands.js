import pkg from "discord.js";
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = pkg;

import { getConfig } from "./config.js";

function rolesFromFlags(flags = {}) {
  const roles = ["Verified Wallet"];
  if (flags.token_holder) roles.push("WinLEW Holder");
  if (flags.lewcrew_1m) roles.push("LewCrew 1M");
  if (flags.lewcrew_10m) roles.push("LewCrew 10M");
  if (flags.lewcrew_100m) roles.push("LewCrew 100M");
  return roles;
}

function getGamingHubUrl(cfg) {
  const configured = cfg.GAMING_HUB_URL || `${cfg.SITE_BASE_URL.replace(/\/$/, "")}/mole-hub/`;
  // Existing deployments may still carry the previous value in an untracked
  // .env file. Migrate that value in memory so a git pull is enough.
  return String(configured).replace(/\/gaming-hub\/?$/i, "/mole-hub/");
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
  const gamingHubUrl = getGamingHubUrl(cfg);

  if (sub === "hub") {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Open Gaming Hub").setURL(gamingHubUrl)
    );

    return interaction.editReply({
      content:
        `🎮 WinLEW Gaming Hub is ready.
` +
        `Destination: ${gamingHubUrl}
` +
        `This is the website-side play space for DigLEW, Pac-Mole, and future browser games.`,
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
}
