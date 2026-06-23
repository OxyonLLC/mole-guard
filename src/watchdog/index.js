import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { Client, GatewayIntentBits } from 'discord.js';
import { z } from 'zod';
import { askClaude, isClaudeConfigured } from '../services/claude.js';

const schema = z.object({
  WATCHDOG_DISCORD_TOKEN: z.string().min(1),
  WATCHDOG_ALERT_CHANNEL_ID: z.string().min(1),
  WATCHDOG_PORT: z.coerce.number().default(8790),
  WATCHDOG_DATA_DIR: z.string().default('./data-watchdog'),
  WATCHDOG_HEARTBEAT_TOKEN: z.string().min(10),
  HEARTBEAT_TIMEOUT_SEC: z.coerce.number().default(90),
});

const cfg = schema.parse(process.env);

const stateFile = () => path.join(cfg.WATCHDOG_DATA_DIR, 'state.json');

function ensureDir() {
  if (!fs.existsSync(cfg.WATCHDOG_DATA_DIR)) fs.mkdirSync(cfg.WATCHDOG_DATA_DIR, { recursive: true });
}

function loadState() {
  try {
    if (!fs.existsSync(stateFile())) return { services: {} };
    return JSON.parse(fs.readFileSync(stateFile(), 'utf-8'));
  } catch {
    return { services: {} };
  }
}

function saveState(s) {
  const tmp = stateFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, stateFile());
}

function fmtDur(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  if (m <= 0) return `${s}s`;
  return `${m}m ${s}s`;
}

async function main() {
  ensureDir();
  const state = loadState();

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
    ],
  });
  await client.login(cfg.WATCHDOG_DISCORD_TOKEN);
  await new Promise((r) => client.once('clientReady', r));
  console.log(`🧿 Watchdog online as ${client.user.tag}`);

  const alertChannel = await client.channels.fetch(cfg.WATCHDOG_ALERT_CHANNEL_ID);


  const CLAUDE_SYSTEM_PROMPT = `
You are WinLEW Watchdog AI for the WinLEW ecosystem.
Help debug bot code, explain errors, and suggest safe fixes.
Keep answers short, practical, and production-focused.
Do not expose secrets, API keys, tokens, private config, or full .env values.
When debugging logs, focus on likely cause, safest fix, and next command to run.
  `.trim();

  function redactSecrets(text = '') {
    return String(text)
      .replace(/sk-ant-[A-Za-z0-9_-]+/g, '[REDACTED_ANTHROPIC_KEY]')
      .replace(/(DISCORD[_A-Z]*TOKEN\s*=\s*)[^\s\n]+/gi, '$1[REDACTED_DISCORD_TOKEN]')
      .replace(/(ANTHROPIC_API_KEY\s*=\s*)[^\s\n]+/gi, '$1[REDACTED_ANTHROPIC_KEY]')
      .replace(/([A-Za-z0-9_-]{23,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{27,})/g, '[REDACTED_DISCORD_TOKEN]');
  }

  async function replyLong(message, content) {
    const safe = redactSecrets(content || '').slice(0, 5600);
    const chunks = safe.match(/[\s\S]{1,1900}/g) || ['No response generated.'];
    await message.reply(chunks[0]);
    for (const chunk of chunks.slice(1)) {
      await message.channel.send(chunk);
    }
  }

  async function runClaudeCommand(message, prompt, overrides = {}) {
    if (!isClaudeConfigured()) {
      return message.reply('Claude is not configured yet. Add `ANTHROPIC_API_KEY` to the root `.env`, then restart watchdog.');
    }

    try {
      await message.channel.sendTyping();
      const reply = await askClaude(redactSecrets(prompt), {
        system: overrides.system || CLAUDE_SYSTEM_PROMPT,
        max_tokens: overrides.max_tokens || 700,
        temperature: overrides.temperature ?? 0.3,
      });
      return replyLong(message, reply);
    } catch (err) {
      console.error('[WATCHDOG][CLAUDE]', err);
      const status = err?.status ? ` status=${err.status}` : '';
      const type = err?.error?.type || err?.type || err?.name || 'unknown_error';
      const hint = String(err?.message || '').includes('model')
        ? ' Hint: check `CLAUDE_MODEL`; try `claude-sonnet-4-5-20250929`.'
        : '';
      return message.reply(`Claude failed (${type}${status}). Check watchdog console logs for \`[WATCHDOG][CLAUDE]\`.${hint}`);
    }
  }

  client.on('messageCreate', async (message) => {
    if (!message?.content || message.author?.bot) return;

    const content = message.content.trim();

    if (content === '!wd-help' || content === '!watchdog-help') {
      return message.reply([
        '**WinLEW Watchdog commands**',
        '`!wd <question>` — ask the WinLEW Watchdog AI from the watchdog bot',
        '`!watchdog <question>` — full alias for `!wd`',
        '`!debug <error/log>` — explains likely cause + safest fix',
        '`!wd-ping` / `!watchdog-ping` — confirms watchdog can see the Claude config without spending tokens',
        '`!wd-test` / `!watchdog-test` — makes a tiny live Claude API call',
      ].join('\n'));
    }

    if (content === '!wd-ping' || content === '!watchdog-ping') {
      const model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-5-20250929';
      return message.reply(`Claude config: ${isClaudeConfigured() ? '✅ API key loaded' : '❌ missing API key'} | model: \`${model}\``);
    }

    if (content === '!wd-test' || content === '!watchdog-test') {
      return runClaudeCommand(message, 'Reply in one short sentence: WinLEW Watchdog AI test is online.', {
        max_tokens: 80,
        temperature: 0,
      });
    }

    if (content.startsWith('!wd ') || content.startsWith('!watchdog ')) {
      const prompt = content.startsWith('!watchdog ')
        ? content.slice('!watchdog '.length).trim()
        : content.slice('!wd '.length).trim();

      if (!prompt) return message.reply('Ask the WinLEW Watchdog something after `!wd`.');
      return runClaudeCommand(message, prompt);
    }

    if (content.startsWith('!debug ')) {
      const prompt = content.slice('!debug '.length).trim();
      if (!prompt) return message.reply('Paste the error or log after `!debug`.');

      return runClaudeCommand(message, `Debug this WinLEW Watchdog/Mole-Guard issue. Give: 1) likely cause, 2) safest fix, 3) exact next command or file to check.\n\n${prompt}`, {
        max_tokens: 900,
        temperature: 0.2,
      });
    }
  });

  async function sendAlert(type, service, rec, extra) {
  if (!alertChannel?.send) return;

  if (type === 'offline') {
    const msg = rec.maintenance
      ? `🟡 **MAINTENANCE** — \`${service}\` is offline (planned). ${rec.maintenance_reason ? `Reason: ${rec.maintenance_reason}` : ''}`
      : `🔴 **OFFLINE** — \`${service}\` missed heartbeat (last seen ${fmtDur(extra)} ago).`;
    await alertChannel.send(msg);
    return;
  }

  if (type === 'crash') {
    const detail = typeof extra === 'object' && extra ? extra : {};
    const code = detail.code ?? '?';
    const signal = detail.signal ?? '';
    const msg = `⚠️ **STOPPED** — \`${service}\` exited ${signal ? `(signal ${signal}) ` : ''}with code **${code}**.`;
    await alertChannel.send(msg);
    return;
  }

  // online/default
  const msg = `🟢 **ONLINE** — \`${service}\` heartbeat restored.`;
  await alertChannel.send(msg);
}

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(morgan('dev'));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.post('/heartbeat', (req, res) => {
    const auth = String(req.headers.authorization || '');
    if (auth !== `Bearer ${cfg.WATCHDOG_HEARTBEAT_TOKEN}`) return res.status(401).json({ error: 'unauthorized' });

    const { service, ts, kind, maintenance, maintenance_reason } = req.body || {};
    if (!service || !ts) return res.status(400).json({ error: 'missing_fields' });

    const now = Math.floor(Date.now()/1000);
    const rec = state.services[service] || { status: 'unknown' };
    rec.last_ts = Number(ts);
    rec.last_kind = kind || 'heartbeat';
    rec.maintenance = Boolean(maintenance);
    rec.maintenance_reason = maintenance_reason || null;
    rec.last_seen_at = now;

    state.services[service] = rec;
    saveState(state);
    res.json({ ok: true });
  });

  app.post('/event', async (req, res) => {
  const auth = String(req.headers.authorization || '');
  if (auth !== `Bearer ${cfg.WATCHDOG_HEARTBEAT_TOKEN}`) return res.status(401).json({ error: 'unauthorized' });

  const { service, event, code, signal, message } = req.body || {};
  if (!service || !event) return res.status(400).json({ error: 'missing_fields' });

  const now = Math.floor(Date.now()/1000);
  const rec = state.services[service] || { status: 'unknown' };

  rec.last_event = String(event);
  rec.last_event_ts = now;
  if (message) rec.last_event_msg = String(message).slice(0, 500);

  if (event === 'exit' || event === 'crash') {
    rec.status = 'offline';
    rec.offline_since = rec.offline_since || now;
    await sendAlert('crash', service, rec, { code, signal }).catch(console.error);
  } else if (event === 'online') {
    rec.status = 'online';
    rec.offline_since = null;
    await sendAlert('online', service, rec, null).catch(console.error);
  }

  state.services[service] = rec;
  saveState(state);
  return res.json({ ok: true });
});

const watchdogHost = process.env.WATCHDOG_HOST || process.env.HOST || undefined;
app.listen(cfg.WATCHDOG_PORT, watchdogHost, () => {
    const shownHost = watchdogHost || '0.0.0.0';
    console.log(`🌐 Watchdog web on http://${shownHost}:${cfg.WATCHDOG_PORT}`);
  });

  setInterval(async () => {
    const now = Math.floor(Date.now()/1000);
    for (const [service, rec] of Object.entries(state.services)) {
      const age = now - Number(rec.last_ts || 0);
      const isOffline = age > cfg.HEARTBEAT_TIMEOUT_SEC;

      if (isOffline && rec.status !== 'offline') {
        rec.status = 'offline';
        rec.offline_since = now;
        await sendAlert('offline', service, rec, age).catch(console.error);
        saveState(state);
      }

      if (!isOffline && rec.status === 'offline') {
        rec.status = 'online';
        const downFor = now - Number(rec.offline_since || now);
        await sendAlert('online', service, rec, downFor).catch(console.error);
        saveState(state);
      }

      if (!isOffline && rec.status === 'unknown') {
        rec.status = 'online';
        saveState(state);
      }
    }
  }, 15_000);
}

main().catch((e) => {
  console.error('Watchdog fatal:', e);
  process.exit(1);
});
