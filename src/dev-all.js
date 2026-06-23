import { spawn } from 'child_process';

function spawnProc(label, command, args) {
  const child = spawn(command, args, { stdio: 'inherit', shell: false });

  child.on('exit', (code, signal) => {
    const sig = signal ? ` (signal ${signal})` : '';
    console.warn(`[dev-all] ${label} exited with code ${code}${sig}`);
  });

  child.on('error', (err) => {
    console.error(`[dev-all] ${label} failed to start:`, err.message || err);
    if (label === 'ngrok') {
      console.error('[dev-all] Install ngrok or add it to PATH, then rerun `npm run dev:all`.');
    }
  });

  return child;
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const ngrokCmd = process.platform === 'win32' ? 'ngrok.exe' : 'ngrok';

const procs = [
  spawnProc('services', npmCmd, ['run', 'start:all']),
  spawnProc('ngrok', ngrokCmd, ['http', '8787']),
];

function shutdown(signal) {
  for (const child of procs) {
    if (!child.killed) child.kill(signal);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
