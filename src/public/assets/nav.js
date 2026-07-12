// Shared site nav behavior: hamburger toggle + active-link marking.
// Works with any page using the standard .nav > .navInner > .navLinks markup,
// with a .navToggle button (aria-controls pointing at the .navLinks id).
(function () {
  function setNavHeight() {
    const nav = document.querySelector('.nav');
    if (nav) document.documentElement.style.setProperty('--nav-h', `${Math.ceil(nav.getBoundingClientRect().height)}px`);
  }

  function closeMenu(toggle, links) {
    links.classList.remove('navOpen');
    toggle.setAttribute('aria-expanded', 'false');
  }

  function openMenu(toggle, links) {
    links.classList.add('navOpen');
    toggle.setAttribute('aria-expanded', 'true');
  }

  function wireToggle(toggle) {
    const targetId = toggle.getAttribute('aria-controls');
    const links = targetId ? document.getElementById(targetId) : toggle.parentElement?.querySelector('.navLinks');
    if (!links) return;

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      if (links.classList.contains('navOpen')) closeMenu(toggle, links);
      else openMenu(toggle, links);
    });

    links.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeMenu(toggle, links);
    });

    document.addEventListener('click', (event) => {
      if (!links.classList.contains('navOpen')) return;
      if (links.contains(event.target) || toggle.contains(event.target)) return;
      closeMenu(toggle, links);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu(toggle, links);
    });
  }

  function markActiveLinks() {
    const here = window.location.pathname.replace(/\/index\.html$/, '/');
    document.querySelectorAll('.navLinks a[href], .arcadeLinks a[href]').forEach((link) => {
      let linkPath;
      try {
        linkPath = new URL(link.getAttribute('href'), window.location.origin).pathname.replace(/\/index\.html$/, '/');
      } catch {
        return;
      }
      if (linkPath && linkPath === here) link.classList.add('active');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setNavHeight();
    document.querySelectorAll('.navToggle').forEach(wireToggle);
    markActiveLinks();
  });

  window.addEventListener('resize', setNavHeight);
})();

// ── WinLEW mobile app native bridge (Version 2.4 Mobile Beta) ───────────────
// This site has no build step, so the mobile/ Capacitor wrapper loads these
// exact pages remotely (capacitor.config.json's server.url) rather than
// bundling a separate copy — there is no second frontend to keep in sync.
// Capacitor auto-injects `window.Capacitor` into any page it renders,
// including this remote one, so no bundler/import is needed here. Every
// line below is a no-op on a normal desktop/mobile browser visit, since
// window.Capacitor only exists inside the native wrapper. See
// docs/mobile-beta.md.
(function () {
  function nativeReady() {
    return typeof window.Capacitor !== 'undefined'
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform();
  }

  function plugin(name) {
    return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name];
  }

  function setupStatusBar() {
    const StatusBar = plugin('StatusBar');
    if (!StatusBar) return;
    // Content draws edge-to-edge; CSS safe-area padding (nav.css) keeps it
    // clear of the notch/status bar instead of the OS pushing the WebView
    // down — the more robust approach across Android's forced edge-to-edge
    // rollout and iOS notch/Dynamic Island devices alike.
    StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    StatusBar.setStyle({ style: 'DARK' }).catch(() => {}); // light icons/text — WinLEW is a dark theme
  }

  function hideSplash() {
    const SplashScreen = plugin('SplashScreen');
    if (SplashScreen) SplashScreen.hide().catch(() => {});
  }

  // Android back button: close an open nav menu first, then fall back to
  // normal history navigation, then exit only when there's nowhere left to
  // go — never a silent no-op and never an unexpected app-exit mid-flow.
  function setupBackButton() {
    const App = plugin('App');
    if (!App) return;
    App.addListener('backButton', ({ canGoBack }) => {
      const openMenu = document.querySelector('.navLinks.navOpen');
      if (openMenu) {
        openMenu.classList.remove('navOpen');
        document.querySelector('.navToggle[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (canGoBack) window.history.back();
      else App.exitApp();
    });
  }

  // A deep link back into the app (custom scheme co.winlew.app://...,
  // registered automatically by `npx cap add android`/`add ios`). Nothing in
  // this beta triggers this scheme yet — wallet connect on native opens the
  // system browser instead (see setupExternalLinks below and the "Known
  // limitations" section of docs/mobile-beta.md) — but the listener is real
  // and wired so a future callback (e.g. `co.winlew.app://auth-callback?
  // session=...&app=...`) has somewhere safe to land without a second
  // release.
  function setupDeepLinkReturn() {
    const App = plugin('App');
    if (!App) return;
    App.addListener('appUrlOpen', (data) => {
      try {
        const url = new URL(data.url);
        console.log('[native] appUrlOpen', url.pathname, url.search);
      } catch (e) {
        console.warn('[native] appUrlOpen: unparseable url', data && data.url);
      }
    });
  }

  // Every link that leaves winlew.co (Discord, X, Solscan, DexScreener,
  // wallet deep links like phantom.app/solflare.com universal links, etc.)
  // opens in the system browser/Custom Tab instead of navigating the native
  // WebView away from the app — this is what lets Android/iOS resolve a
  // wallet's universal link into its actual app when one is installed, and
  // is the explicit "open in an external browser" fallback for anything
  // that can't run inside the wrapper.
  function setupExternalLinks() {
    const Browser = plugin('Browser');
    if (!Browser) return;
    document.addEventListener('click', (event) => {
      const a = event.target.closest && event.target.closest('a[href]');
      if (!a) return;
      let url;
      try { url = new URL(a.getAttribute('href'), window.location.href); } catch { return; }
      if (url.origin === window.location.origin) return; // in-app navigation — leave alone
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return; // let the OS handle custom schemes itself
      event.preventDefault();
      Browser.open({ url: url.href }).catch(() => { window.open(url.href, '_blank'); });
    });
  }

  // Standard browser online/offline events work fine inside a Capacitor
  // WebView — no extra plugin needed. A dismissible-on-reconnect banner
  // beats a silent failed fetch when a page's own app.js can't reach the
  // API (matches the "no network" state the modules and rewards code
  // already fail toward, now made visible instead of only logged).
  function setupOfflineBanner() {
    const banner = document.createElement('div');
    banner.className = 'nativeOfflineBanner hidden';
    banner.textContent = "You're offline — some WinLEW features need a connection.";
    document.addEventListener('DOMContentLoaded', () => document.body.appendChild(banner));
    const update = () => banner.classList.toggle('hidden', navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
  }

  // App-lifecycle resume hook: a generic DOM event any page's own app.js
  // MAY opt into (e.g. re-fetch balances after the app was backgrounded for
  // a while) — not wired into every page this beta, documented as an
  // extension point in docs/mobile-beta.md rather than force-adding refresh
  // logic to pages that don't need it.
  function setupResumeHook() {
    const App = plugin('App');
    if (!App) return;
    App.addListener('resume', () => document.dispatchEvent(new CustomEvent('winlew:native-resume')));
  }

  if (nativeReady()) {
    document.documentElement.classList.add('is-native-app');
    setupStatusBar();
    setupBackButton();
    setupDeepLinkReturn();
    setupExternalLinks();
    setupResumeHook();
    document.addEventListener('DOMContentLoaded', hideSplash);
  }
  // Offline banner is useful even in a plain mobile browser tab, not just
  // the native wrapper, so it isn't gated behind nativeReady().
  setupOfflineBanner();
})();
