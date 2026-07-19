// WinLEW Contribute — sends a real WinLEW transfer from the connected
// wallet to one of the Dev/Faucet/Burn reserves. The server builds the exact
// transaction (right destination, right amount, right decimals); the wallet
// signs+sends it; the server independently re-verifies the confirmed result
// on-chain before recording anything — see src/mole/contributions.js. Never
// trusts a client-claimed amount.
const { hubApiFetch, walletLogin, setConnectedUi, getAuth, getCachedWallet, refreshWalletBalance, connectHubWalletProvider } = window.WinLEWAuth;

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

function setStatus(card, message, kind) {
  const el = card.querySelector('[data-status]');
  if (!el) return;
  el.textContent = message || '';
  el.className = `statusLine${kind ? ` ${kind}` : ''}`;
}

// Best-effort — a client-side failure (e.g. the wallet itself blocking the
// request) never reaches the server any other way, so this is the only way
// to get it into the same Discord channel /api/contribute/confirm logs to.
// Never blocks or delays the UI error message on this call's outcome.
function logClientError(cause, stage, message) {
  try {
    const auth = getAuth();
    void hubApiFetch('/api/contribute/log-client-error', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: auth.session || '', cause, stage, message: String(message || '').slice(0, 500) }),
    });
  } catch {
    // logging is not allowed to break the contribution flow
  }
}

// Phantom throws an opaque "Unexpected error" when its security scanner
// hard-blocks a request (the red "This dApp could be malicious" screen — a
// domain-reputation false positive on winlew.co, reported to
// review@phantom.com 2026-07-19). Shown raw, that string reads as a WinLEW
// bug, so translate it — and plain user-cancellations — into honest
// messages. Everything else stays verbatim for real debugging.
function friendlyWalletError(error, stage) {
  const message = String(error?.message || '');
  if (error?.code === 4001 || /user rejected|rejected the request/i.test(message)) {
    return 'Cancelled in your wallet — nothing was sent.';
  }
  if (stage === 'sign_and_send' && /unexpected error/i.test(message)) {
    return 'Your wallet\'s security scanner blocked this request — a false positive while winlew.co is still new to it. The domain is under review with the wallet provider; every reserve address is publicly verifiable at winlew.co/transparency/. Please try again once the review completes.';
  }
  return message || 'Something went wrong. Try again.';
}

// ── Contribution flow ────────────────────────────────────────────────────
async function submitContribution(card, cause, amount) {
  const btn = card.querySelector('[data-contribute]');
  const auth = getAuth();
  if (!auth.session) {
    setStatus(card, 'Connect your wallet first — click "Connect wallet" up top.', 'error');
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    setStatus(card, 'Pick a preset or enter a custom amount first.', 'error');
    return;
  }
  if (!window.solanaWeb3) {
    setStatus(card, 'Wallet library still loading — try again in a second.', 'error');
    return;
  }

  btn.disabled = true;
  let stage = 'connect_wallet';
  setStatus(card, 'Building transaction…');
  try {
    const connected = await connectHubWalletProvider();
    if (!connected || !connected.provider) throw new Error('No compatible Solana wallet found');

    stage = 'build';
    const buildRes = await hubApiFetch('/api/contribute/build', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: auth.session, cause, amountWinlew: amount }),
    });
    const buildData = await buildRes.json();
    if (!buildRes.ok || !buildData.ok) throw new Error(buildData.error || 'build_failed');

    setStatus(card, 'Approve the transaction in your wallet…');
    const raw = Uint8Array.from(atob(buildData.transactionBase64), (c) => c.charCodeAt(0));
    const transaction = window.solanaWeb3.Transaction.from(raw);

    stage = 'sign_and_send';
    const { signature } = await connected.provider.signAndSendTransaction(transaction);

    stage = 'confirm';
    setStatus(card, 'Confirming on-chain…');
    const confirmRes = await hubApiFetch('/api/contribute/confirm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ session: auth.session, cause, signature }),
    });
    const confirmData = await confirmRes.json();
    if (!confirmRes.ok || !confirmData.ok) throw new Error(confirmData.error || 'confirm_failed');

    setStatus(card, `✅ Contributed ${confirmData.amount.toLocaleString()} WinLEW — thank you!`, 'ok');
    void loadLeaderboard(activeCause);
  } catch (error) {
    console.warn('[contribute] flow failed:', error);
    setStatus(card, `⚠️ ${friendlyWalletError(error, stage)}`, 'error');
    // Always log the RAW message — the friendly translation would hide
    // exactly the diagnostic detail this Discord log exists to capture.
    logClientError(cause, stage, error?.message || error);
  } finally {
    btn.disabled = false;
  }
}

function wireCauseCard(card) {
  const cause = card.dataset.cause;
  const presetButtons = [...card.querySelectorAll('[data-amount]')];
  const customInput = card.querySelector('[data-custom-amount]');
  let selectedAmount = null;

  presetButtons.forEach((presetBtn) => {
    presetBtn.addEventListener('click', () => {
      presetButtons.forEach((b) => b.classList.remove('active'));
      presetBtn.classList.add('active');
      customInput.value = '';
      selectedAmount = Number(presetBtn.dataset.amount);
    });
  });
  customInput.addEventListener('input', () => {
    presetButtons.forEach((b) => b.classList.remove('active'));
    selectedAmount = customInput.value ? Number(customInput.value) : null;
  });

  card.querySelector('[data-contribute]').addEventListener('click', () => {
    void submitContribution(card, cause, selectedAmount);
  });

  return { presetButtons, customInput, setAmount: (amount) => {
    const match = presetButtons.find((b) => Number(b.dataset.amount) === amount);
    if (match) {
      match.click();
    } else {
      customInput.value = amount;
      selectedAmount = amount;
    }
  } };
}

// ── Clout leaderboard ────────────────────────────────────────────────────
let activeCause = '';
async function loadLeaderboard(cause) {
  const wrap = document.getElementById('cloutTableWrap');
  if (wrap) wrap.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const res = await hubApiFetch(`/api/contribute/leaderboard?cause=${encodeURIComponent(cause || '')}&limit=25`);
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'leaderboard_failed');
    const entries = data.entries || [];
    if (!wrap) return;
    if (!entries.length) {
      wrap.innerHTML = '<div class="emptyRow" style="padding:22px 0;">No contributions yet — be the first.</div>';
      return;
    }
    const rows = entries.map((entry, i) => {
      const rank = i + 1;
      const nameHtml = `${esc(entry.name)}${entry.masked ? ' <span class="muted" style="font-size:11px;">(unverified)</span>' : ''}`;
      return `<tr class="${entry.masked ? 'masked' : ''}">
        <td><span class="${rankClass(rank)}">${rank}</span></td>
        <td>${nameHtml}</td>
        <td class="num">${Number(entry.total).toLocaleString(undefined, { maximumFractionDigits: 2 })} WinLEW</td>
        <td class="num">${entry.contributions}</td>
      </tr>`;
    }).join('');
    wrap.innerHTML = `<table><thead><tr><th>#</th><th>Contributor</th><th class="num">Total</th><th class="num">Count</th></tr></thead><tbody>${rows}</tbody></table>`;
  } catch (e) {
    console.warn('[contribute] leaderboard load failed:', e);
    if (wrap) wrap.innerHTML = '<p class="muted">⚠️ Could not load the leaderboard right now.</p>';
  }
}

// ── External growth links (Jupiter/Streamflow/Raydium) ──────────────────
// These are third-party programs — there's no reserve wallet of ours to
// verify a transfer against, so clicking "Open" just reveals the reminder
// to come back and submit the resulting address for manual review.
function wireExternalLinks() {
  document.querySelectorAll('[data-external-open]').forEach((link) => {
    link.addEventListener('click', () => {
      const card = link.closest('.externalCard');
      card?.querySelector('[data-external-reminder]')?.classList.add('show');
      const linkId = card?.dataset.link;
      const select = document.querySelector('[data-external-platform]');
      if (linkId && select) select.value = linkId;
    });
  });

  const submitBtn = document.querySelector('[data-external-submit]');
  if (!submitBtn) return;
  const statusEl = document.querySelector('[data-external-status]');
  const setExternalStatus = (message, kind) => {
    if (!statusEl) return;
    statusEl.textContent = message || '';
    statusEl.className = `statusLine${kind ? ` ${kind}` : ''}`;
  };

  submitBtn.addEventListener('click', async () => {
    const auth = getAuth();
    if (!auth.session) {
      setExternalStatus('Connect your wallet first — click "Connect wallet" up top.', 'error');
      return;
    }
    const linkId = document.querySelector('[data-external-platform]')?.value;
    const address = document.querySelector('[data-external-address]')?.value.trim();
    const note = document.querySelector('[data-external-note]')?.value.trim();
    if (!address) {
      setExternalStatus('Paste the resulting contract/lock address first.', 'error');
      return;
    }
    submitBtn.disabled = true;
    setExternalStatus('Submitting…');
    try {
      const res = await hubApiFetch('/api/contribute/external-submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ session: auth.session, linkId, address, note }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'submit_failed');
      setExternalStatus('✅ Submitted — thanks! A maintainer will verify it on-chain and add it to Transparency if confirmed.', 'ok');
      const addressInput = document.querySelector('[data-external-address]');
      const noteInput = document.querySelector('[data-external-note]');
      if (addressInput) addressInput.value = '';
      if (noteInput) noteInput.value = '';
    } catch (error) {
      console.warn('[contribute] external submission failed:', error);
      setExternalStatus(`⚠️ ${error?.message || 'Something went wrong. Try again.'}`, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function wireLeaderboardTabs() {
  const container = document.querySelector('[data-tabs="clout"]');
  if (!container) return;
  container.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeCause = btn.dataset.cause || '';
      void loadLeaderboard(activeCause);
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const cards = [...document.querySelectorAll('.causeCard')].map(wireCauseCard);
  wireLeaderboardTabs();
  wireExternalLinks();
  void loadLeaderboard('');

  // Deep-link prefill: /contribute/?cause=burn&amount=100000 (used by the
  // Burn page's Contribute presets).
  const params = new URLSearchParams(window.location.search);
  const deepCause = params.get('cause');
  const deepAmount = Number(params.get('amount'));
  if (deepCause) {
    const card = document.querySelector(`.causeCard[data-cause="${CSS.escape(deepCause)}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (Number.isFinite(deepAmount) && deepAmount > 0) {
        const idx = [...document.querySelectorAll('.causeCard')].indexOf(card);
        if (idx >= 0) cards[idx].setAmount(deepAmount);
      }
    }
  }

  const notice = document.getElementById('walletNotice');
  if (notice) {
    if (getAuth().session) notice.textContent = '';
    else notice.textContent = 'Connect your wallet above to contribute — it must be the same wallet linked to your Discord account.';
  }
});

function wireNavWalletConnect() {
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => {
    walletLogin({ triggerBtn: e.currentTarget, onSuccess: () => window.location.reload() });
  });
  if (getAuth().session) setConnectedUi(getCachedWallet() || 'connected');
  refreshWalletBalance();
}
document.addEventListener('DOMContentLoaded', wireNavWalletConnect);
