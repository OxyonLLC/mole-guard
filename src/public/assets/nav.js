// Shared site nav behavior: two-level navigation (a short always-visible
// primary row + one full grouped menu, both desktop and mobile), plus
// active-link marking. Works with any page using the standard
// .nav > .navInner > .navLinks markup, with a .navToggle button
// (aria-controls pointing at the .navLinks id). See docs/site-navigation.md.
(function () {
  // ── Canonical route directory ─────────────────────────────────────────
  // Single source of truth for the full menu's grouping and for any
  // canonical destination a page's own hand-authored .navLinks doesn't
  // already include (e.g. Discord Bots' shorter local list still gets
  // Modules/Health/Governance in its full menu). Kept intentionally small —
  // this is a navigation directory, not the Modules registry; it never
  // duplicates status/progress data, only title+path+group. See
  // src/scripts/validate-nav-routes.js for the check that every internal
  // path here resolves to a real file.
  const NAV_PRIMARY_PATHS = ['/', '/mole-hub/', '/quiz/', '/faucet/'];

  const NAV_GROUPS = [
    {
      title: 'Play & Participate',
      items: [
        { label: 'The Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
        { label: 'Community Events', path: '/events/' },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: '📊 Dashboard', path: '/verify/profile.html' },
        { label: 'Verify Wallet', path: '/verify/' },
        { label: 'Governance', path: '/governance/' },
        { label: 'Submit a Proposal', path: '/governance/submit/' },
      ],
    },
    {
      title: 'Transparency',
      items: [
        { label: 'Transparency Center', path: '/transparency/' },
        { label: 'Burn Center', path: '/burn/' },
        { label: 'Whitepaper', path: '/whitepaper/' },
        { label: 'Sponsors & Partners', path: '/partners/' },
        { label: 'Health / Status', path: '/health/' },
      ],
    },
    {
      title: 'Explore',
      items: [
        { label: 'Modules & Roadmap', path: '/modules/' },
        { label: 'Discord Bots', path: '/discord-bots/' },
        { label: 'WinLEW Forge', path: '/winlew-forge/' },
      ],
    },
    {
      title: 'Policies',
      items: [
        { label: 'Terms of Service', path: '/discord-bots/terms.html' },
        { label: 'Privacy Policy', path: '/discord-bots/privacy.html' },
        { label: 'The Mole Guard Terms', path: '/discord-bots/terms-mole.html' },
        { label: 'The Mole Guard Privacy', path: '/discord-bots/privacy-mole.html' },
      ],
    },
  ];

  function setNavHeight() {
    const nav = document.querySelector('.nav');
    if (nav) document.documentElement.style.setProperty('--nav-h', `${Math.ceil(nav.getBoundingClientRect().height)}px`);
  }

  function closeMenu(toggle, links) {
    links.classList.remove('navOpen');
    toggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('navMenuLock');
  }

  function openMenu(toggle, links) {
    links.classList.add('navOpen');
    toggle.setAttribute('aria-expanded', 'true');
    document.body.classList.add('navMenuLock');
    const firstLink = links.querySelector('a');
    if (firstLink) firstLink.focus({ preventScroll: true });
  }

  // Normalizes every page's toggle button to the same "☰ Menu" markup,
  // regardless of whatever text that page originally hand-authored (plain
  // "☰", nothing, etc.) — the desktop label only shows via nav.css's
  // >860px rule, so mobile still gets just the compact icon.
  function labelToggle(toggle) {
    toggle.textContent = '';
    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '☰';
    const label = document.createElement('span');
    label.className = 'navToggleLabel';
    label.textContent = 'Menu';
    toggle.append(icon, label);
    if (!toggle.getAttribute('aria-label')) toggle.setAttribute('aria-label', 'Toggle navigation menu');
  }

  function wireToggle(toggle) {
    labelToggle(toggle);
    const targetId = toggle.getAttribute('aria-controls');
    const links = targetId ? document.getElementById(targetId) : toggle.parentElement?.querySelector('.navLinks');
    if (!links) return;

    toggle.addEventListener('click', (event) => {
      event.stopPropagation();
      if (links.classList.contains('navOpen')) closeMenu(toggle, links);
      else openMenu(toggle, links);
    });

    // Space/Enter already activate a <button> natively in every browser —
    // no extra keydown handler needed for activation. Escape below returns
    // focus to the trigger so keyboard users aren't dropped at the top of
    // the document.
    links.addEventListener('click', (event) => {
      if (event.target.closest('a')) closeMenu(toggle, links);
    });

    document.addEventListener('click', (event) => {
      if (!links.classList.contains('navOpen')) return;
      if (links.contains(event.target) || toggle.contains(event.target)) return;
      closeMenu(toggle, links);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (!links.classList.contains('navOpen')) return;
      closeMenu(toggle, links);
      toggle.focus({ preventScroll: true });
    });
  }

  function normalizePath(href) {
    try {
      return new URL(href, window.location.origin).pathname.replace(/\/index\.html$/, '/');
    } catch {
      return null;
    }
  }

  // Rebuilds a page's .navLinks into the canonical grouped full menu and
  // extracts a short always-visible primary row from NAV_PRIMARY_PATHS —
  // progressive enhancement over whatever pills the page already hand-
  // authored, so no page needs to duplicate the full route list itself
  // (see docs/site-navigation.md). Explicitly skipped for arcade-style
  // pages (Mole Hub, Quiz — marked by the .arcadeLinks class alongside
  // .navLinks): their own hand-curated link list (How to Play, Rewards,
  // Leaderboards, etc.) has no canonical NAV_GROUPS equivalent, and the
  // task that introduced this shell explicitly calls for preserving Mole
  // Hub's distinct arcade personality rather than overwriting it.
  function buildTwoLevelNav(nav) {
    const navInner = nav.querySelector('.navInner');
    const links = nav.querySelector('.navLinks');
    if (!navInner || !links || links.classList.contains('arcadeLinks')) return;

    const here = window.location.pathname.replace(/\/index\.html$/, '/');

    // Primary row: short, always-visible-on-desktop set, built from the
    // canonical path list so it's identical (and correctly ordered) on
    // every page regardless of what that page's local pill list contains.
    const primary = document.createElement('div');
    primary.className = 'navPrimary';
    for (const path of NAV_PRIMARY_PATHS) {
      const a = document.createElement('a');
      a.className = 'pill';
      a.href = path;
      a.textContent = path === '/' ? 'Home' : NAV_GROUPS.flatMap((g) => g.items).find((i) => i.path === path)?.label || path;
      if (path === here) a.classList.add('active');
      primary.appendChild(a);
    }
    navInner.insertBefore(primary, links);

    // Full menu: every canonical destination, grouped — independent of
    // whatever the page's own markup originally listed in .navLinks.
    links.innerHTML = '';
    links.setAttribute('role', 'menu');
    for (const group of NAV_GROUPS) {
      const section = document.createElement('div');
      section.className = 'navGroup';
      const heading = document.createElement('div');
      heading.className = 'navGroupTitle';
      heading.textContent = group.title;
      section.appendChild(heading);
      for (const item of group.items) {
        const a = document.createElement('a');
        a.className = 'pill';
        a.href = item.path;
        a.textContent = item.label;
        a.setAttribute('role', 'menuitem');
        if (normalizePath(item.path) === here) a.classList.add('active');
        section.appendChild(a);
      }
      links.appendChild(section);
    }

    // Move the panel to be a direct child of <body>, escaping .nav as a
    // CSS containing-block ancestor. Every page's own .nav rule sets
    // backdrop-filter (some also use filter/transform elsewhere) — any of
    // those create a new containing block for position:fixed descendants
    // per spec, which was silently clipping this panel to .nav's own
    // (much smaller) box instead of the viewport, cutting off the right-
    // hand columns of the grouped menu. Body has no such property.
    // .navFullMenuPanel gives nav.css's selectors enough specificity to
    // safely override a page's own unscoped ".navLinks{...}" rule now that
    // the ".nav .navLinks" ancestor-combinator trick no longer applies.
    links.classList.add('navFullMenuPanel');
    document.body.appendChild(links);
  }

  function markActiveLinks() {
    const here = window.location.pathname.replace(/\/index\.html$/, '/');
    document.querySelectorAll('.navPrimary a[href], .navLinks a[href], .arcadeLinks a[href]').forEach((link) => {
      const linkPath = normalizePath(link.getAttribute('href'));
      if (linkPath && linkPath === here) link.classList.add('active');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav').forEach(buildTwoLevelNav);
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
