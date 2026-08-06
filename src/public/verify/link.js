// WinLEW Verify (client)
// - Multi-wallet support (Phantom / Solflare / Jupiter / Auto)
// - Flow: connect -> /api/wallet/challenge -> signMessage -> /api/wallet/link
// - Signature is stored as JSON array string (Uint8Array -> JSON) for backend decoding.

const API_BASE = (() => {
  const raw =
    window.WINLEW_API_BASE ||
    document.documentElement.getAttribute("data-api-base") ||
    "";
  return String(raw).replace(/\/$/, "");
})();

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

async function api(path, opts = {}) {
  const r = await fetch(apiUrl(path), {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!r.ok) throw new Error(json?.error || text || `HTTP ${r.status}`);
  return json ?? {};
}

const $ = (id) => document.getElementById(id);
const SessionStore = {
  session: 'winlew.verify.session',
  app: 'winlew.verify.app',
  wallet: 'winlew.verify.wallet',
  verifiedAt: 'winlew.verify.verifiedAt',
};

function syncStoredSession() {
  try {
    const url = new URL(window.location.href);
    const session = url.searchParams.get('session') || "";
    const app = url.searchParams.get('app') || "mole";
    persistVerifyContext({ session, app });
  } catch {}
}

function setCookie(name, value, maxAgeSeconds = 86400) {
  try {
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax; Secure`;
  } catch {}
}

function persistVerifyContext({ session = "", app = "mole", wallet = "" } = {}) {
  try {
    if (session) {
      localStorage.setItem(SessionStore.session, session);
      sessionStorage.setItem(SessionStore.session, session);
      setCookie(SessionStore.session, session, 86400);
    }
    if (app) {
      localStorage.setItem(SessionStore.app, app);
      sessionStorage.setItem(SessionStore.app, app);
      setCookie(SessionStore.app, app, 86400);
    }
    if (wallet) {
      localStorage.setItem(SessionStore.wallet, wallet);
      sessionStorage.setItem(SessionStore.wallet, wallet);
      setCookie(SessionStore.wallet, wallet, 86400);
    }
    localStorage.setItem(SessionStore.verifiedAt, new Date().toISOString());
  } catch {}
}

function buildProfileHref() {
  try {
    const url = new URL(window.location.href);
    const session = url.searchParams.get('session') || localStorage.getItem(SessionStore.session) || '';
    const app = url.searchParams.get('app') || localStorage.getItem(SessionStore.app) || 'mole';
    const wallet = (document.getElementById('wallet')?.value || localStorage.getItem(SessionStore.wallet) || '').trim();
    const profileUrl = new URL('/verify/profile.html', window.location.origin);
    if (session) profileUrl.searchParams.set('session', session);
    if (app) profileUrl.searchParams.set('app', app);
    if (wallet) profileUrl.searchParams.set('wallet', wallet);
    return profileUrl.toString();
  } catch {
    return '/verify/profile.html';
  }
}

// Shown proactively on load if there's no usable session, and again if a
// user manages to reach Generate/Verify without one (e.g. the URL's session
// expired mid-flow) — one visible recovery path instead of a dead-end alert
// with nothing to click. Reuses the server's existing Discord Linked Roles
// OAuth entrypoint (/linked-role/mole), which already mints a session and
// redirects back here — this page never had a self-serve way to start that
// flow, only documentation saying to go find the Discord bot link instead.
function showNoSessionBanner() {
  const el = $("noSessionBanner");
  if (el) el.style.display = "block";
}

function hasUsableSession() {
  return !!new URLSearchParams(window.location.search).get("session");
}

function wireProfileLinks() {
  const href = buildProfileHref();
  const nav = document.getElementById('profileNavLink');
  const card = document.getElementById('profileCardLink');
  if (nav) nav.href = href;
  if (card) card.href = href;
}
function setStatus(msg, cls) {
  const el = $("walletStatus");
  if (!el) return;
  el.classList.remove("ok", "warn", "bad");
  if (cls) el.classList.add(cls);
  el.textContent = msg;
}

// ---------- Solana Wallet Standard discovery ----------
// Jupiter's browser extension (and a growing set of newer Solana wallets)
// integrate via the Wallet Standard event handshake, NOT a legacy injected
// global like window.solana/window.jupiter — so getJupiter() below could
// never detect it before this, extension installed or not. Contract per
// the spec (github.com/wallet-standard/wallet-standard, packages/core/base/
// src/window.ts, verified 2026-07-25): a wallet dispatches
// "wallet-standard:register-wallet" with `detail` set to a callback the app
// must invoke with an API object exposing `register(wallet)`; the app also
// dispatches "wallet-standard:app-ready" with that same API directly as
// `detail`, so wallets that loaded before the app's listener attached can
// still register. Both directions are wired below so load order never
// matters.
const STANDARD_WALLETS = new Map(); // name -> raw Wallet Standard wallet object

function registerStandardWallet(wallet) {
  if (!wallet || !wallet.name) return () => {};
  STANDARD_WALLETS.set(wallet.name, wallet);
  return () => STANDARD_WALLETS.delete(wallet.name);
}

function initWalletStandard() {
  try {
    const appReadyApi = { register: registerStandardWallet };
    window.addEventListener("wallet-standard:register-wallet", (event) => {
      try { event.detail?.(appReadyApi); } catch {}
    });
    window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: appReadyApi }));
  } catch {}
}
initWalletStandard();

// Minimal base58 (Bitcoin/Solana alphabet) encoder — Wallet Standard
// accounts expose publicKey as raw bytes (Uint8Array), never a base58
// string or a @solana/web3.js PublicKey, and this page loads neither a
// base58 library nor web3.js. Verified byte-for-byte against the `bs58`
// package (already a project dependency, server-side) across randomized
// and leading-zero-byte cases before use here.
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes) {
  if (!bytes || !bytes.length) return "";
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] * 256;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let out = BASE58_ALPHABET[0].repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

// Wraps a raw Wallet Standard wallet into the same connect()/publicKey/
// signMessage() shape every other provider in this file already exposes,
// so getProviderByKey()/connectWallet()/signMessage() need no branching for
// it. Only "usable" if it has both standard:connect and solana:signMessage
// — this flow never builds or sends a transaction, so nothing else here is
// required (matches the page's own "signature only" security note).
function adaptStandardWallet(wallet) {
  if (!wallet) return null;
  const connectFeature = wallet.features?.["standard:connect"];
  const signMessageFeature = wallet.features?.["solana:signMessage"];
  if (!connectFeature?.connect || !signMessageFeature?.signMessage) return null;

  const currentAccount = () => wallet.accounts?.[0] || null;

  return {
    isStandardWallet: true,
    standardWalletName: wallet.name,
    get publicKey() {
      const acc = currentAccount();
      if (!acc?.publicKey) return null;
      const address = base58Encode(acc.publicKey);
      return { toString: () => address, toBase58: () => address };
    },
    async connect() {
      const result = await connectFeature.connect();
      const acc = result?.accounts?.[0] || currentAccount();
      if (!acc?.publicKey) return { publicKey: null };
      const address = base58Encode(acc.publicKey);
      return { publicKey: { toString: () => address, toBase58: () => address } };
    },
    async signMessage(message) {
      const acc = currentAccount();
      if (!acc) throw new Error("wallet_standard_no_account");
      const [output] = await signMessageFeature.signMessage({ account: acc, message });
      return { signature: output.signature };
    },
  };
}

// First Wallet Standard wallet whose name contains `query` (case-insensitive) —
// used to find Jupiter's extension by name rather than a hardcoded identifier,
// since the spec has no fixed "id" field, only a human-readable `name`.
function findStandardWalletAdapterByName(query) {
  const needle = String(query || "").toLowerCase();
  for (const wallet of STANDARD_WALLETS.values()) {
    if (String(wallet.name || "").toLowerCase().includes(needle)) {
      const adapted = adaptStandardWallet(wallet);
      if (adapted) return adapted;
    }
  }
  return null;
}

function anyStandardWalletAdapter() {
  for (const wallet of STANDARD_WALLETS.values()) {
    const adapted = adaptStandardWallet(wallet);
    if (adapted) return adapted;
  }
  return null;
}

// ---------- Wallet detection ----------
function getPhantom() {
  const p = window?.solana;
  if (p && p.isPhantom && typeof p.connect === "function") return p;
  return null;
}

function getSolflare() {
  const p = window?.solflare;
  if (p && (p.isSolflare || p.isSolflare === true) && typeof p.connect === "function") return p;
  // some installs expose solflare via window.solana (multi-provider)
  const s = window?.solana;
  if (s && s.isSolflare && typeof s.connect === "function") return s;
  return null;
}

function getJupiter() {
  const j = window?.jupiter;
  if (j && typeof j.connect === "function") return j;
  // Jupiter's real browser extension registers via the Wallet Standard
  // handshake above, not window.jupiter — this is the path that actually
  // finds it on desktop (2026-07-25 fix).
  return findStandardWalletAdapterByName("jupiter");
}

// GeoWallet exposes its Solana surface at window.geowallet.solana
// (connect + signMessage), shaped like the standard injected Solana provider.
function getGeoWallet() {
  const g = window?.geowallet?.solana;
  if (g && typeof g.connect === "function" && typeof g.signMessage === "function") return g;
  return null;
}

function getAutoProvider() {
  // prefer window.solana if it supports signMessage
  const s = window?.solana;
  if (s && typeof s.connect === "function" && typeof s.signMessage === "function") return s;

  // fallback to GeoWallet / solflare / phantom / any Wallet-Standard wallet
  // (Jupiter's extension and others that don't inject a legacy global)
  return getGeoWallet() || getPhantom() || getSolflare() || anyStandardWalletAdapter() || null;
}

function getProviderByKey(key) {
  const k = String(key || "auto").toLowerCase();
  if (k === "phantom") return getPhantom();
  if (k === "solflare") return getSolflare();
  if (k === "jupiter") return getJupiter();
  if (k === "geowallet") return getGeoWallet();
  return getAutoProvider();
}

function providerLabel(provider) {
  if (!provider) return "Wallet";
  if (provider.isGeoWallet) return "GeoWallet";
  if (provider.isPhantom) return "Phantom";
  if (provider.isSolflare) return "Solflare";
  if (provider.isJupiter) return "Jupiter";
  if (provider.isStandardWallet) return provider.standardWalletName || "Wallet";
  return "Wallet";
}

function isMobileDevice() {
  const ua = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iOS "Request Desktop Website" rewrites the UA to look like macOS Safari but
  // can't fake touch hardware — a real Mac reports 0 touch points, a disguised
  // iPhone/iPad still reports several.
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return false;
}

function currentBrowseUrl() {
  return window.location.href;
}

function canonicalVerifyUrl() {
  const url = new URL(window.location.href);
  url.pathname = url.pathname.replace(/index\.html$/, "");
  return url.toString();
}

function currentRefUrl() {
  return window.location.origin;
}

function buildPhantomBrowseUrl(url = currentBrowseUrl()) {
  return `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(currentRefUrl())}`;
}

function buildSolflareBrowseUrl(url = currentBrowseUrl()) {
  return `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(currentRefUrl())}`;
}

function buildGeoWalletBrowseUrl(url = currentBrowseUrl()) {
  // Custom scheme registered by the GeoWallet mobile app; opens the URL inside
  // GeoWallet's own in-app browser, which injects window.geowallet there.
  return `geowallet://browse?url=${encodeURIComponent(url)}`;
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "absolute";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  }
}

function openWalletBrowser(key) {
  const k = String(key || SELECTED_WALLET || "phantom").toLowerCase();

  // Inside the native app, hand this to the shared implementation in
  // /assets/wallet-auth.js instead of setting location.href.
  //
  // Two things go wrong otherwise, and both were reported from a phone. First,
  // `window.location.href = 'https://phantom.app/ul/browse/…'` navigates the
  // WRAPPER'S OWN WebView to phantom.app — so the app stops being the app and
  // starts being a web page showing phantom.app, rather than the OS launching
  // the installed Phantom. Second, this path never registered a session
  // hand-off, so even a successful signature over there had no way back and the
  // app stayed signed out.
  //
  // The shared version does both: registers the hand-off, tags the URL it hands
  // the wallet, and leaves via Browser.open() so the OS resolves the universal
  // link into the real wallet app. It targets window.location.href exactly as
  // currentBrowseUrl() does here, so the destination is unchanged.
  //
  // Jupiter is left alone — it has no browse URL and works by copy/paste.
  const shared = window.WinLEWAuth && window.WinLEWAuth.openMobileWalletBrowser;
  if (typeof shared === 'function' && k !== 'jupiter') {
    shared(k === 'auto' ? 'phantom' : k);
    return;
  }

  if (k === "geowallet") {
    window.location.href = buildGeoWalletBrowseUrl();
    return;
  }
  if (k === "solflare") {
    window.location.href = buildSolflareBrowseUrl();
    return;
  }
  if (k === "phantom" || k === "auto") {
    window.location.href = buildPhantomBrowseUrl();
    return;
  }
  if (k === "jupiter") {
    copyText(canonicalVerifyUrl()).then((ok) => {
      setStatus(ok ? "📋 Verify link copied. Open Jupiter Mobile and paste this page into its browser/search." : "Copy the verify link manually into Jupiter Mobile.", ok ? "ok" : "warn");
    });
    return;
  }
  window.location.href = buildPhantomBrowseUrl();
}

// The real signal that matters is "no provider was found," not a guess about
// device type. isMobileDevice()'s UA sniffing is fooled by a mobile browser's
// "Desktop site" mode (drops "Mobile"/"Android" from the UA, doesn't match
// the Macintosh+touch iOS case either) — on a real phone with desktop mode
// on, that misfire used to send someone straight into a dead-end
// alert("install the extension...") even though extensions don't exist on
// mobile at all. Revealing the existing any-wallet picker on FAILURE,
// unconditionally, sidesteps the unreliable guess entirely — it's correct
// whether isMobileDevice() got it right or not, and whether the device is
// phone, tablet, or a desktop with no extension installed.
function revealWalletPicker(explicitReason) {
  const wrap = $("mobileWalletActions");
  if (!wrap) {
    alert("Wallet not detected. Install Phantom/Solflare/GeoWallet, or use the Jupiter handoff path, then refresh.");
    return;
  }
  wrap.style.display = "block";
  wrap.scrollIntoView({ behavior: "smooth", block: "center" });
  setStatus(
    explicitReason ||
      "No wallet extension or app detected automatically here — including if this browser is in \"Desktop site\" mode, which hides mobile wallet apps from the page. Pick a wallet below to open it directly.",
    "warn"
  );
}

function wireMobileButtons() {
  const geoWalletBtn = $("btnOpenGeoWallet");
  if (geoWalletBtn) geoWalletBtn.addEventListener("click", () => openWalletBrowser("geowallet"));

  const phantomBtn = $("btnOpenPhantom");
  if (phantomBtn) phantomBtn.addEventListener("click", () => openWalletBrowser("phantom"));

  const solflareBtn = $("btnOpenSolflare");
  if (solflareBtn) solflareBtn.addEventListener("click", () => openWalletBrowser("solflare"));

  const jupiterBtn = $("btnOpenJupiter");
  if (jupiterBtn) jupiterBtn.addEventListener("click", () => openWalletBrowser("jupiter"));

  const wrap = $("mobileWalletActions");
  if (!wrap) return;

  if (isMobileDevice()) {
    wrap.style.display = "block";
    if (!getAutoProvider()) {
      setStatus("📱 Mobile detected. Open this page inside GeoWallet, Phantom, or Solflare, or copy it into Jupiter Mobile.", "warn");
    }
  } else {
    wrap.style.display = "none";
  }
}

// ---------- UI state ----------
let SELECTED_WALLET = "auto"; // default path favors the active wallet on this device

function getInstructionHtml(key) {
  const k = String(key || "phantom").toLowerCase();
  if (k === "geowallet") return "<strong>GeoWallet</strong><br/>Desktop: use the GeoWallet extension if installed.<br/>Mobile: tap <em>Open in GeoWallet</em> so this verify page opens in GeoWallet's in-app browser.";
  if (k === "solflare") return "<strong>Solflare</strong><br/>Desktop: use the Solflare extension if installed.<br/>Mobile: tap <em>Open in Solflare</em> so this verify page opens in Solflare's in-app browser.";
  if (k === "jupiter") return "<strong>Jupiter Mobile</strong><br/>Use the desktop-to-phone QR or copy the verify link into Jupiter Mobile's browser/search, then connect and sign there.";
  if (k === "auto") return "<strong>Auto-detect</strong><br/>Best when you already have one wallet extension/browser provider active on this device.";
  return "<strong>Phantom</strong><br/>Desktop: use the Phantom extension.<br/>Mobile: tap <em>Open in Phantom</em> so this verify page opens in Phantom's in-app browser.";
}

function updateWalletInstructions(key) {
  const el = $("walletInstructionText");
  if (!el) return;
  el.innerHTML = getInstructionHtml(key);
}

function updateDesktopHandoff() {
  const wrap = $("desktopHandoff");
  if (!wrap) return;
  if (isMobileDevice()) {
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";
  // canonicalVerifyUrl() keeps the query string, so `url` contains
  // ?session=<token> — a bearer credential, not just a location.
  //
  // This used to also do:
  //   qr.src = `https://api.qrserver.com/...&data=${encodeURIComponent(url)}`
  // which handed that token to a third-party server on every desktop load, to
  // render a picture. Removed 2026-08-05; the element is gone from the HTML
  // too. Anything reintroducing a QR here must build it locally — the token
  // must never leave winlew.co.
  const url = canonicalVerifyUrl();
  const input = $("handoffLink");
  if (input) input.value = url;
  $("btnCopyHandoff")?.addEventListener("click", async () => {
    const ok = await copyText(url);
    setStatus(ok ? "📋 Verify link copied." : "Copy failed. Long-press the link field and copy it manually.", ok ? "ok" : "warn");
  });
  $("btnOpenHandoffPhantom")?.addEventListener("click", () => { window.open(buildPhantomBrowseUrl(url), "_blank", "noopener,noreferrer"); });
  $("btnOpenHandoffSolflare")?.addEventListener("click", () => { window.open(buildSolflareBrowseUrl(url), "_blank", "noopener,noreferrer"); });
}

function setSelectedWallet(key) {
  SELECTED_WALLET = key;

  document.querySelectorAll(".walletTile").forEach((btn) => {
    const on = btn.getAttribute("data-provider") === key;
    btn.classList.toggle("active", on);
  });

  updateWalletInstructions(key);

  const p = getProviderByKey(key);
  if (!p) {
    if (String(key).toLowerCase() === "jupiter") {
      setStatus("Jupiter handoff selected. Use the QR or copy-link flow, then continue inside Jupiter Mobile.", "ok");
      return;
    }
    const missing = isMobileDevice()
      ? `⚠️ ${key.toUpperCase()} is not available in this browser. Open this page inside the wallet app.`
      : `⚠️ ${key.toUpperCase()} not detected. Use Connect wallet for auto-detect, or install the wallet extension and refresh.`;
    setStatus(missing, "warn");
    return;
  }
  setStatus(`Manual wallet selected: ${providerLabel(p)}`, "ok");
}

function updateDetectTags() {
  const setTag = (id, ok, textOk, textBad) => {
    const el = $(id);
    if (!el) return;
    el.textContent = ok ? textOk : textBad;
  };
  setTag("tag_geowallet", !!getGeoWallet(), "Detected", "Not found");
  setTag("tag_phantom", !!getPhantom(), "Detected", "Not found");
  setTag("tag_solflare", !!getSolflare(), "Detected", "Not found");
  setTag("tag_jupiter", !!getJupiter(), "Detected", "Handoff ready");
  setTag("tag_auto", !!getAutoProvider(), "Recommended", "Auto detect");
}

// ---------- Flow ----------
async function connectWallet() {
  // Only fall back to the copy-link mobile handoff when there's no real
  // Jupiter provider to connect to — a Jupiter extension detected via
  // Wallet Standard (getJupiter(), 2026-07-25) should connect normally like
  // any other wallet, not skip straight to "copy this link" every time.
  if (String(SELECTED_WALLET).toLowerCase() === "jupiter" && !getJupiter()) {
    openWalletBrowser("jupiter");
    return;
  }
  const provider = getProviderByKey(SELECTED_WALLET);
  if (!provider) {
    revealWalletPicker();
    return;
  }

  try {
    setStatus("Connecting…", "warn");
    const resp = await provider.connect({ onlyIfTrusted: false });
    const pubkey =
      resp?.publicKey?.toString?.() ||
      provider.publicKey?.toString?.() ||
      resp?.publicKey?.toBase58?.() ||
      provider.publicKey?.toBase58?.();

    if (pubkey) $("wallet").value = pubkey;
    persistVerifyContext({ wallet: pubkey || "" });
    wireProfileLinks();
    setStatus(pubkey ? `✅ Connected: ${pubkey}` : "✅ Connected", "ok");
  } catch (e) {
    setStatus("❌ Connect failed.", "bad");
    alert(`Connect failed: ${e?.message || e}`);
  }
}

async function getChallenge() {
  const btn = $("btnChallenge");
  btn.disabled = true;
  btn.textContent = "Generating…";

  try {
    const params = new URLSearchParams(window.location.search);
    const session = params.get("session");
    const app = params.get("app") || "mole";
    const wallet = $("wallet").value.trim();

    if (!session) {
      showNoSessionBanner();
      alert("Session missing/expired. Use the \"Verify with Discord\" button above to start a fresh session, then try again.");
      return;
    }
    if (!wallet) {
      alert("Connect your wallet first.");
      return;
    }

    const data = await api("/api/wallet/challenge", {
      method: "POST",
      body: JSON.stringify({ session, app, wallet }),
    });

    $("challengeBox").innerHTML = `<pre>${escapeHtml(data.message || "")}</pre><div class="muted" style="margin-top:8px;">Expires at: ${escapeHtml(data.expires_at || "—")}</div>`;
    $("message").value = data.message || "";
    $("btnSign").disabled = false;

    setStatus("Challenge generated. Next: sign it.", "ok");
  } catch (e) {
    setStatus("❌ Challenge failed.", "bad");
    alert(`Challenge failed: ${e?.message || e}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "🧾 Generate challenge";
  }
}

async function signMessage() {
  const provider = getProviderByKey(SELECTED_WALLET);
  if (!provider) {
    revealWalletPicker();
    return;
  }

  const msg = $("message").value;
  if (!msg) {
    alert("Generate a challenge first.");
    return;
  }

  if (typeof provider.signMessage !== "function") {
    alert("This wallet provider doesn't support message signing in this context. Try a different wallet.");
    return;
  }

  const btn = $("btnSign");
  btn.disabled = true;
  btn.textContent = "Signing…";

  try {
    if (!provider.publicKey) await provider.connect({ onlyIfTrusted: false });

    const pubkey =
      provider.publicKey?.toString?.() ||
      provider.publicKey?.toBase58?.() ||
      null;

    if (pubkey) $("wallet").value = pubkey;

    const encoded = new TextEncoder().encode(msg);
    const signed = await provider.signMessage(encoded, "utf8");

    // Most providers return { signature: Uint8Array, publicKey: ... }
    const sigBytesRaw = signed?.signature;
    const sigBytes =
      sigBytesRaw instanceof Uint8Array
        ? sigBytesRaw
        : Uint8Array.from(sigBytesRaw || []);

    if (sigBytes.length !== 64) {
      throw new Error(`unexpected_signature_length:${sigBytes.length}`);
    }

    $("signature").value = JSON.stringify(Array.from(sigBytes));
    setStatus(`✅ Signed with ${providerLabel(provider)}`, "ok");
  } catch (e) {
    setStatus("❌ Sign failed.", "bad");
    alert(`Sign failed: ${e?.message || e}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "✍️ Sign message";
  }
}

async function verifyAndSync() {
  const wallet = $("wallet").value.trim();
  const signature = $("signature").value.trim();
  const message = $("message").value.replace(/\r\n/g, "\n");

  if (!wallet || !signature || !message) {
    alert("Wallet, signature, and message are required.");
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const session = params.get("session");
  const app = params.get("app") || "mole";

  if (!session) {
    showNoSessionBanner();
    alert("Session missing/expired. Use the \"Verify with Discord\" button above to start a fresh session, then try again.");
    return;
  }

  const btn = $("btnVerify");
  btn.disabled = true;
  btn.textContent = "Verifying…";

  try {
    const pushed = await api("/api/wallet/link", {
      method: "POST",
      body: JSON.stringify({ session, app, wallet, signature, message }),
    });

    persistVerifyContext({ session, app, wallet });
    wireProfileLinks();
    const profileHref = buildProfileHref();

    $("resultBox").innerHTML =
      `<div class="ok" style="font-weight:950;">✅ Wallet verified</div>` +
      `<div class="muted" style="margin-top:6px;line-height:1.6;">Your wallet ownership check is complete and your Discord roles are syncing now. Updates usually appear within about 10–30 seconds.</div>` +
      `<div style="margin-top:12px;"><a class="btn" href="${escapeHtml(profileHref)}">Open profile</a></div>`;

    const saved = $("savedWalletValue");
    if (saved) saved.textContent = wallet;
    setStatus("✅ Verification complete. Check Discord for role updates.", "ok");
  } catch (e) {
    setStatus("❌ Verify failed.", "bad");
    alert(`Verify failed: ${e?.message || e}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "✅ Verify & Sync Roles";
  }
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// ---------- boot ----------
window.addEventListener("DOMContentLoaded", () => {
  syncStoredSession();
  wireProfileLinks();
  if (!hasUsableSession()) showNoSessionBanner();
  // wallet tiles
  document.querySelectorAll(".walletTile").forEach((btn) => {
    btn.addEventListener("click", () => setSelectedWallet(btn.getAttribute("data-provider")));
  });

  // actions
  $("btnConnect")?.addEventListener("click", connectWallet);
  $("btnChallenge")?.addEventListener("click", getChallenge);
  $("btnSign")?.addEventListener("click", signMessage);
  $("btnVerify")?.addEventListener("click", verifyAndSync);

  updateDetectTags();
  wireMobileButtons();
  updateDesktopHandoff();

  const useSaved = $("btnUseSavedWallet");
  if (useSaved) useSaved.addEventListener("click", () => {
    const current = $("savedWalletValue");
    if (current) {
      $("wallet").value = current.textContent.trim();
      setStatus("Using the saved wallet on file. You can still connect a different wallet if you want to replace it.", "ok");
    }
  });

  const clearBtn = $("btnClearWalletInput");
  if (clearBtn) clearBtn.addEventListener("click", () => {
    $("wallet").value = "";
    $("signature").value = "";
    setStatus("Saved wallet cleared. Connect a wallet, generate a fresh challenge, sign, and verify.", "warn");
  });

  // default selection: auto-detect first; manual selection stays available as backup
  setSelectedWallet("auto");

  // refresh detection tags periodically (wallet installed after load)
  setInterval(updateDetectTags, 2000);
});
