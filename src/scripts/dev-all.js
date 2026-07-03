import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const ROOT = process.cwd();
const ENV_PATH = path.join(ROOT, '.env');
if (fs.existsSync(ENV_PATH)) dotenv.config({ path: ENV_PATH, override: true });

const PORT = Number(process.env.PORT || 8787);
const PUBLIC_BASE_URL = String(process.env.PUBLIC_BASE_URL || '').trim();
const NGROK_AUTHTOKEN = String(process.env.NGROK_AUTHTOKEN || '').trim();
const NGROK_ENABLED = !['0', 'false', 'no', 'off'].includes(
  String(process.env.NGROK_ENABLED ?? process.env.DEV_ALL_NGROK ?? 'true').trim().toLowerCase()
);

function parseDesiredNgrokUrl(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase();
    if (
      host.endsWith('.ngrok-free.dev') ||
      host.endsWith('.ngrok.app') ||
      host.endsWith('.ngrok.dev') ||
      host.endsWith('.ngrok.io')
    ) {
      return `${u.protocol}//${u.host}`;
    }
  } catch {}
  return null;
}

function spawnLogged(cmd, args, label, extraEnv = {}) {
  const child = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  const pipe = (stream, writer) => {
    stream.on('data', (buf) => {
      const text = buf.toString();
      for (const line of text.split(/\r?\n/)) {
        if (!line) continue;
        writer(`[${label}] ${line}\n`);
      }
    });
  };

  pipe(child.stdout, (s) => process.stdout.write(s));
  pipe(child.stderr, (s) => process.stderr.write(s));
  return child;
}

const children = [];
let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try { child.kill('SIGTERM'); } catch {}
    }
  }
  setTimeout(() => process.exit(code), 250);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const startAll = spawnLogged(process.execPath, ['src/runner.js', 'all'], 'start:all');
children.push(startAll);

const desiredUrl = parseDesiredNgrokUrl(PUBLIC_BASE_URL);
const ngrokArgs = ['http', String(PORT)];
if (desiredUrl) ngrokArgs.push('--url', desiredUrl);
if (NGROK_AUTHTOKEN) ngrokArgs.push('--authtoken', NGROK_AUTHTOKEN);

if (NGROK_ENABLED) {
  setTimeout(() => {
    const ngrok = spawnLogged('ngrok', ngrokArgs, 'ngrok');
    ngrok.on('error', (err) => {
      console.error(`[dev:all] failed to start ngrok: ${err.message}`);
      console.error('[dev:all] install ngrok and/or add it to PATH, then retry, or set NGROK_ENABLED=false.');
      console.error('[dev:all] WinLEW services are still running; only public tunnel access is unavailable.');
    });
    ngrok.on('exit', (code) => {
      if (!shuttingDown && code && code !== 0) {
        console.error(`[dev:all] ngrok exited with code ${code}`);
        console.error('[dev:all] WinLEW services remain online. Restart only ngrok after fixing the tunnel issue.');
      }
    });
    children.push(ngrok);

    if (desiredUrl) {
      console.log(`[dev:all] ngrok reserved URL target: ${desiredUrl}`);
    } else {
      console.log(`[dev:all] ngrok will request a public URL for local port ${PORT}`);
      console.log('[dev:all] PUBLIC_BASE_URL is not an ngrok domain, so Discord redirect URLs may need manual updating.');
    }
  }, 1500);
} else {
  console.log('[dev:all] ngrok disabled by NGROK_ENABLED=false.');
}

startAll.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[dev:all] start:all exited with code ${code ?? 0}`);
    shutdown(code ?? 0);
  }
});
