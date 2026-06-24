// WinLEW Quiz dashboard — read-only. Pulls the Discord quiz's data via the mole
// web API and renders leaderboards, the cycle countdown, and (when logged in)
// your standings. Shares the session keys + wallet-connect flow with the Gaming
// Hub, so a login on either page carries over.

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
  const res = await fetch(path);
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

// ── Your standings ───────────────────────────────────────────────────────────
async function loadMe() {
  const auth = getAuth();
  if (!auth.session) return;
  try {
    const res = await fetch(`/api/quiz/me?session=${encodeURIComponent(auth.session)}&app=${encodeURIComponent(auth.app)}`);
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
    renderLeaderboard(currentScope, lastEntries); // re-highlight "you"
  } catch (e) {
    console.warn('[quiz] me load failed:', e);
  }
}

// ── Wallet connect (shared with Gaming Hub) ──────────────────────────────────
function getProvider() {
  const g = window.geowallet && window.geowallet.solana;
  if (g && typeof g.connect === 'function' && typeof g.signMessage === 'function') return g;
  const s = window.solana;
  if (s && typeof s.connect === 'function' && typeof s.signMessage === 'function') return s;
  return null;
}
function setConnectedUi(label) {
  const btn = document.getElementById('navWalletConnect');
  if (!btn) return;
  const w = String(label || '');
  btn.textContent = w === 'connected' ? 'Connected ✓' : `◎ ${w.length > 10 ? `${w.slice(0, 4)}…${w.slice(-4)}` : w}`;
  btn.classList.add('active');
}
async function walletLogin() {
  const provider = getProvider();
  if (!provider) { alert('No Solana wallet found. Install GeoWallet (or Phantom), then try again.'); return; }
  const btn = document.getElementById('navWalletConnect');
  const restore = btn ? btn.textContent : '';
  try {
    if (btn) { btn.disabled = true; btn.textContent = 'Connecting…'; }
    const resp = await provider.connect({ onlyIfTrusted: false });
    const wallet = String(resp?.publicKey?.toString?.() || provider.publicKey?.toString?.() || '').trim();
    if (!wallet) throw new Error('No wallet address from provider');
    const ch = await (await fetch('/api/hub/wallet-login/challenge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wallet }),
    })).json();
    if (!ch || !ch.message) throw new Error(ch?.error || 'challenge_failed');
    const signed = await provider.signMessage(new TextEncoder().encode(ch.message), 'utf8');
    const sigBytes = signed?.signature instanceof Uint8Array ? signed.signature : Uint8Array.from(signed?.signature || []);
    if (sigBytes.length !== 64) throw new Error(`unexpected_signature_length:${sigBytes.length}`);
    const liRes = await fetch('/api/hub/wallet-login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet, signature: JSON.stringify(Array.from(sigBytes)), message: ch.message }),
    });
    const li = await liRes.json();
    if (!liRes.ok || !li?.session) {
      if (li?.error === 'wallet_not_linked') { alert(li.message || "This wallet isn't linked to a Discord account yet. Verify it on Discord (/verify) first, then reconnect."); if (btn && restore) btn.textContent = restore; return; }
      throw new Error(li?.error || 'wallet_login_failed');
    }
    localStorage.setItem(AuthKeys.session, li.session);
    localStorage.setItem(AuthKeys.app, li.app || 'mole');
    localStorage.setItem(HubWalletKey, wallet);
    await loadMe();
  } catch (error) {
    console.warn('[quiz] wallet-login failed:', error);
    if (btn && restore) btn.textContent = restore;
    alert('Wallet connect failed: ' + (error?.message || error));
  } finally {
    if (btn) btn.disabled = false;
  }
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
  document.getElementById('navWalletConnect')?.addEventListener('click', () => void walletLogin());
  if (getAuth().session) setConnectedUi(localStorage.getItem(HubWalletKey) || 'connected');

  loadCycle();
  loadLeaderboard('cycle');
  loadMe();
  setInterval(renderCountdown, 1000);
  setInterval(loadCycle, 60000);
  setInterval(() => loadLeaderboard(currentScope), 30000);
}
document.addEventListener('DOMContentLoaded', init);
