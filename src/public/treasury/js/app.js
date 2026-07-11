// WinLEW Treasury — fetches /api/treasury/status and renders whatever the
// backend actually returns. Deliberately has no fallback/placeholder numbers:
// if the treasury address isn't configured yet, the "not configured" state
// is shown honestly instead of a fabricated balance. See src/mole/solana.js
// (getWalletTreasurySnapshot) and src/mole/web.js (the /api/treasury/status
// route) for where these numbers actually come from.

// ── API base (mirrors mole-hub/faucet/quiz's js/app.js) ─────────────────────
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

function show(id, visible) {
  document.getElementById(id)?.classList.toggle('hidden', !visible);
}

function fmtNumber(n) {
  return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function renderTx(tx) {
  const li = document.createElement('li');
  const short = `${tx.signature.slice(0, 8)}…${tx.signature.slice(-8)}`;
  const when = tx.blockTime ? new Date(tx.blockTime).toLocaleString() : 'pending';
  li.innerHTML = `<a href="https://solscan.io/tx/${encodeURIComponent(tx.signature)}" target="_blank" rel="noreferrer">${short}</a><span class="muted">${when}${tx.err ? ' • failed' : ''}</span>`;
  return li;
}

async function loadTreasuryStatus() {
  show('loadingState', true);
  show('notConfiguredState', false);
  show('errorState', false);
  show('dataState', false);

  try {
    const res = await hubApiFetch('/api/treasury/status');
    const data = await res.json();
    show('loadingState', false);

    if (!res.ok || !data.ok) {
      show('errorState', true);
      return;
    }
    if (!data.configured) {
      show('notConfiguredState', true);
      return;
    }

    show('dataState', true);
    document.getElementById('statSol').textContent = `${fmtNumber(data.solBalance)} SOL`;
    document.getElementById('statWinlew').textContent = `${fmtNumber(data.winlewBalance)} $WinLEW`;
    document.getElementById('treasuryAddress').textContent = data.address;

    const solscan = document.getElementById('solscanLink');
    if (solscan) solscan.href = `https://solscan.io/account/${encodeURIComponent(data.address)}`;
    const dexscreener = document.getElementById('dexscreenerLink');
    if (dexscreener) dexscreener.href = `https://explorer.solana.com/address/${encodeURIComponent(data.address)}`;

    const txList = document.getElementById('txList');
    if (txList) {
      txList.innerHTML = '';
      const txs = data.recentTransactions || [];
      if (!txs.length) {
        const li = document.createElement('li');
        li.className = 'muted';
        li.textContent = 'No recent transactions to show.';
        txList.appendChild(li);
      } else {
        txs.forEach((tx) => txList.appendChild(renderTx(tx)));
      }
    }
  } catch (e) {
    show('loadingState', false);
    show('errorState', true);
    console.warn('[treasury] status load failed:', e);
  }
}

function init() {
  document.getElementById('copyAddrBtn')?.addEventListener('click', async () => {
    const addr = document.getElementById('treasuryAddress')?.textContent || '';
    const btn = document.getElementById('copyAddrBtn');
    try {
      await navigator.clipboard.writeText(addr);
      if (btn) { const original = btn.textContent; btn.textContent = '✅ Copied'; setTimeout(() => { btn.textContent = original; }, 1500); }
    } catch (e) {
      console.warn('[treasury] copy failed:', e);
    }
  });
  loadTreasuryStatus();
}
document.addEventListener('DOMContentLoaded', init);
