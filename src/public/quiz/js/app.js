// WinLEW Quiz dashboard — read-only. Pulls the Discord quiz's data via the mole
// web API and renders leaderboards, the cycle countdown, and (when logged in)
// your standings. Shares the session keys + wallet-connect flow with the Gaming
// Hub, so a login on either page carries over.

// ── API base (mirrors mole-hub/js/app.js) ───────────────────────────────────
// On the winlew.co shared-hosting domain there is no direct route to the
// Node backend at /api/* — only /verify/api-proxy.php (which forwards to the
// active ngrok tunnel) is reachable. Calling fetch('/api/...') directly
// worked in local/Docker testing (Node serves /api itself there) but 404s in
// production. Every request below goes through hubApiFetch() instead.
const HUB_API_BASE = (() => {
  const onSharedHost = /^(?:www\.)?winlew\.co$/i.test(window.location.hostname || '');
  const configured = window.WINLEW_API_BASE
    || document.documentElement.getAttribute('data-api-base')
    || (onSharedHost ? '/verify/api-proxy.php' : '');
  if (!window.WINLEW_API_BASE && !onSharedHost) return '';
  return String(configured).replace(/\/$/, '');
})();

function hubApiUrl(path) {
  const rawPath = String(path || '');
  if (!HUB_API_BASE) return rawPath;
  if (!/api-proxy\.php(?:$|\?)/i.test(HUB_API_BASE)) return `${HUB_API_BASE}${rawPath}`;

  const [pathnamePart, queryPart = ''] = rawPath.split('?');
  const cleanPath = pathnamePart.startsWith('/') ? pathnamePart : `/${pathnamePart}`;
  const url = new URL(HUB_API_BASE, window.location.origin);
  url.searchParams.set('path', cleanPath);
  const extra = new URLSearchParams(queryPart);
  for (const [key, value] of extra.entries()) url.searchParams.append(key, value);
  return url.toString();
}

function hubApiFetch(path, options) {
  return fetch(hubApiUrl(path), options);
}

const AuthKeys = { session: 'winlew.verify.session', app: 'winlew.verify.app' };
const HubWalletKey = 'winlew.hub.wallet';

function getAuth() {
  const url = new URL(window.location.href);
  // A fresh ?session=…&app=… (e.g. from a Discord verify link) wins and is stored.
  const s = url.searchParams.get('session');
  const a = url.searchParams.get('app');
  if (s) localStorage.setItem(AuthKeys.session, s);
  if (a) localStorage.setItem(AuthKeys.app, a);
  return {
    session: s || localStorage.getItem(AuthKeys.session) || '',
    app: a || localStorage.getItem(AuthKeys.app) || 'mole',
  };
}

const fmtInt = (n) => Number(n || 0).toLocaleString('en-US');
const fmtLew = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const myRanks = { cycle: null, alltime: null };
let currentScope = 'cycle';
let lastEntries = [];

async function getJson(path) {
  const res = await hubApiFetch(path);
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return res.json();
}

// ── Cycle countdown ────────────────────────────────────────────────────────
let cycleEndMs = 0;
function renderCountdown() {
  const el = document.getElementById('cycleCountdown');
  if (!el) return;
  if (!cycleEndMs) { el.textContent = 'No active cycle'; return; }
  const ms = Math.max(0, cycleEndMs - Date.now());
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  el.textContent = ms <= 0 ? 'Cycle closing…' : `${d}d ${h}h ${m}m ${s}s`;
}

async function loadCycle() {
  try {
    const data = await getJson('/api/quiz/cycle');
    const c = data.cycle || {};
    cycleEndMs = Number(c.endMs || 0);
    const range = document.getElementById('cycleRange');
    const rate = document.getElementById('cycleRate');
    if (range && c.startAt && c.endAt) {
      const fmt = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      range.textContent = `Cycle ${fmt(c.startAt)} → ${fmt(c.endAt)}`;
    }
    if (rate && data.payoutRate) rate.textContent = `Rate: ${fmtLew(data.payoutRate)} WinLEW / point`;
    renderCountdown();
  } catch (e) {
    const el = document.getElementById('cycleCountdown');
    if (el) el.textContent = '—';
    console.warn('[quiz] cycle load failed:', e);
  }
}

// ── Leaderboard ──────────────────────────────────────────────────────────────
function renderLeaderboard(scope, entries) {
  const head = document.getElementById('lbHead');
  const body = document.getElementById('lbBody');
  if (!head || !body) return;
  const cols = scope === 'alltime'
    ? ['#', 'Player', 'Lifetime', "Q's", 'Cycles']
    : ['#', 'Player', 'Cycle pts', 'Est. WinLEW', "Q's"];
  head.innerHTML = `<tr>${cols.map((c, i) => `<th class="${i >= 2 ? 'num' : ''}">${c}</th>`).join('')}</tr>`;

  if (!entries.length) {
    body.innerHTML = `<tr><td colspan="${cols.length}" class="muted">No players yet — be the first in Discord.</td></tr>`;
    return;
  }
  const myRank = myRanks[scope];
  body.innerHTML = entries.map((e) => {
    const you = myRank && e.rank === myRank ? ' class="you"' : '';
    const name = `<span class="lbName">${escapeHtml(e.name)}${e.masked ? '<span class="badge">·masked</span>' : ''}</span>`;
    const cells = scope === 'alltime'
      ? [e.rank, name, fmtInt(e.lifetimePoints), fmtInt(e.questions), fmtInt(e.cyclesPlayed)]
      : [e.rank, name, fmtInt(e.points), fmtLew(e.estimatedPayout), fmtInt(e.questions)];
    return `<tr${you}>${cells.map((c, i) => `<td class="${i === 0 ? 'lbRank' : ''}${i >= 2 ? ' num' : ''}">${c}</td>`).join('')}</tr>`;
  }).join('');
}

async function loadLeaderboard(scope) {
  currentScope = scope;
  try {
    const data = await getJson(`/api/quiz/leaderboard?scope=${encodeURIComponent(scope)}&limit=25`);
    lastEntries = data.entries || [];
    renderLeaderboard(scope, lastEntries);
  } catch (e) {
    console.warn('[quiz] leaderboard load failed:', e);
  }
}

// ── Web vs Discord (informational — separate from the payout leaderboard) ────
let currentPlatform = 'web';
const fmtPct = (n) => `${Math.round(Number(n || 0) * 100)}%`;
function fmtAgo(ms) {
  if (!ms) return 'never';
  const diff = Math.max(0, Date.now() - Number(ms));
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function renderPlatformLeaderboard(entries) {
  const head = document.getElementById('platformLbHead');
  const body = document.getElementById('platformLbBody');
  if (!head || !body) return;
  const cols = ['#', 'Player', 'Points', 'Correct', 'Accuracy', 'Streak', 'Best', 'Last active'];
  head.innerHTML = `<tr>${cols.map((c, i) => `<th class="${i >= 2 ? 'num' : ''}">${c}</th>`).join('')}</tr>`;

  if (!entries.length) {
    body.innerHTML = `<tr><td colspan="${cols.length}" class="muted">No players yet on this platform.</td></tr>`;
    return;
  }
  body.innerHTML = entries.map((e) => {
    const name = `<span class="lbName">${escapeHtml(e.name)}${e.masked ? '<span class="badge">·masked</span>' : ''}</span>`;
    const cells = [
      e.rank, name, fmtInt(e.points), `${fmtInt(e.correct)}/${fmtInt(e.total)}`,
      fmtPct(e.accuracy), fmtInt(e.currentStreak), fmtInt(e.bestStreak), fmtAgo(e.lastActiveTs),
    ];
    return `<tr>${cells.map((c, i) => `<td class="${i === 0 ? 'lbRank' : ''}${i >= 2 ? ' num' : ''}">${c}</td>`).join('')}</tr>`;
  }).join('');
}

async function loadPlatformLeaderboard(platform) {
  try {
    const data = await getJson(`/api/quiz/leaderboard/platform?platform=${encodeURIComponent(platform)}&limit=25`);
    renderPlatformLeaderboard(data.entries || []);
  } catch (e) {
    console.warn('[quiz] platform leaderboard load failed:', e);
  }
}

async function loadCompare() {
  try {
    const data = await getJson('/api/quiz/compare');
    const c = data.comparison || {};
    setText('cmpWebParticipants', fmtInt(c.web?.participants));
    setText('cmpDiscordParticipants', fmtInt(c.discord?.participants));
    setText('cmpWebAnswers', fmtInt(c.web?.totalAnswers));
    setText('cmpDiscordAnswers', fmtInt(c.discord?.totalAnswers));
    setText('cmpWebAccuracy', fmtPct(c.web?.correctRate));
    setText('cmpDiscordAccuracy', fmtPct(c.discord?.correctRate));
    setText('cmpWebPoints', fmtInt(c.web?.totalPoints));
    setText('cmpDiscordPoints', fmtInt(c.discord?.totalPoints));
    const note = document.getElementById('platformLeaderNote');
    if (note) {
      note.classList.remove('hidden');
      note.textContent = c.leader === 'tied'
        ? "It's currently tied between Web and Discord."
        : `${c.leader === 'web' ? 'Web' : 'Discord'} is currently ahead on total points.`;
    }
  } catch (e) {
    console.warn('[quiz] compare load failed:', e);
  }
}

function setPlatformView(platform) {
  currentPlatform = platform;
  const isCompare = platform === 'compare';
  document.getElementById('platformTableWrap')?.classList.toggle('hidden', isCompare);
  document.getElementById('platformCompareWrap')?.classList.toggle('hidden', !isCompare);
  document.getElementById('platformLeaderNote')?.classList.toggle('hidden', !isCompare);
  if (isCompare) loadCompare();
  else loadPlatformLeaderboard(platform);
}

// ── Your standings ───────────────────────────────────────────────────────────
async function loadMe() {
  const auth = getAuth();
  if (!auth.session) return;
  try {
    const res = await hubApiFetch(`/api/quiz/me?session=${encodeURIComponent(auth.session)}&app=${encodeURIComponent(auth.app)}`);
    if (!res.ok) return; // not logged in / expired — leave the card hidden
    const data = await res.json();
    const q = data.quiz || {};
    myRanks.cycle = data.ranks?.cycle || null;
    myRanks.alltime = data.ranks?.alltime || null;

    const cyclePoints = Number(q.currentCycle?.points || 0);
    setText('mePoints', fmtInt(cyclePoints));
    setText('meRank', myRanks.cycle ? `#${myRanks.cycle}` : '—');
    setText('mePayout', fmtLew(q.currentCycle?.estimatedPayout || 0));
    setText('meLifetime', fmtInt(q.lifetimePoints || 0));
    setText('navPointsAmount', fmtInt(cyclePoints));
    document.getElementById('meCard')?.classList.remove('hidden');
    setConnectedUi(localStorage.getItem(HubWalletKey) || 'connected');
    if (data.quizWeb) {
      setPlayRemaining(data.quizWeb.remainingToday, data.quizWeb.capPerDay);
      const playCard = document.getElementById('playCard');
      const isFirstReveal = playCard?.classList.contains('hidden');
      playCard?.classList.remove('hidden');
      // submitAnswer() calls loadMe() (unawaited) right after showPlay('result')
      // so the result screen updates its points/rank — but loadMe() used to
      // force showPlay('idle') every time, which raced with that and yanked
      // the result screen away before the player could see it (worse now that
      // tier-tile accuracy also updates here — that's the whole point of
      // seeing this screen). Only reset to idle on the card's first reveal.
      if (isFirstReveal) showPlay('idle');
    }
    renderTierGrid(data.tierStats);
    renderLeaderboard(currentScope, lastEntries); // re-highlight "you"
  } catch (e) {
    console.warn('[quiz] me load failed:', e);
  }
}

// ── Wallet connect (mirrors mole-hub/js/app.js) ─────────────────────────────
// The previous implementation only checked for an already-injected
// window.solana/window.geowallet provider, which dead-ended in a bare alert
// on any browser without a wallet extension (the default on mobile, since
// there's nothing to inject a provider into a plain browser tab). Ports
// mole-hub's proven picker + deep-link handoff instead of reinventing it —
// same fix already applied to the faucet page.
async function readHubApiJson(response, fallback = 'api_request_failed') {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(/^\s*</.test(text)
      ? 'The WinLEW API bridge returned a web page. Refresh the quiz page and try again.'
      : `${fallback}:invalid_response`);
  }
  return data;
}

function isMobileDevice() {
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iOS "Request Desktop Website" rewrites the UA to look like macOS Safari but
  // can't fake touch hardware — a real Mac reports 0 touch points, a disguised
  // iPhone/iPad still reports several.
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return false;
}

function buildPhantomBrowseUrl(url = window.location.href) {
  return `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`;
}
function buildSolflareBrowseUrl(url = window.location.href) {
  return `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(window.location.origin)}`;
}
function buildGeoWalletBrowseUrl(url = window.location.href) {
  // Custom scheme registered by the GeoWallet mobile app; opens the URL inside
  // GeoWallet's own in-app browser, which injects window.geowallet there.
  return `geowallet://browse?url=${encodeURIComponent(url)}`;
}
function openMobileWalletBrowser(key) {
  if (key === 'solflare') { window.location.href = buildSolflareBrowseUrl(); return; }
  if (key === 'geowallet') { window.location.href = buildGeoWalletBrowseUrl(); return; }
  window.location.href = buildPhantomBrowseUrl();
}
function closeMobileWalletPicker() {
  document.getElementById('mobileWalletPicker')?.remove();
  document.removeEventListener('click', closeMobileWalletPickerOnOutsideClick, true);
}
function closeMobileWalletPickerOnOutsideClick(event) {
  const menu = document.getElementById('mobileWalletPicker');
  if (menu && !menu.contains(event.target)) closeMobileWalletPicker();
}
function showMobileWalletPicker(anchorBtn) {
  closeMobileWalletPicker();
  const menu = document.createElement('div');
  menu.id = 'mobileWalletPicker';
  menu.className = 'walletPickerMenu';
  menu.innerHTML = `
    <button type="button" data-wallet="phantom">👻 Open in Phantom</button>
    <button type="button" data-wallet="solflare">☀️ Open in Solflare</button>
    <button type="button" data-wallet="geowallet">🌍 Open in GeoWallet</button>
  `;
  document.body.appendChild(menu);

  const rect = anchorBtn.getBoundingClientRect();
  menu.style.top = `${Math.round(rect.bottom + 8)}px`;
  menu.style.left = `${Math.round(Math.min(rect.left, window.innerWidth - menu.offsetWidth - 12))}px`;

  menu.querySelectorAll('button[data-wallet]').forEach((btn) => {
    btn.addEventListener('click', () => openMobileWalletBrowser(btn.dataset.wallet));
  });

  window.setTimeout(() => document.addEventListener('click', closeMobileWalletPickerOnOutsideClick, true), 0);
}

function getHubWalletProviders() {
  const candidates = [
    window.phantom && window.phantom.solana,
    window.solana,
    window.solflare,
    window.geowallet && window.geowallet.solana,
  ];
  return candidates.filter((provider, index) => (
    provider
    && typeof provider.connect === 'function'
    && typeof provider.signMessage === 'function'
    && candidates.indexOf(provider) === index
  ));
}

function walletProviderHelp() {
  const geo = window.geowallet;
  if (geo && !geo.solana) {
    return 'GeoWallet is installed, but this version does not include Solana website connections. Update GeoWallet to version 1.1.4 or newer, then reload this page.';
  }
  return 'No compatible Solana wallet was injected. If you are using Incognito, open chrome://extensions, choose GeoWallet, enable “Allow in Incognito,” then reload. You can also use Phantom or Solflare.';
}

function providerWalletAddress(provider, response) {
  return String(
    response?.publicKey?.toString?.()
    || provider?.publicKey?.toString?.()
    || response?.publicKey?.toBase58?.()
    || provider?.publicKey?.toBase58?.()
    || provider?.selectedAddress
    || provider?.accounts?.[0]
    || '',
  ).trim();
}

async function connectHubWalletProvider() {
  const providers = getHubWalletProviders();
  if (!providers.length) return null;
  let lastError = null;
  for (const provider of providers) {
    try {
      const existingWallet = providerWalletAddress(provider);
      const response = existingWallet ? null : await provider.connect({ onlyIfTrusted: false });
      const wallet = providerWalletAddress(provider, response);
      if (!wallet) throw new Error('No wallet address from provider');
      return { provider, wallet };
    } catch (error) {
      lastError = error;
      const unsupportedGeoConnect = /unsupported method:\s*sol_connect/i.test(String(error?.message || error));
      if (!unsupportedGeoConnect) throw error;
    }
  }
  throw lastError || new Error('No compatible Solana wallet found');
}

function setConnectedUi(label) {
  const btn = document.getElementById('navWalletConnect');
  if (!btn) return;
  const w = String(label || '');
  btn.textContent = w === 'connected' ? 'Connected ✓' : `◎ ${w.length > 10 ? `${w.slice(0, 4)}…${w.slice(-4)}` : w}`;
  btn.classList.add('active');
}

async function walletLogin(triggerBtn) {
  if (!getHubWalletProviders().length) {
    if (isMobileDevice()) {
      showMobileWalletPicker(triggerBtn || document.getElementById('navWalletConnect'));
      return;
    }
    alert(walletProviderHelp());
    return;
  }

  const btn = document.getElementById('navWalletConnect');
  const restore = btn ? btn.textContent : '';
  try {
    if (btn) { btn.disabled = true; btn.textContent = 'Connecting…'; }
    const connected = await connectHubWalletProvider();
    const provider = connected?.provider;
    const wallet = connected?.wallet || '';
    if (!provider || !wallet) throw new Error('No compatible Solana wallet found');

    const chRes = await hubApiFetch('/api/hub/wallet-login/challenge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet }),
    });
    const ch = await readHubApiJson(chRes, 'challenge_failed');
    if (!ch || !ch.message) throw new Error((ch && ch.error) || 'challenge_failed');

    const encoded = new TextEncoder().encode(ch.message);
    const signed = await provider.signMessage(encoded, 'utf8');
    const raw = signed && signed.signature;
    const sigBytes = raw instanceof Uint8Array ? raw : Uint8Array.from(raw || []);
    if (sigBytes.length !== 64) throw new Error(`unexpected_signature_length:${sigBytes.length}`);
    const signature = JSON.stringify(Array.from(sigBytes));

    const liRes = await hubApiFetch('/api/hub/wallet-login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet, signature, message: ch.message }),
    });
    const li = await readHubApiJson(liRes, 'wallet_login_failed');
    if (!li || !li.session) {
      if (li?.error === 'wallet_not_linked') { alert(li.message || "This wallet isn't linked to a Discord account yet. Verify it on Discord (/verify) first, then reconnect."); if (btn && restore) btn.textContent = restore; return; }
      throw new Error((li && li.error) || 'wallet_login_failed');
    }

    localStorage.setItem(AuthKeys.session, li.session);
    localStorage.setItem(AuthKeys.app, li.app || 'mole');
    localStorage.setItem(HubWalletKey, wallet);
    await loadMe();
  } catch (error) {
    console.warn('[quiz] wallet-login failed:', error);
    if (btn && restore) btn.textContent = restore;
    const message = /unsupported method:\s*sol_connect/i.test(String(error?.message || error))
      ? 'GeoWallet\'s Solana connector is not available in this browser. Open the page with Phantom or Solflare, then connect the wallet you verified on Discord.'
      : (error?.message || error);
    alert('Wallet connect failed: ' + message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── Web-play (per-user on-demand quiz) ───────────────────────────────────────
const play = { instanceId: null, expiresAt: 0, timer: null, capPerDay: 20, currentLevel: null };
const TIER_LABELS = { sponsor: 'Sponsor', hard: 'Hard', medium: 'Medium', easy: 'Easy' };

function showPlay(state) {
  document.getElementById('playIdle')?.classList.toggle('hidden', state !== 'idle');
  document.getElementById('playQuestion')?.classList.toggle('hidden', state === 'idle');
  document.getElementById('playResult')?.classList.toggle('hidden', state !== 'result');
}

// Renders each tile's own accuracy so a player can see where they're strong
// before picking a tier — informational only (tierStats never affects payout
// points; see src/quiz/platform-stats.js and db.js's recordTierAnswer).
function renderTierGrid(tierStats) {
  for (const tier of Object.keys(TIER_LABELS)) {
    const el = document.querySelector(`[data-tier-stat="${tier}"]`);
    if (!el) continue;
    const b = tierStats?.[tier];
    if (!b || !b.total) { el.textContent = 'Not played yet'; continue; }
    const pct = Math.round((b.correct / b.total) * 100);
    el.textContent = `${pct}% correct (${b.correct}/${b.total})`;
  }
}
function setPlayRemaining(n, cap) {
  if (cap) play.capPerDay = cap;
  setText('playRemaining', `${fmtInt(n)}/${fmtInt(play.capPerDay)} left today`);
  setText('playRemainingInline', fmtInt(n));
}
function clearPlayTimer() { if (play.timer) { clearInterval(play.timer); play.timer = null; } }

function startTimer(seconds) {
  clearPlayTimer();
  const fill = document.getElementById('qTimerFill');
  if (fill) {
    fill.classList.remove('warn');
    fill.style.transition = 'none'; fill.style.width = '100%';
    requestAnimationFrame(() => { fill.style.transition = `width ${seconds}s linear`; fill.style.width = '0%'; });
  }
  play.timer = setInterval(() => {
    const left = Math.max(0, Math.ceil((play.expiresAt - Date.now()) / 1000));
    if (left <= 5 && fill) fill.classList.add('warn');
    if (Date.now() > play.expiresAt) { clearPlayTimer(); submitAnswer(-1); }
  }, 250);
}

async function startQuestion(level) {
  const auth = getAuth();
  if (!auth.session) return;
  // A tile click passes its own level explicitly; "Next question →" calls
  // this with no argument, so it keeps playing the tier already in progress.
  const requestedLevel = level || play.currentLevel;
  if (!requestedLevel) return; // idle screen with no tier chosen yet — nothing to do
  try {
    const res = await hubApiFetch('/api/quiz/play/next', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: auth.session, level: requestedLevel }),
    });
    const data = await res.json();
    if (!res.ok) { if (res.status === 401) alert('Session expired — reconnect your wallet.'); return; }
    if (data.done) {
      const tierLabel = TIER_LABELS[data.level || requestedLevel] || 'that tier';
      const msg = document.getElementById('playIdleMessage');
      if (msg) {
        msg.textContent = data.reason === 'exhausted'
          ? `You've answered every ${tierLabel} question this cycle — pick a different tier, or check back next cycle.`
          : "Daily limit reached — come back tomorrow for more.";
        msg.classList.remove('hidden');
      }
      setPlayRemaining(data.remainingToday || 0, data.capPerDay);
      showPlay('idle');
      return;
    }
    play.instanceId = data.instanceId;
    play.expiresAt = data.expiresAt;
    play.currentLevel = data.level || requestedLevel;
    document.getElementById('playIdleMessage')?.classList.add('hidden');
    setPlayRemaining(data.remainingToday, data.capPerDay);
    setText('qMeta', `${TIER_LABELS[data.level] || String(data.level || '').toUpperCase()} • ${fmtInt(data.points)} pts • ${data.timeLimitSec || 30}s`);
    setText('qText', data.q);
    const wrap = document.getElementById('qChoices');
    if (wrap) {
      wrap.innerHTML = '';
      (data.choices || []).forEach((c, i) => {
        const b = document.createElement('button');
        b.className = 'qChoice'; b.type = 'button';
        b.innerHTML = `<span class="key">${'ABCD'[i]}</span>${escapeHtml(c)}`;
        b.addEventListener('click', () => submitAnswer(i));
        wrap.appendChild(b);
      });
    }
    showPlay('question');
    startTimer(data.timeLimitSec || 30);
  } catch (e) { console.warn('[quiz] start failed:', e); }
}

async function submitAnswer(choice) {
  if (!play.instanceId) return;
  const instanceId = play.instanceId;
  play.instanceId = null;
  clearPlayTimer();
  document.querySelectorAll('.qChoice').forEach((b) => { b.disabled = true; });
  let data = null;
  try {
    const res = await hubApiFetch('/api/quiz/play/answer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: getAuth().session, instanceId, choice }),
    });
    data = await res.json();
  } catch (e) { console.warn('[quiz] answer failed:', e); }

  const btns = document.querySelectorAll('.qChoice');
  if (data && Number.isInteger(data.correctIndex)) {
    btns[data.correctIndex]?.classList.add('correct');
    if (!data.correct && choice >= 0) btns[choice]?.classList.add('wrong');
  }
  const resultEl = document.getElementById('qResultText');
  if (resultEl) {
    if (data?.expired) resultEl.innerHTML = `<span class="bad">⏱ Time's up</span> — no points this one.`;
    else if (data?.correct) resultEl.innerHTML = data.awarded > 0
      ? `<span class="ok">✓ Correct!</span> +${fmtInt(data.awarded)} points`
      : `<span class="ok">✓ Correct!</span> <span class="muted">(already counted this cycle)</span>`;
    else resultEl.innerHTML = `<span class="bad">✗ Not quite.</span>`;
  }
  if (data && typeof data.remainingToday === 'number') setPlayRemaining(data.remainingToday, play.capPerDay);
  showPlay('result');
  loadMe();
  loadLeaderboard(currentScope);
  setPlatformView(currentPlatform);
}

// ── helpers + boot ───────────────────────────────────────────────────────────
function setText(id, text) { const el = document.getElementById(id); if (el) el.textContent = text; }
function escapeHtml(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function init() {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadLeaderboard(btn.getAttribute('data-scope'));
    });
  });
  document.querySelectorAll('.platformTab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.platformTab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      setPlatformView(btn.getAttribute('data-platform'));
    });
  });
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => void walletLogin(e.currentTarget));
  document.querySelectorAll('.tierTile').forEach((btn) => {
    btn.addEventListener('click', () => void startQuestion(btn.getAttribute('data-level')));
  });
  document.getElementById('playNext')?.addEventListener('click', () => void startQuestion());
  document.getElementById('playChangeTier')?.addEventListener('click', () => {
    play.currentLevel = null;
    showPlay('idle');
  });
  if (getAuth().session) setConnectedUi(localStorage.getItem(HubWalletKey) || 'connected');

  loadCycle();
  loadLeaderboard('cycle');
  loadPlatformLeaderboard('web');
  loadMe();
  setInterval(renderCountdown, 1000);
  setInterval(loadCycle, 60000);
  setInterval(() => loadLeaderboard(currentScope), 30000);
  setInterval(() => setPlatformView(currentPlatform), 30000);
}
document.addEventListener('DOMContentLoaded', init);
