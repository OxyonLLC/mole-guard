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
  return null;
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

  // fallback to GeoWallet / solflare / phantom
  return getGeoWallet() || getPhantom() || getSolflare() || null;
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
  const url = canonicalVerifyUrl();
  const input = $("handoffLink");
  if (input) input.value = url;
  const qr = $("handoffQr");
  if (qr) qr.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`;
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
  setTag("tag_jupiter", true, "Handoff ready", "Handoff ready");
  setTag("tag_auto", !!getAutoProvider(), "Recommended", "Auto detect");
}

// ---------- Flow ----------
async function connectWallet() {
  if (String(SELECTED_WALLET).toLowerCase() === "jupiter") {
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
      alert("Session missing/expired. Please restart from the Discord verification link.");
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
    alert("Session missing/expired. Please restart from the Discord verification link.");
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
