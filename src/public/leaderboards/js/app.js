// WinLEW Leaderboards — thin client over 3 existing/new APIs:
//   /api/quiz/leaderboard/platform?platform=web|discord   (pre-existing)
//   /api/faucet/leaderboard?source=web|discord             (new)
//   /api/games/leaderboard?game=<key>                      (new, web-only —
//     the Gaming Hub isn't on Discord yet, so that tab stays disabled)
// This page never computes rankings itself — it only renders whatever the
// server returns, same "evidence over assumptions" contract every other
// leaderboard on the site already follows.
const { hubApiFetch, walletLogin, setConnectedUi, getAuth, getCachedWallet, refreshWalletBalance } = window.WinLEWAuth;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rankClass(rank) {
  if (rank === 1) return 'rankCell top1';
  if (rank === 2) return 'rankCell top2';
  if (rank === 3) return 'rankCell top3';
  return 'rankCell';
}

function nameCell(entry) {
  // "masked" here means "no display name saved" (src/mole/web.js's
  // quizDisplayName()) — unrelated to wallet-verification status. Was
  // labeled "(unverified)" until 2026-07-28, which falsely implied it, so a
  // fully verified, actively-playing user with no display name set would
  // misleadingly read as unverified.
  return `${esc(entry.name)}${entry.masked ? ' <span class="muted" style="font-size:11px;">(no name set)</span>' : ''}`;
}

function renderTable(wrapId, columns, entries, emptyMessage) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return;
  if (!entries.length) {
    wrap.innerHTML = `<div class="emptyRow" style="padding:22px 0;">${esc(emptyMessage)}</div>`;
    return;
  }
  const head = columns.map((c) => `<th${c.num ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('');
  const rows = entries.map((entry) => {
    const cells = columns.map((c) => `<td${c.num ? ' class="num"' : ''}>${c.render(entry)}</td>`).join('');
    return `<tr class="${entry.masked ? 'masked' : ''}">${cells}</tr>`;
  }).join('');
  wrap.innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function wireTabs(containerSelector, onChange) {
  const container = document.querySelector(containerSelector);
  if (!container) return { getActive: () => 'web' };
  let active = container.querySelector('.pill.active')?.dataset.platform || 'web';
  container.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      container.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      active = btn.dataset.platform;
      onChange(active);
    });
  });
  return { getActive: () => active };
}

// ── Quiz ─────────────────────────────────────────────────────────────────
async function loadQuizBoard(platform) {
  const wrap = document.getElementById('quizTableWrap');
  if (wrap) wrap.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const res = await hubApiFetch(`/api/quiz/leaderboard/platform?platform=${encodeURIComponent(platform)}&limit=25`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'quiz_leaderboard_failed');
    renderTable('quizTableWrap', [
      { label: '#', render: (e) => `<span class="${rankClass(e.rank)}">${e.rank}</span>` },
      { label: 'Player', render: nameCell },
      { label: 'Points', num: true, render: (e) => e.points.toLocaleString() },
      { label: 'Accuracy', num: true, render: (e) => `${Math.round((e.accuracy || 0) * 100)}%` },
      { label: 'Best Streak', num: true, render: (e) => e.bestStreak },
    ], data.entries || [], `No ${platform === 'web' ? 'Web' : 'Discord'} quiz activity yet.`);
  } catch (e) {
    console.warn('[leaderboards] quiz load failed:', e);
    if (wrap) wrap.innerHTML = '<p class="muted">⚠️ Could not load the Quiz leaderboard right now.</p>';
  }
}

// ── Faucet ───────────────────────────────────────────────────────────────
async function loadFaucetBoard(source) {
  const wrap = document.getElementById('faucetTableWrap');
  if (wrap) wrap.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const res = await hubApiFetch(`/api/faucet/leaderboard?source=${encodeURIComponent(source)}&limit=25`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'faucet_leaderboard_failed');
    renderTable('faucetTableWrap', [
      { label: '#', render: (e) => `<span class="${rankClass(e.rank)}">${e.rank}</span>` },
      { label: 'Player', render: nameCell },
      { label: 'Total Claimed', num: true, render: (e) => `${Number(e.totalAmount).toLocaleString(undefined, { maximumFractionDigits: 2 })} WinLEW` },
      { label: 'Claims', num: true, render: (e) => e.claims },
    ], data.entries || [], `No confirmed ${source === 'web' ? 'Web' : 'Discord'} faucet claims yet.`);
  } catch (e) {
    console.warn('[leaderboards] faucet load failed:', e);
    if (wrap) wrap.innerHTML = '<p class="muted">⚠️ Could not load the Faucet leaderboard right now.</p>';
  }
}

// ── Games ────────────────────────────────────────────────────────────────
const GAME_LABELS = {
  rootglide: 'Root Glide', burrowblaster: 'Burrow Blaster', pacmole: 'Pac-Mole',
  diglew: 'DigLEW', grubdrop: 'Grub Drop',
};
async function loadGamesBoard(game, platform) {
  const wrap = document.getElementById('gamesTableWrap');
  if (platform === 'discord') {
    if (wrap) wrap.innerHTML = `<div class="comingSoon">🚧 ${esc(GAME_LABELS[game] || game)} isn't on Discord yet — this tab will light up once the Gaming Hub ships there.</div>`;
    return;
  }
  if (wrap) wrap.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const res = await hubApiFetch(`/api/games/leaderboard?game=${encodeURIComponent(game)}&limit=25`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'games_leaderboard_failed');
    const hasLevels = (data.entries || []).some((e) => e.topLevel != null);
    renderTable('gamesTableWrap', [
      { label: '#', render: (e) => `<span class="${rankClass(e.rank)}">${e.rank}</span>` },
      { label: 'Player', render: nameCell },
      { label: 'Total Earned', num: true, render: (e) => `${Number(e.totalEarned).toLocaleString(undefined, { maximumFractionDigits: 2 })} WinLEW` },
      hasLevels
        ? { label: 'Top Level', num: true, render: (e) => (e.topLevel != null ? e.topLevel : '—') }
        : { label: 'Top Score', num: true, render: (e) => (e.topScore != null ? e.topScore.toLocaleString() : '—') },
      { label: 'Rounds', num: true, render: (e) => e.claims },
    ], data.entries || [], `No ${GAME_LABELS[game] || game} rewards claimed yet — be the first.`);
  } catch (e) {
    console.warn('[leaderboards] games load failed:', e);
    if (wrap) wrap.innerHTML = '<p class="muted">⚠️ Could not load this game’s leaderboard right now.</p>';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const quizTabs = wireTabs('[data-tabs="quiz"]', (platform) => loadQuizBoard(platform));
  const faucetTabs = wireTabs('[data-tabs="faucet"]', (platform) => loadFaucetBoard(platform));
  const gameSelect = document.getElementById('gameSelect');
  const gamesTabs = wireTabs('[data-tabs="games"]', (platform) => loadGamesBoard(gameSelect.value, platform));

  gameSelect?.addEventListener('change', () => loadGamesBoard(gameSelect.value, gamesTabs.getActive()));

  loadQuizBoard(quizTabs.getActive());
  loadFaucetBoard(faucetTabs.getActive());
  loadGamesBoard(gameSelect ? gameSelect.value : 'rootglide', gamesTabs.getActive());
});

function wireNavWalletConnect() {
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => {
    walletLogin({ triggerBtn: e.currentTarget, onSuccess: () => window.location.reload() });
  });
  if (getAuth().session) setConnectedUi(getCachedWallet() || 'connected');
  refreshWalletBalance();
}
document.addEventListener('DOMContentLoaded', wireNavWalletConnect);
