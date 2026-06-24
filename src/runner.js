import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';

const SERVICES = {
  mole: { label: 'mole', entry: 'src/index.js', envFile: '.env' },
  faucet: { label: 'faucet', entry: 'src/faucet/bot.js', envFile: 'src/faucet/.env' },
  quiz: { label: 'quiz', entry: 'src/quiz/index.js', envFile: 'src/quiz/.env' },
  quizpayouts: { label: 'quiz-payouts', entry: 'src/quiz/payout-worker.js', envFile: 'src/quiz/.env' },
  gamepayouts: { label: 'game-payouts', entry: 'src/games/payout-worker.js', envFile: '.env' },
  watchdog: { label: 'watchdog', entry: 'src/watchdog/index.js', envFile: '.env' },
  public: { label: 'public', entry: 'src/public-server.js', envFile: '.env' },
  geoagora: { label: 'geoagora', entry: 'src/geoagora/index.js', envFile: '.env' },
};


function isTruthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase())
}

function shouldSpawnService(key, env) {
  if (key !== 'geoagora') return true
  return isTruthy(env.GEOAGORA_BOT_ENABLED) && Boolean(String(env.GEOAGORA_DISCORD_BOT_TOKEN || '').trim())
}
function parseDotEnv(contents) {
  const out = {};
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function loadEnvFile(absPath) {
  if (!absPath) return {};
  if (!fs.existsSync(absPath)) return {};
  const txt = fs.readFileSync(absPath, 'utf-8');
  return parseDotEnv(txt);
}

function spawnService(key) {
  const svc = SERVICES[key];
  if (!svc) throw new Error(`Unknown service: ${key}`);

  const projectRoot = process.cwd();
  const absEntry = path.resolve(projectRoot, svc.entry);
  const cwd = path.dirname(absEntry);
  const relEntry = path.basename(absEntry);

  // Load root .env first so shared values like WINLEW_MINT and SOLANA_RPC
  // are available to all services, then let the service-specific env file
  // override only what it needs (usually bot token / ids).
  const rootEnv = loadEnvFile(path.resolve(projectRoot, '.env'));
  const absEnvFile = svc.envFile ? path.resolve(projectRoot, svc.envFile) : null;
  const fileEnv = loadEnvFile(absEnvFile);
  const childEnv = { ...process.env, ...rootEnv, ...fileEnv };

  if (!shouldSpawnService(key, childEnv)) {
    console.log(`[runner] skipping ${svc.label} (disabled or missing token)`);
    return null;
  }

  const child = spawn(process.execPath, [relEntry], {
    cwd,
    stdio: 'inherit',
    env: childEnv,
  });

  child.on('exit', (code, signal) => {
    const sig = signal ? ` (signal ${signal})` : '';
    console.warn(`[runner] ${svc.label} exited with code ${code}${sig}`);
  });

  child.on('error', (err) => {
    console.error(`[runner] ${svc.label} error:`, err);
  });

  return child;
}

function usage() {
  console.log(`Usage:
  node src/runner.js all
  node src/runner.js mole
  node src/runner.js faucet
  node src/runner.js quiz
  node src/runner.js quizpayouts
  node src/runner.js watchdog
  node src/runner.js public
  node src/runner.js geoagora
`);
}

const arg = process.argv[2];
if (!arg) {
  usage();
  process.exit(1);
}

if (arg === 'all') {
  for (const key of Object.keys(SERVICES)) spawnService(key);
} else if (SERVICES[arg]) {
  spawnService(arg);
} else {
  usage();
  process.exit(1);
}
