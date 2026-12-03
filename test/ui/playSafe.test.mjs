// Google Play suspended WinLEW 1.0.1 (2026-12-02) under the Device and Network
// Abuse policy for pointing users at apps outside Play. These tests pin the
// three layers that keep sideload paths out of the Play app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const PLAY_UA = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36 WinLEWPlay/1';
const BROWSER_UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';
const WALLET_PLAY = 'https://play.google.com/store/apps/details?id=io.oxyon.wallet';
const script = fs.readFileSync('src/public/assets/play-safe.js', 'utf8');

function fakeLink(href) {
  const attrs = { href };
  return {
    hidden: false,
    getAttribute: (k) => attrs[k] ?? null,
    setAttribute: (k, v) => { attrs[k] = v; },
    matches: (sel) => sel === 'a[href]',
    closest() { return this; },
    get href() { return attrs.href; },
  };
}

function run(ua, hrefs) {
  const links = hrefs.map(fakeLink);
  const listeners = {};
  const rootClasses = new Set();
  const documentElement = { classList: { add: (c) => rootClasses.add(c) }, appendChild() {} };
  const document = {
    readyState: 'complete',
    documentElement,
    head: { appendChild() {} },
    createElement: () => ({}),
    querySelectorAll: () => links,
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  const window = {};
  vm.runInNewContext(script, {
    window, document, navigator: { userAgent: ua }, URL,
    location: { href: 'https://winlew.co/app/' },
  });
  return { links, listeners, rootClasses };
}

test('Play app: APK links and download pages are hidden, wallet goes to its Play listing', () => {
  const { links, rootClasses } = run(PLAY_UA, [
    '/jdid93hf8dh/',
    '/jdid93hf8dh/app-release.apk',
    'https://oxyon.io/downloads/oxyon-wallet-1.3.0.apk',
    'https://winlew.co/downloads/oxy-preview.apk?x=1',
    'https://oxyon.io/wallet/android/',
    '/xl1/arcade/',
    'https://oxyon.io/',
  ]);
  assert.ok(rootClasses.has('winlew-play'));
  assert.deepEqual(links.map((l) => l.hidden), [true, true, true, true, false, false, false]);
  assert.equal(links[4].getAttribute('href'), WALLET_PLAY);
  assert.equal(links[6].getAttribute('href'), 'https://oxyon.io/');
});

test('Play app: a tap on a sideload link added later is refused', () => {
  const { listeners } = run(PLAY_UA, []);
  const late = fakeLink('/jdid93hf8dh/app-release.apk');
  let prevented = false;
  listeners.click({ target: late, preventDefault() { prevented = true; }, stopImmediatePropagation() {} });
  assert.ok(prevented);
  assert.ok(late.hidden);
});

test('ordinary browsers are untouched (the beta download page stays public)', () => {
  const { links, rootClasses, listeners } = run(BROWSER_UA, ['/jdid93hf8dh/', 'https://oxyon.io/wallet/android/']);
  assert.equal(rootClasses.size, 0);
  assert.equal(listeners.click, undefined);
  assert.deepEqual(links.map((l) => [l.hidden, l.getAttribute('href')]), [[false, '/jdid93hf8dh/'], [false, 'https://oxyon.io/wallet/android/']]);
});

test('pages the Play app opens load the guard and mark sideload text', () => {
  for (const page of ['app/index.html', 'app/start/index.html', 'xl1/arcade/index.html']) {
    assert.match(fs.readFileSync(`src/public/${page}`, 'utf8'), /<script src="\/assets\/play-safe\.js"><\/script>/, page);
  }
  assert.match(fs.readFileSync('src/public/assets/nav.js', 'utf8'), /\/assets\/play-safe\.js/);
  const app = fs.readFileSync('src/public/app/index.html', 'utf8');
  assert.match(app, /<span data-sideload> · <a class="link" href="\/jdid93hf8dh\/">/);
  assert.match(app, /<section id="updateBar" class="hidden" data-sideload>/);
  const arcade = fs.readFileSync('src/public/xl1/arcade/index.html', 'utf8');
  assert.ok(arcade.includes(`href="${WALLET_PLAY}"`));
  assert.match(arcade, /data-sideload>No Google Play\?/);
});

test('server backstops send Play-app APK requests back to /app/', () => {
  const htaccess = fs.readFileSync('src/public/.htaccess', 'utf8');
  assert.match(htaccess, /RewriteCond %\{HTTP_USER_AGENT\} WinLEWPlay\/ \[NC\]\nRewriteRule \(\^jdid93hf8dh\(\/\|\$\)\|\\\.\(apk\|xapk\|apks\)\$\) https:\/\/winlew\.co\/app\/ \[R=302,L,NC\]/);
  const web = fs.readFileSync('src/mole/web.js', 'utf8');
  assert.ok(web.indexOf('WinLEWPlay') > 0 && web.indexOf('WinLEWPlay') < web.indexOf('express.static('));
});

test('native app: Play user-agent marker, version 1.0.2, WebView guard wired', () => {
  const config = JSON.parse(fs.readFileSync('mobile/capacitor.config.json', 'utf8'));
  assert.equal(config.android.appendUserAgent, 'WinLEWPlay/1');
  assert.equal(JSON.parse(fs.readFileSync('mobile/package.json', 'utf8')).version, '1.0.2');
  const dir = 'mobile/android/app/src/main/java/co/winlew/app/';
  const main = fs.readFileSync(dir + 'MainActivity.java', 'utf8');
  assert.match(main, /bridge\.setWebViewClient\(new PlaySafeWebViewClient\(bridge\)\)/);
  assert.match(main, /setDownloadListener/);
  const guard = fs.readFileSync(dir + 'PlaySafeWebViewClient.java', 'utf8');
  assert.match(guard, /OXYON_WALLET_PACKAGE = "io\.oxyon\.wallet"/);
  const manifest = fs.readFileSync('mobile/android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.doesNotMatch(manifest, /REQUEST_INSTALL_PACKAGES/);
});
