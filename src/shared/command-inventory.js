import quizCommandModule from '../quiz/command-data.cjs';
import { commandInventory as moleSlashInventory } from '../mole/commands.js';

const { commandInventory: quizSlashInventory = [] } = quizCommandModule;

const PREFIX_GROUPS = [
  {
    title: 'Quick Start',
    entries: [
      { primary: 'help', aliases: ['menu'], usage: 'help', description: 'Show the quick-start overview.' },
      { primary: 'commands', aliases: ['fhelp'], usage: 'commands', description: 'Show the full command catalog.' },
      { primary: 'navigation', aliases: ['nav'], usage: 'navigation', description: 'Show grouped shortcuts by area.' },
    ],
  },
  {
    title: 'Identity & Wallets',
    entries: [
      { primary: 'register', aliases: ['save', 'setwallet', 'linkwallet'], usage: 'register <wallet-or-domain>', description: 'Register a wallet for airdrops and manual fallback; Mole Guard verification now auto-saves faucet + payout wallets.' },
      { primary: 'mywallet', aliases: ['savedwallet'], usage: 'mywallet', description: 'Show your saved wallet and current balance.' },
      { primary: 'whoami', aliases: ['me'], usage: 'whoami', description: 'Show your Discord identity, linked wallet, and faucet cooldown.' },
      { primary: 'unlinkwallet', aliases: ['forgetwallet'], usage: 'unlinkwallet', description: 'Remove the saved wallet from faucet + Mole Guard storage.' },
      { primary: 'reverse', usage: 'reverse <solana-pubkey>', description: 'Reverse lookup an SNS name for a Solana address.' },
    ],
  },
  {
    title: 'Faucet & Token',
    entries: [
      { primary: 'faucet', aliases: ['drip'], usage: 'faucet <wallet-or-domain>', description: 'Claim {DRIP} {TOKEN_SYMBOL} from the faucet.' },
      { primary: 'faucetstatus', usage: 'faucetstatus', description: 'Show claim readiness, holder floor, and cooldown.' },
      { primary: 'balance', usage: 'balance <wallet-or-domain>', description: 'Check a {TOKEN_SYMBOL} token balance.' },
      { primary: 'supply', usage: 'supply', description: 'Show total token supply.' },
      { primary: 'uptime', usage: 'uptime', description: 'Show bot uptime.' },
    ],
  },
  {
    title: 'Market Data',
    entries: [
      { primary: 'price', usage: 'price', description: 'Show the best current market price.' },
      { primary: 'data', usage: 'data', description: 'Show all market sources in one message.' },
      { primary: 'ddata', usage: 'ddata', description: 'DexScreener market data.' },
      { primary: 'gdata', usage: 'gdata', description: 'GeckoTerminal market data.' },
      { primary: 'pdata', usage: 'pdata', description: 'Pump.fun market data.' },
      { primary: 'rdata', usage: 'rdata', description: 'Raydium market data.' },
      { primary: 'sdata', usage: 'sdata', description: 'Solscan market data.' },
    ],
  },
  {
    title: 'Links & Public Wallets',
    entries: [
      { primary: 'links', aliases: ['socials'], usage: 'links', description: 'Show social, website, and chart links.' },
      { primary: 'quicklinks', aliases: ['buylinks'], usage: 'quicklinks', description: 'Show direct buy and chart shortcuts.' },
      { primary: 'buy', usage: 'buy', description: 'Open the Pump.fun coin page.' },
      { primary: 'swap', usage: 'swap', description: 'Open the Raydium swap link.' },
      { primary: 'dexscreener', usage: 'dexscreener', description: 'Open DexScreener.' },
      { primary: 'geckoterminal', usage: 'geckoterminal', description: 'Open GeckoTerminal.' },
      { primary: 'cmc', usage: 'cmc', description: 'Open CoinMarketCap DexScan.' },
      { primary: 'website', usage: 'website', description: 'Open the official website.' },
      { primary: 'rugcheck', usage: 'rugcheck', description: 'Open RugCheck.' },
      { primary: 'rpc', aliases: ['rpcstatus', 'endpoint'], usage: 'rpc', description: 'Show the active Solana RPC endpoint safely.' },
      { primary: 'wallet', usage: 'wallet', description: 'Show the public faucet wallet.' },
      { primary: 'xwallet', usage: 'xwallet', description: 'Show the public project wallet.' },
      { primary: 'devwallet', usage: 'devwallet', description: 'Show the public developer wallet.' },
    ],
  },
  {
    title: 'Moderator & Admin',
    entries: [
      { primary: 'modhelp', usage: 'modhelp', description: 'Show the moderator command list.', audience: 'admin' },
      { primary: 'send', usage: 'send <wallet-or-domain>', description: 'Manual send helper.', audience: 'admin' },
      { primary: 'debugprice', usage: 'debugprice', description: 'Show raw diagnostics for all price sources.', audience: 'admin' },
      { primary: 'restart', usage: 'restart', description: 'Restart the faucet bot process.', audience: 'admin' },
    ],
  },
];

const SLASH_GROUPS = [
  { title: 'Slash Commands — Mole Guard', app: 'Mole Guard', entries: moleSlashInventory },
  { title: 'Slash Commands — Quiz / Utility', app: 'WinLEW Utility / Quiz', entries: quizSlashInventory },
];

const WATCHDOG_NOTES = [
  'Watchdog is a service module in this build, not a Discord slash-command app.',
  'Use the watchdog web endpoints for health, heartbeat, and event diagnostics.',
];

function applyVars(text, vars) {
  return String(text || '').replace(/\{([A-Z_]+)\}/g, (_, key) => {
    const value = vars[key];
    return value === undefined || value === null ? `{${key}}` : String(value);
  });
}

function fmtPrefix(prefix, usage) {
  return `\`${prefix}${usage}\``;
}

function fmtAliases(prefix, aliases = []) {
  if (!aliases.length) return '';
  return ` (aliases: ${aliases.map((alias) => `\`${prefix}${alias}\``).join(', ')})`;
}

function formatPrefixEntry(entry, vars) {
  return `• ${fmtPrefix(vars.PREFIX, entry.usage)} — ${applyVars(entry.description, vars)}${fmtAliases(vars.PREFIX, entry.aliases)}`;
}

function formatSlashEntry(entry) {
  return `• \`${entry.path}\` — ${entry.description}${entry.audience === 'admin' ? ' (Manage Server)' : ''}`;
}

function groupedSlashPreview() {
  return SLASH_GROUPS.map((group) => {
    const preview = group.entries.slice(0, 5).map((entry) => `\`${entry.path}\``).join(' • ');
    const suffix = group.entries.length > 5 ? ' • …' : '';
    return `• **${group.app}** → ${preview}${suffix}`;
  }).join('\n');
}

export function getCommandInventory() {
  return {
    prefixGroups: PREFIX_GROUPS,
    slashGroups: SLASH_GROUPS,
    watchdogNotes: WATCHDOG_NOTES,
  };
}

export function buildHelpOverview({ prefix = '!', tokenSymbol = 'WinLEW', dripAmount = 1000 } = {}) {
  const vars = { PREFIX: prefix, TOKEN_SYMBOL: tokenSymbol, DRIP: dripAmount };
  return [
    '👋 **Welcome to The WinLEW Utility BoT**',
    '',
    'Use this bot to save your wallet once, then claim the faucet, check balances, explore project links, and jump into Mole Guard + Quiz flows.',
    '',
    '**Quick start**',
    `1) Verify or save a wallet: ${'`/mole link`'} or ${fmtPrefix(prefix, 'save <sol. address>')}`,
    `2) Register for airdrops: ${fmtPrefix(prefix, 'register <sol. address>')} (optional fallback)`,
    `3) Claim the faucet: ${fmtPrefix(prefix, 'drip')} (${dripAmount} $${tokenSymbol} per claim, cooldown applies)`,
    `4) Check balance: ${fmtPrefix(prefix, 'balance')} or ${fmtPrefix(prefix, 'balance <sol. address>')}`,
    `5) Learn + earn: ${'`/startquiz`'} or ${'`/sponsorquiz sponsor:xyo`'}`,
    '',
    '**Explore**',
    `💧 Faucet tools → ${fmtPrefix(prefix, 'faucetstatus')} • ${fmtPrefix(prefix, 'mywallet')} • ${fmtPrefix(prefix, 'whoami')}`,
    `📊 Market & data → ${fmtPrefix(prefix, 'price')} • ${fmtPrefix(prefix, 'data')} • ${fmtPrefix(prefix, 'ddata')} • ${fmtPrefix(prefix, 'gdata')} • ${fmtPrefix(prefix, 'pdata')} • ${fmtPrefix(prefix, 'rdata')} • ${fmtPrefix(prefix, 'sdata')}`,
    `🔗 Links & navigation → ${fmtPrefix(prefix, 'links')} • ${fmtPrefix(prefix, 'quicklinks')} • ${fmtPrefix(prefix, 'navigation')}`,
    `🛡️ Mole Guard → ${'`/mole link`'} • ${'`/mole sync`'} • ${'`/mole status`'}`,
    `🎮 Gaming Hub → ${'`/game hub`'} • browser-based WinLEW play space`,
    `🧠 Quiz → ${'`/leaderboard`'} • ${'`/mypoints`'} • ${'`/cycleinfo`'} • ${'`/quizhelp`'}`,
    `🛠️ Full command list → ${fmtPrefix(prefix, 'commands')}`,
  ].join('\n');
}

export function buildCommandsCatalog({ prefix = '!', tokenSymbol = 'WinLEW', dripAmount = 1000 } = {}) {
  const vars = { PREFIX: prefix, TOKEN_SYMBOL: tokenSymbol, DRIP: dripAmount };
  const sections = [];

  sections.push('📚 **Full Command Catalog**');
  sections.push('');

  for (const group of PREFIX_GROUPS) {
    sections.push(`**${group.title}**`);
    sections.push(...group.entries.map((entry) => formatPrefixEntry(entry, vars)));
    sections.push('');
  }

  for (const group of SLASH_GROUPS) {
    sections.push(`**${group.title}**`);
    sections.push(...group.entries.map(formatSlashEntry));
    sections.push('');
  }

  sections.push('**Watchdog / Ops**');
  sections.push(...WATCHDOG_NOTES.map((note) => `• ${note}`));

  return sections.join('\n').trim();
}

export function buildNavigationMessage({ prefix = '!' } = {}) {
  const lines = ['🧭 **Navigation**', ''];
  for (const group of PREFIX_GROUPS) {
    const preview = group.entries.map((entry) => fmtPrefix(prefix, entry.primary)).join(' • ');
    lines.push(`**${group.title}**`);
    lines.push(`• ${preview}`);
    lines.push('');
  }
  lines.push('**Slash command lanes**');
  lines.push(groupedSlashPreview());
  lines.push('');
  lines.push('**Watchdog / Ops**');
  lines.push(`• ${WATCHDOG_NOTES[0]}`);
  return lines.join('\n').trim();
}
