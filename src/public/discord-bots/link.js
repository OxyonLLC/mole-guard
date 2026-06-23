const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function toBase58(bytes) {
  let digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      const x = digits[j] * 256 + carry;
      digits[j] = x % 58;
      carry = (x / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  // leading zeros
  for (let k = 0; k < bytes.length && bytes[k] === 0; k++) digits.push(0);
  return digits.reverse().map(d => ALPHABET[d]).join("");
}

async function api(path, opts = {}) {
  const r = await fetch(path, {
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

function getPhantom() {
  const provider = window?.solana;
  if (!provider || !provider.isPhantom) return null;
  return provider;
}

function setStatus(msg) {
  const el = $("walletStatus");
  if (el) el.textContent = msg;
}

async function connectWallet() {
  const phantom = getPhantom();
  if (!phantom) {
    alert("Phantom not detected. Install Phantom and refresh.");
    return;
  }

  try {
    const resp = await phantom.connect({ onlyIfTrusted: false });
    const pubkey = resp?.publicKey?.toString?.() || phantom.publicKey?.toString?.();
    if (pubkey) $("wallet").value = pubkey;
    setStatus(pubkey ? `✅ Connected: ${pubkey}` : "✅ Connected");
  } catch (e) {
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
if (!session) {
  alert("Session missing/expired. Please restart from the Discord verification link.");
  return;
}
    const app = params.get("app") || "mole";
    const wallet = $("wallet").value.trim();

    if (!session) throw new Error("missing_session");

    const data = await api(`/api/wallet/challenge`, {
      method: "POST",
      body: JSON.stringify({ session, app, wallet }),
    });

    $("challengeBox").innerHTML =
      `<pre>${data.message}</pre><p class="muted">Expires at: ${data.expires_at}</p>`;

    $("message").value = data.message || "";
    $("btnSign").disabled = false;
  } catch (e) {
    alert(`Challenge failed: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Generate challenge";
  }
}


async function signWithPhantom() {
  const phantom = getPhantom();
  if (!phantom) {
    alert("Phantom not detected. Install Phantom and refresh.");
    return;
  }

  const msg = $("message").value;
  if (!msg) {
    alert("Generate a challenge first.");
    return;
  }

  const btn = $("btnSign");
  btn.disabled = true;
  btn.textContent = "Signing…";

  try {
    // Ensure connected
    if (!phantom.publicKey) await phantom.connect({ onlyIfTrusted: false });
    const pubkey = phantom.publicKey?.toString?.();
    if (pubkey) $("wallet").value = pubkey;

    const encoded = new TextEncoder().encode(msg);
    const signed = await phantom.signMessage(encoded, "utf8");

    // Phantom returns signature as Uint8Array
const sigBytesRaw = signed?.signature;
const sigBytes = sigBytesRaw instanceof Uint8Array ? sigBytesRaw : Uint8Array.from(sigBytesRaw || []);

if (sigBytes.length !== 64) {
  throw new Error(`unexpected_signature_length:${sigBytes.length}`);
}

// Store as JSON array string (backend decodeSignature already supports this)
$("signature").value = JSON.stringify(Array.from(sigBytes));
setStatus("✅ Signed with Phantom");



  } catch (e) {
    alert(`Sign failed: ${e?.message || e}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign with Phantom";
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
if (!session) {
  alert("Session missing/expired. Please restart from the Discord verification link.");
  return;
}
  const app = params.get("app") || "mole";

  const btn = $("btnVerify");
  btn.disabled = true;
  btn.textContent = "Verifying…";

  try {
    const pushed = await api("/api/wallet/link", {
  method: "POST",
  body: JSON.stringify({ session, app, wallet, signature, message }),
});

$("resultBox").innerHTML =
  `<p class="ok">✅ Verified! Roles may take ~10–30s to update.</p>` +
  `<details style="margin-top:10px"><summary>Debug</summary><pre>${JSON.stringify(pushed, null, 2)}</pre></details>`;

  } catch (e) {
    alert(`Verify failed: ${e.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Verify & Sync Roles";
  }
}

window.addEventListener("DOMContentLoaded", () => {
  $("btnConnect")?.addEventListener("click", connectWallet);
  $("btnChallenge")?.addEventListener("click", getChallenge);
  $("btnSign")?.addEventListener("click", signWithPhantom);
  $("btnVerify")?.addEventListener("click", verifyAndSync);

  // Disable sign until challenge exists
  if ($("btnSign")) $("btnSign").disabled = true;
});
