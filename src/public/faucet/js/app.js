// WinLEW Faucet — website counterpart to Discord's !faucet/!drip. Shares
// the session + wallet-connect flow with mole-hub/quiz, and shares one
// cooldown with Discord via the server (src/faucet/service.js). The browser
// never sends a wallet, amount, Discord ID, or claim source — the server
// resolves all of that from the authenticated session.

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

async function readHubApiJson(response, fallback = 'api_request_failed') {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(/^\s*</.test(text)
      ? 'The WinLEW API bridge returned a web page. Refresh the faucet page and try again.'
      : `${fallback}:invalid_response`);
  }
  return data;
}

const AuthKeys = { session: 'winlew.verify.session', app: 'winlew.verify.app' };
const HubWalletKey = 'winlew.hub.wallet';

function getAuth() {
  const url = new URL(window.location.href);
  const s = url.searchParams.get('session');
  const a = url.searchParams.get('app');
  if (s) localStorage.setItem(AuthKeys.session, s);
  if (a) localStorage.setItem(AuthKeys.app, a);
  return {
    session: s || localStorage.getItem(AuthKeys.session) || '',
    app: a || localStorage.getItem(AuthKeys.app) || 'mole',
  };
}

function setText(id, text) { const el = document.getElementById(id); if (el) el.textContent = text; }
function escapeHtml(s) { return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function show(id, visible) { document.getElementById(id)?.classList.toggle('hidden', !visible); }

// ── Wallet connect (mirrors mole-hub/js/app.js) ─────────────────────────────
// The previous implementation only checked for an already-injected
// window.solana/window.geowallet provider. On any browser without a wallet
// extension installed — which is the default on mobile, since there's no
// extension to inject anything into a plain browser tab — that dead-ended in
// a bare alert with no way forward. This ports mole-hub's proven picker +
// deep-link handoff (Phantom/Solflare/GeoWallet open-in-app-browser) instead
// of reinventing it.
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
      // No wallet is injected into a plain mobile browser tab. Let the user
      // pick which wallet app to hand off to on this same URL, so the whole
      // connect/sign flow finishes here instead of dead-ending.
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
    await loadStatus();
  } catch (error) {
    console.warn('[faucet] wallet-login failed:', error);
    if (btn && restore) btn.textContent = restore;
    const message = /unsupported method:\s*sol_connect/i.test(String(error?.message || error))
      ? 'GeoWallet\'s Solana connector is not available in this browser. Open the page with Phantom or Solflare, then connect the wallet you verified on Discord.'
      : (error?.message || error);
    alert('Wallet connect failed: ' + message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── Countdown ────────────────────────────────────────────────────────────────
let countdownTarget = 0;
let countdownTimer = null;
function fmtCountdown(ms) {
  if (ms <= 0) return 'now';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}
function stopCountdown() { if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; } }
function startCountdown(targetMs, onTick) {
  stopCountdown();
  countdownTarget = targetMs;
  const tick = () => {
    const left = countdownTarget - Date.now();
    if (left <= 0) { stopCountdown(); loadStatus(); return; }
    onTick(left);
  };
  tick();
  countdownTimer = setInterval(tick, 1000);
}

// ── Claim state rendering ────────────────────────────────────────────────────
const REASON_COPY = {
  not_enabled: () => '🚧 <span class="warn">The faucet is temporarily disabled.</span> Please check back later.',
  no_wallet: () => 'ℹ️ No faucet wallet is linked to your Discord account yet. Verify a wallet on Discord (<code>/verify</code>) or use <code>!register</code>, then reconnect here.',
  invalid_wallet: () => '⚠️ <span class="bad">Your saved wallet looks invalid.</span> Re-link it on Discord with <code>!register &lt;wallet-or-domain&gt;</code>.',
  treasury_wallet: () => '⚠️ That wallet belongs to the faucet treasury and cannot claim from itself.',
  treasury_unavailable: () => '⚠️ The faucet treasury is not configured right now. Please try again later.',
  holder_check_unavailable: () => '⚠️ <span class="warn">Could not verify your holder balance right now</span> (network issue). Try again shortly.',
};

function renderClaimState({ state, html, buttonEnabled, buttonLabel }) {
  const area = document.getElementById('claimStateArea');
  const btn = document.getElementById('claimBtn');
  if (area) {
    area.className = `claimStateArea ${state ? `state-${state}` : ''}`.trim();
    area.innerHTML = html;
  }
  if (btn) {
    btn.disabled = !buttonEnabled;
    if (buttonLabel) btn.textContent = buttonLabel;
  }
}

async function getJson(path, opts) {
  const res = await hubApiFetch(path, opts);
  let data = null;
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data: data || {} };
}

let lastStatus = null;

async function loadStatus() {
  const auth = getAuth();
  show('loadingCard', true);
  show('signedOutCard', false);
  show('identityCard', false);
  show('claimCard', false);
  stopCountdown();

  if (!auth.session) {
    show('loadingCard', false);
    show('signedOutCard', true);
    return;
  }

  const { ok, status, data } = await getJson(`/api/faucet/status?session=${encodeURIComponent(auth.session)}`);
  show('loadingCard', false);

  if (status === 401) {
    localStorage.removeItem(AuthKeys.session);
    show('signedOutCard', true);
    return;
  }
  if (!ok) {
    show('claimCard', true);
    renderClaimState({ state: 'error', html: '❌ <span class="bad">Could not reach the faucet right now.</span> Check your connection and try again.', buttonEnabled: false });
    return;
  }

  lastStatus = data;
  setText('heroAmount', data.faucet?.amount ?? '—');
  setText('heroCooldown', data.faucet?.cooldownHours ? `${data.faucet.cooldownHours}h` : '—');
  setConnectedUi(localStorage.getItem(HubWalletKey) || 'connected');

  show('identityCard', true);
  setText('idDiscordName', data.discord?.displayName || '—');
  setText('idWallet', data.wallet?.masked || '—');
  setText('idSource', data.wallet?.source || '—');
  setText('idBalance', data.eligibility?.currentBalance != null ? `${data.eligibility.currentBalance} ${data.faucet?.tokenSymbol || ''}` : '—');

  show('claimCard', true);
  setText('claimAmountChip', `${data.faucet?.amount ?? '—'} ${data.faucet?.tokenSymbol || ''}`);

  const reason = data.eligibility?.reason;
  if (data.eligibility?.eligible) {
    renderClaimState({
      state: 'eligible',
      html: `✅ <span class="ok">You're eligible!</span> Claim ${escapeHtml(String(data.faucet?.amount))} ${escapeHtml(data.faucet?.tokenSymbol || '')} now.`,
      buttonEnabled: true,
      buttonLabel: '💧 Claim $WinLEW',
    });
    return;
  }

  if (reason === 'cooldown') {
    const target = data.eligibility?.nextEligibleAt ? new Date(data.eligibility.nextEligibleAt).getTime() : 0;
    const sourceLabel = data.eligibility?.lastClaimSource === 'web' ? 'the website' : data.eligibility?.lastClaimSource === 'discord' ? 'Discord' : 'a previous claim';
    startCountdown(target, (left) => {
      renderClaimState({
        state: 'progress',
        html: `⏳ You already claimed via <strong>${escapeHtml(sourceLabel)}</strong>. Next claim in <strong>${fmtCountdown(left)}</strong>.<br/><span class="fine">The Discord and website faucet share one cooldown.</span>`,
        buttonEnabled: false,
        buttonLabel: '💧 Claim $WinLEW',
      });
    });
    return;
  }

  if (reason === 'below_holder_minimum') {
    renderClaimState({
      state: 'error',
      html: `❌ <span class="bad">Holder-only faucet.</span> Your wallet must hold at least ${escapeHtml(String(data.faucet?.minimumHolderBalance))} ${escapeHtml(data.faucet?.tokenSymbol || '')}. Current balance: ${escapeHtml(String(data.eligibility?.currentBalance ?? 0))}.`,
      buttonEnabled: false,
    });
    return;
  }

  const copy = REASON_COPY[reason];
  renderClaimState({
    state: reason === 'holder_check_unavailable' ? 'progress' : 'error',
    html: copy ? copy() : `❌ Not eligible right now (${escapeHtml(reason || 'unknown')}).`,
    buttonEnabled: false,
  });
}

// ── Claim + poll ──────────────────────────────────────────────────────────────
async function pollClaim(claimId, auth) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await new Promise((res) => setTimeout(res, 2000));
    const { ok, data } = await getJson(`/api/faucet/claim/${encodeURIComponent(claimId)}?session=${encodeURIComponent(auth.session)}`);
    if (!ok || !data?.claim) continue;
    const { status, signature, explorerUrl } = data.claim;
    if (status === 'confirmed') {
      renderClaimState({
        state: 'eligible',
        html: `✅ <span class="ok">Confirmed!</span> ${signature && signature !== 'DRY_RUN_NO_SIGNATURE' ? `<a href="${escapeHtml(explorerUrl)}" target="_blank" rel="noreferrer">View transaction ↗</a>` : 'Sent.'}`,
        buttonEnabled: false,
      });
      setTimeout(loadStatus, 1500);
      return;
    }
    if (status === 'known_failed') {
      renderClaimState({ state: 'error', html: '❌ <span class="bad">Claim failed before any tokens were sent.</span> Your cooldown was released — you can try again.', buttonEnabled: false });
      setTimeout(loadStatus, 1500);
      return;
    }
    if (status === 'reconciling') {
      renderClaimState({ state: 'progress', html: '⚠️ <span class="warn">Your claim is being verified on-chain.</span> This can take a few minutes — check <code>!faucetstatus</code> on Discord if this page doesn\'t update.', buttonEnabled: false });
      return;
    }
    renderClaimState({ state: 'progress', html: `⏳ Processing your claim… (${escapeHtml(status)})`, buttonEnabled: false });
  }
  renderClaimState({ state: 'progress', html: '⏳ Still processing — this is taking longer than usual. Check <code>!faucetstatus</code> on Discord, or refresh this page shortly.', buttonEnabled: false });
}

async function submitClaim() {
  const auth = getAuth();
  if (!auth.session) { loadStatus(); return; }
  const btn = document.getElementById('claimBtn');
  if (btn) btn.disabled = true;
  renderClaimState({ state: 'progress', html: '⏳ Reserving your claim…', buttonEnabled: false });

  const { ok, status, data } = await getJson('/api/faucet/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session: auth.session, requestId: `web-${Date.now()}-${Math.random().toString(16).slice(2)}` }),
  });

  if (status === 429) {
    renderClaimState({ state: 'error', html: '⏳ <span class="warn">Too many attempts.</span> Please wait a moment and try again.', buttonEnabled: true, buttonLabel: '💧 Claim $WinLEW' });
    return;
  }
  if (!ok || !data?.ok) {
    if (data?.reason === 'cooldown') { await loadStatus(); return; }
    renderClaimState({ state: 'error', html: `❌ ${escapeHtml(data?.reason || 'Claim failed.')}`, buttonEnabled: true, buttonLabel: '💧 Claim $WinLEW' });
    return;
  }

  if (data.claim?.status === 'confirmed') {
    renderClaimState({ state: 'eligible', html: '✅ <span class="ok">Confirmed!</span>', buttonEnabled: false });
    setTimeout(loadStatus, 1500);
    return;
  }

  renderClaimState({ state: 'progress', html: '⏳ Claim reserved — sending your tokens…', buttonEnabled: false });
  await pollClaim(data.claim.id, auth);
}

// ── boot ─────────────────────────────────────────────────────────────────────
function init() {
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => void walletLogin(e.currentTarget));
  document.getElementById('signedOutConnectBtn')?.addEventListener('click', (e) => void walletLogin(e.currentTarget));
  document.getElementById('claimBtn')?.addEventListener('click', () => void submitClaim());
  if (getAuth().session) setConnectedUi(localStorage.getItem(HubWalletKey) || 'connected');
  loadStatus();
  setInterval(() => { if (!countdownTimer) loadStatus(); }, 30000);
}
document.addEventListener('DOMContentLoaded', init);
