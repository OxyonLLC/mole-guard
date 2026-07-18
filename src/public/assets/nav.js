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

  // ── Per-page brand identity (avatar + tagline + tailored primary row) ──
  // Version 2.5 navigation refinement: a handful of section-hub pages get
  // their OWN short primary row (instead of the universal Home/Mole Hub/
  // Quiz/Faucet row) plus a themed avatar + tagline in the brand mark, so
  // each section reads as its own product. Pages not listed here keep the
  // exact current behavior (plain "$WinLEW" brand, universal primary row) —
  // this is additive, not a redesign of every page. Grouped by theme so
  // related pages share one avatar, mirroring how Mole Hub/Quiz/Faucet
  // already share their own "earn WinLEW" identity outside this map.
  const NAV_PAGE_IDENTITY = {
    '/': {
      avatar: '🪙', tagline: 'MEMEFI • PROOF OF VALUE',
      // Deliberately identical to the universal NAV_PRIMARY_PATHS row —
      // Home already has a working canonical primary row + full Menu, the
      // only thing missing was the avatar/tagline brand treatment every
      // other page has. See applyBrandIdentity().
      primary: [
        { label: 'Home', path: '/' },
        { label: 'The Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
      ],
    },
    '/modules/': {
      avatar: '⛏️', tagline: 'MODULES · BUILD · GROW',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Modules', path: '/modules/' },
        { label: 'Roadmap', path: '/modules/#roadmap' },
        { label: 'Governance', path: '/governance/' },
        { label: 'About', path: '/modules/#about' },
      ],
    },
    '/burn/': {
      avatar: '🛡️', tagline: 'BURN · VERIFY · TRUST',
      accent: ['rgba(230,126,74,.55)', 'rgba(150,55,25,.85)', '#e6824a'],
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Burn', path: '/burn/' },
        { label: 'Transparency', path: '/transparency/' },
        { label: 'Timeline', path: '/burn/#timeline' },
        { label: 'About', path: '/burn/#about' },
      ],
    },
    '/transparency/': {
      avatar: '🛡️', tagline: 'TRANSPARENCY · CHECK · TRUST',
      accent: ['rgba(90,205,185,.55)', 'rgba(30,110,100,.85)', '#4ecdb9'],
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Transparency', path: '/transparency/' },
        { label: 'Burn', path: '/burn/' },
        { label: 'Governance', path: '/governance/' },
        { label: 'About', path: '/transparency/#about' },
      ],
    },
    '/whitepaper/': {
      avatar: '🛡️', tagline: 'WHITEPAPER · READ · UNDERSTAND',
      accent: ['rgba(180,190,205,.55)', 'rgba(95,102,118,.85)', '#b8c2d4'],
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Whitepaper', path: '/whitepaper/' },
        { label: 'Transparency', path: '/transparency/' },
        { label: 'Governance', path: '/governance/' },
        { label: 'About', path: '/whitepaper/#why' },
      ],
    },
    '/governance/': {
      avatar: '🤝', tagline: 'GOVERNANCE · VOTE · SHAPE',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Governance', path: '/governance/' },
        { label: 'Proposals', path: '/governance/#proposals' },
        { label: 'Vote', path: '/governance/#eligibility' },
        { label: 'About', path: '/governance/#about' },
      ],
    },
    '/partners/': {
      avatar: '🤝', tagline: 'PARTNERS · SUPPORT · EMPOWER',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Partners', path: '/partners/' },
        { label: 'Events', path: '/events/' },
        { label: 'Transparency', path: '/transparency/' },
        { label: 'About', path: '/partners/#about' },
      ],
    },
    '/discord-bots/': {
      avatar: '🤝', tagline: 'BOTS · CONNECT · PLAY',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Discord Bots', path: '/discord-bots/' },
        { label: 'Governance', path: '/governance/' },
        { label: 'Partners', path: '/partners/' },
        { label: 'About', path: '/discord-bots/#about' },
      ],
    },
    '/events/': {
      avatar: '🪙', tagline: 'EVENTS · JOIN · EARN',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Events', path: '/events/' },
        { label: 'Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'About', path: '/events/#about' },
      ],
    },
    '/health/': {
      avatar: '🩺', tagline: 'HEALTH · CHECK · CONFIRM',
      accent: ['rgba(95,220,150,.55)', 'rgba(30,120,80,.85)', '#55f0a5'],
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Health', path: '/health/' },
        { label: 'Transparency', path: '/transparency/' },
        { label: 'Verify', path: '/verify/' },
        { label: 'About', path: '/health/#about' },
      ],
    },
    '/leaderboards/': {
      avatar: '🏆', tagline: 'RANKED · EARNED · PROVEN',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Leaderboards', path: '/leaderboards/' },
        { label: 'Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
      ],
    },
    '/verify/': {
      avatar: '🔗', tagline: 'VERIFY · LINK · TRUST',
      accent: ['rgba(95,175,230,.55)', 'rgba(35,95,150,.85)', '#5fb8e6'],
      primary: [
        { label: 'Home', path: '/' },
        { label: 'The Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
        { label: 'About', path: '/#what' },
      ],
    },
    '/verify/profile.html': {
      avatar: '📊', tagline: 'DASHBOARD · TRACK · GROW',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'The Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
      ],
    },
    '/winlew-forge/': {
      avatar: '⚒️', tagline: 'FORGE · BUILD · CREATE',
      primary: [
        { label: 'Home', path: '/' },
        { label: 'Forge', path: '/winlew-forge/' },
        { label: 'Modules', path: '/modules/' },
        { label: 'Discord Bots', path: '/discord-bots/' },
        { label: 'About', path: '/#what' },
      ],
    },
  };

  const NAV_GROUPS = [
    {
      title: 'Play & Participate',
      items: [
        { label: 'The Mole Hub', path: '/mole-hub/' },
        { label: 'Quiz', path: '/quiz/' },
        { label: 'Faucet', path: '/faucet/' },
        { label: 'Leaderboards', path: '/leaderboards/' },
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
      // 2026-07-17: was missing 8 of the 12 real policy pages that exist
      // under discord-bots/ (only the generic pair + Mole Guard's were
      // listed) — every bot's Terms/Privacy is already linked from its own
      // card on /discord-bots/index.html; this menu just hadn't caught up.
      title: 'Policies',
      items: [
        { label: 'Terms of Service', path: '/discord-bots/terms.html' },
        { label: 'Privacy Policy', path: '/discord-bots/privacy.html' },
        { label: 'The Mole Guard Terms', path: '/discord-bots/terms-mole.html' },
        { label: 'The Mole Guard Privacy', path: '/discord-bots/privacy-mole.html' },
        { label: 'WinLEW Utility Bot Terms', path: '/discord-bots/terms-utility.html' },
        { label: 'WinLEW Utility Bot Privacy', path: '/discord-bots/privacy-utility.html' },
        { label: 'WinLEW Watch Dog Terms', path: '/discord-bots/terms-watchdog.html' },
        { label: 'WinLEW Watch Dog Privacy', path: '/discord-bots/privacy-watchdog.html' },
        { label: 'GeoHackers Terms', path: '/discord-bots/terms-geohackers.html' },
        { label: 'GeoHackers Privacy', path: '/discord-bots/privacy-geohackers.html' },
        { label: 'GeoAgora Terms', path: '/discord-bots/terms-geoagora.html' },
        { label: 'GeoAgora Privacy', path: '/discord-bots/privacy-geoagora.html' },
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

  function wireToggle(toggle, explicitLinks) {
    labelToggle(toggle);
    const targetId = toggle.getAttribute('aria-controls');
    const links = explicitLinks || (targetId ? document.getElementById(targetId) : toggle.parentElement?.querySelector('.navLinks'));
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

  // Builds the canonical grouped full-menu panel (every destination in
  // NAV_GROUPS) as a fresh element, independent of whatever a page's own
  // .navLinks markup contained — shared by both the rebuilt-primary-row
  // pages and the arcade pages below, so the directory is byte-identical
  // (and actually functional) everywhere. Moved to be a direct child of
  // <body> for the same reason documented lower down: escaping .nav as a
  // CSS containing-block ancestor for position:fixed.
  function buildGroupedPanel(here, id) {
    const panel = document.createElement('div');
    panel.className = 'navLinks navFullMenuPanel';
    panel.setAttribute('role', 'menu');
    if (id) panel.id = id;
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
      panel.appendChild(section);
    }
    document.body.appendChild(panel);
    return panel;
  }

  // Augments a page's existing "$WinLEW"-style navBrand link with a themed
  // avatar circle + tagline, without altering the page's own wordmark text
  // or href. Additive DOM wrap, not a markup rewrite — pages not in
  // NAV_PAGE_IDENTITY never call this and keep their brand mark exactly as
  // authored.
  function applyBrandIdentity(navInner, identity) {
    const brand = navInner.querySelector('.navBrand');
    if (!brand || brand.querySelector('.navAvatar')) return;

    const avatar = document.createElement('span');
    avatar.className = 'navAvatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = identity.avatar;
    // Per-page accent (2026-07-18 Color System pass) — a [c1, c2, taglineColor]
    // triple for nav.css's --avatar-c1/--avatar-c2/--tagline-c custom
    // properties. Pages without an `accent` keep nav.css's own defaults
    // (the original uniform amber, on both the avatar and the tagline).
    if (identity.accent) {
      avatar.style.setProperty('--avatar-c1', identity.accent[0]);
      avatar.style.setProperty('--avatar-c2', identity.accent[1]);
    }

    const stack = document.createElement('span');
    stack.className = 'navBrandStack';
    const wordmark = document.createElement('span');
    wordmark.className = 'navBrandWord';
    wordmark.textContent = brand.textContent;
    const tagline = document.createElement('span');
    tagline.className = 'navTagline';
    tagline.textContent = identity.tagline;
    if (identity.accent && identity.accent[2]) tagline.style.setProperty('--tagline-c', identity.accent[2]);
    stack.append(wordmark, tagline);

    brand.textContent = '';
    brand.classList.add('navBrandWithAvatar');
    brand.append(avatar, stack);
  }

  // Falls back to a parent section's identity for pages nested under it
  // that have no exact entry of their own (e.g. /governance/submit/,
  // /modules/core-infrastructure.html, every /discord-bots/*.html policy
  // page) — so a whole section's sub-pages inherit its avatar/tagline/
  // accent/primary-row automatically, without listing each one here.
  // Never matches '/' as a prefix (every path "starts with" that) — only
  // directory-style keys actually meant to be a section root.
  function findParentIdentity(here) {
    let best = null;
    for (const key of Object.keys(NAV_PAGE_IDENTITY)) {
      if (key === '/' || !key.endsWith('/')) continue;
      if (here === key || !here.startsWith(key)) continue;
      if (!best || key.length > best.length) best = key;
    }
    return best ? NAV_PAGE_IDENTITY[best] : null;
  }

  function buildTwoLevelNav(nav) {
    const navInner = nav.querySelector('.navInner');
    const links = nav.querySelector('.navLinks');
    if (!navInner || !links) return;

    const here = window.location.pathname.replace(/\/index\.html$/, '/');

    // Arcade pages (Mole Hub, Quiz, Faucet — marked by .arcadeLinks) keep
    // their own hand-curated link row exactly as-authored (How to Play,
    // Rewards, Leaderboards, etc. have no canonical NAV_GROUPS equivalent,
    // and preserving Mole Hub's distinct arcade personality is intentional
    // — see docs/site-navigation.md). But the Menu trigger next to that row
    // still needs to open the SAME complete site directory every other page
    // gets — previously it was left wired to the arcade row itself (already
    // always visible, never actually hidden behind the trigger at desktop
    // width, and pushing the header taller in place at mobile width instead
    // of floating), which read as either a dead button or a layout jump.
    if (links.classList.contains('arcadeLinks')) {
      // A fresh id, not the arcade row's own id (still present, unchanged,
      // on that row) — two elements can't share one id, and aria-controls
      // must point at whatever the toggle actually opens.
      const panel = buildGroupedPanel(here, 'navFullMenuPanel');
      const toggle = nav.querySelector('.navToggle');
      if (toggle) {
        toggle.setAttribute('aria-controls', panel.id);
        wireToggle(toggle, panel);
        toggle.dataset.navWired = '1';
      }
      return;
    }

    const identity = NAV_PAGE_IDENTITY[here] || findParentIdentity(here);

    // Primary row: short, always-visible-on-desktop set. Pages with their
    // own NAV_PAGE_IDENTITY entry get a tailored row (their own section
    // plus 2-3 related destinations) so that section reads as its own
    // product; every other page gets the universal canonical-path row, so
    // it's identical (and correctly ordered) regardless of that page's
    // local pill list.
    const primary = document.createElement('div');
    primary.className = 'navPrimary';
    if (identity) {
      for (const item of identity.primary) {
        const a = document.createElement('a');
        a.className = 'pill';
        a.href = item.path;
        a.textContent = item.label;
        if (item.path === here) a.classList.add('active');
        primary.appendChild(a);
      }
      applyBrandIdentity(navInner, identity);
    } else {
      for (const path of NAV_PRIMARY_PATHS) {
        const a = document.createElement('a');
        a.className = 'pill';
        a.href = path;
        a.textContent = path === '/' ? 'Home' : NAV_GROUPS.flatMap((g) => g.items).find((i) => i.path === path)?.label || path;
        if (path === here) a.classList.add('active');
        primary.appendChild(a);
      }
    }
    navInner.insertBefore(primary, links);

    // Full menu: every canonical destination, grouped — built fresh (see
    // buildGroupedPanel above) rather than repurposing the page's own
    // .navLinks in place, then that original element is discarded. The new
    // panel keeps the original element's id so the toggle's aria-controls
    // still resolves it, and is a direct child of <body> — escaping .nav as
    // a CSS containing-block ancestor. Every page's own .nav rule sets
    // backdrop-filter (some also use filter/transform elsewhere) — any of
    // those create a new containing block for position:fixed descendants
    // per spec, which was silently clipping this panel to .nav's own
    // (much smaller) box instead of the viewport, cutting off the right-
    // hand columns of the grouped menu. Body has no such property.
    const panel = buildGroupedPanel(here, links.id || undefined);
    links.remove();

    const toggle = nav.querySelector('.navToggle');
    if (toggle) {
      wireToggle(toggle, panel);
      toggle.dataset.navWired = '1';
    }
  }

  function markActiveLinks() {
    const here = window.location.pathname.replace(/\/index\.html$/, '/');
    document.querySelectorAll('.navPrimary a[href], .navLinks a[href], .arcadeLinks a[href]').forEach((link) => {
      const href = link.getAttribute('href') || '';
      // An in-page anchor (e.g. /modules/#roadmap) targets a section of the
      // current page, not a distinct destination — never treat it as "the"
      // active top-level link, or every tailored-primary-row anchor would
      // light up alongside (or instead of) the page's own identity link.
      if (href.includes('#')) return;
      const linkPath = normalizePath(href);
      if (linkPath && linkPath === here) link.classList.add('active');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.nav').forEach(buildTwoLevelNav);
    setNavHeight();
    // buildTwoLevelNav() already wires every toggle it touches (both the
    // rebuilt-primary-row path and the arcade path) — this pass only
    // catches any .navToggle it didn't reach for some reason, so a toggle
    // is never double-wired to two different click handlers/targets.
    document.querySelectorAll('.navToggle').forEach((toggle) => {
      if (!toggle.dataset.navWired) wireToggle(toggle);
    });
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
