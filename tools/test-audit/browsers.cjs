'use strict';
// Fixed browser tooling owned by the independent supervisor. Guarded tests
// connect over loopback; they never receive a subprocess exception.
if (process.env.WINLEW_TEST_ISOLATED === '1') throw new Error('Supervisor-only browser tooling');
const path = require('node:path');
const fs = require('node:fs');
const { chromium, firefox, webkit } = require('playwright');
module.exports = async function browsers(reportDir) {
  const directory = path.join(reportDir, 'browser-runtime');
  fs.mkdirSync(directory);
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'USERPROFILE', 'LOCALAPPDATA']) if (process.env[key]) env[key] = process.env[key];
  Object.assign(env, { TEMP: directory, TMP: directory, TMPDIR: directory });
  const servers = [], entries = [];
  const configurations = [
    ['chrome', chromium, { channel: 'chrome' }], ['edge', chromium, { channel: 'msedge' }],
    ['firefox', firefox, { firefoxUserPrefs: { 'app.update.enabled': false, 'toolkit.telemetry.enabled': false, 'network.prefetch-next': false } }],
    ['webkit', webkit, {}],
  ];
  for (const [name, type, options] of configurations) {
    try {
      const server = await type.launchServer({ ...options, headless: true, env, host: '127.0.0.1', timeout: 20000 });
      servers.push(server); entries.push({ name, type: type.name(), endpoint: server.wsEndpoint() });
    } catch (error) { entries.push({ name, unavailable: true, reason: error.name }); }
  }
  return { entries, close: async () => { for (const server of servers) await server.close(); } };
};
