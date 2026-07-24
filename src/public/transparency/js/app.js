// WinLEW Transparency Center — fetches /api/transparency/status and renders
// exactly what the backend returns, per-component. If one component's RPC
// lookup failed, that one card shows "temporarily unavailable" — it never
// falls back to a hardcoded or zeroed number. See src/mole/solana.js and
// the /api/transparency/status route in src/mole/web.js for where every
// figure actually comes from.
const { hubApiFetch, walletLogin, setConnectedUi, getAuth, getCachedWallet, refreshWalletBalance } = window.WinLEWAuth;

function fmtNumber(n, opts) {
  return Number(n || 0).toLocaleString('en-US', opts || { maximumFractionDigits: 2 });
}

function short(addr) {
  const s = String(addr || '');
  return s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s;
}

function renderComponent(component) {
  const el = document.createElement('div');
  el.className = 'component';
  el.id = `component-${component.id}`;

  const explorerLinks = [`<a class="btn" href="https://solscan.io/account/${encodeURIComponent(component.address)}" target="_blank" rel="noreferrer noopener">Solscan ↗</a>`];
  if (component.links) {
    if (component.links.raydium) explorerLinks.push(`<a class="btn" href="${component.links.raydium}" target="_blank" rel="noreferrer noopener">Raydium ↗</a>`);
    if (component.links.dexscreener) explorerLinks.push(`<a class="btn" href="${component.links.dexscreener}" target="_blank" rel="noreferrer noopener">DexScreener ↗</a>`);
    if (component.links.burnCenter) explorerLinks.push(`<a class="btn" href="${component.links.burnCenter}">🔥 Burn Center →</a>`);
    if (component.links.contribute) explorerLinks.push(`<a class="btn" href="${component.links.contribute}">🤝 Contribute →</a>`);
  }

  // .sol name chips + "Held by" identity row — server-supplied (see
  // TRANSPARENCY_COMPONENTS in src/mole/web.js), same disclosure pattern as
  // /contribute/'s cause cards. Internal links stay same-tab; external open new.
  const solChips = (component.sol || [])
    .map((name) => `<code class="solChip" title="Resolves on-chain to this component's address">${name}</code>`)
    .join('');
  const heldByLinks = (component.heldBy || [])
    .map((who) => who.url.startsWith('http')
      ? `<a href="${who.url}" target="_blank" rel="noreferrer noopener">${who.label}</a>`
      : `<a href="${who.url}">${who.label}</a>`)
    .join(' · ');
  const whoHtml = heldByLinks ? `<div class="compWho">Held by ${heldByLinks}</div>` : '';

  let statsHtml = '';
  if (component.ok === false) {
    statsHtml = `<p class="compError">⚠️ Couldn't load live data for this component right now (a Solana RPC call didn't respond in time). This is a transient lookup issue, not a claim the component doesn't exist — try refreshing.</p>`;
  } else if (component.kind === 'program') {
    statsHtml = `
      <div class="compStats">
        <div class="statBox"><div class="statVal">${component.exists ? '✅ Confirmed' : '❌ Not found'}</div><div class="statLbl">On-chain account</div></div>
        <div class="statBox"><div class="statVal">${fmtNumber(component.solBalance, { maximumFractionDigits: 4 })}</div><div class="statLbl">SOL balance</div></div>
      </div>
      <p class="muted" style="margin-top:10px;font-size:13px;">Full liquidity composition (WinLEW + SOL reserves) is parsed correctly by DexScreener already — linked below — rather than re-implemented here.</p>`;
  } else {
    statsHtml = `
      <div class="compStats">
        <div class="statBox"><div class="statVal">${fmtNumber(component.winlewBalance)}</div><div class="statLbl">$WinLEW</div></div>
        <div class="statBox"><div class="statVal">${fmtNumber(component.solBalance, { maximumFractionDigits: 4 })}</div><div class="statLbl">SOL</div></div>
      </div>`;
  }

  const trustBadge = component.ok === false
    ? '<span class="trustBadge warn">⚠️ Unavailable</span>'
    : '<span class="trustBadge">✅ Verified</span>';

  el.innerHTML = `
    <div class="compHead">
      <h3><span class="compIcon">${component.icon || ''}</span> ${component.label}</h3>
      ${trustBadge}
    </div>
    <p class="compPurpose muted">${component.purpose}</p>
    ${whoHtml}
    ${statsHtml}
    <div class="addrRow">
      ${solChips}
      <code title="${component.address}">${short(component.address)}</code>
      <button class="btn" type="button" data-copy="${component.address}">📋 Copy</button>
    </div>
    <div class="compLinks">${explorerLinks.join('')}</div>
  `;
  return el;
}

function wireCopyButtons(root) {
  root.querySelectorAll('button[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        const original = btn.textContent;
        btn.textContent = '✅ Copied';
        setTimeout(() => { btn.textContent = original; }, 1500);
      } catch (e) {
        console.warn('[transparency] copy failed:', e);
      }
    });
  });
}

function renderCommunityLiquidityRow(event) {
  const date = event.dateIso ? new Date(event.dateIso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
  return `
    <tr>
      <td>${date}</td>
      <td>${event.discordHandle || '—'}</td>
      <td><code title="${event.wallet}">${short(event.wallet)}</code></td>
      <td>${fmtNumber(event.winlewAmountDisplay)}</td>
      <td><a href="${event.explorerUrl}" target="_blank" rel="noreferrer noopener">Solscan ↗</a></td>
    </tr>`;
}

function renderCommunityLiquidity(communityLiquidity) {
  const body = document.getElementById('communityLiquidityBody');
  const events = communityLiquidity?.events || [];
  if (body) {
    body.innerHTML = events.length
      ? events.map(renderCommunityLiquidityRow).join('')
      : '<tr><td colspan="5" class="muted">No community liquidity contributions on record yet.</td></tr>';
  }

  const summary = communityLiquidity?.summary || [];
  const totalWinlew = summary.reduce((sum, row) => sum + Number(row.totalWinlewDisplay || 0), 0);
  const totalSolLamports = summary.reduce((sum, row) => sum + Number(row.totalSolLamports || 0), 0);

  const statProviders = document.getElementById('lpStatProviders');
  if (statProviders) statProviders.textContent = summary.length || '—';
  const statWinlew = document.getElementById('lpStatWinlew');
  if (statWinlew) statWinlew.textContent = fmtNumber(totalWinlew);
  const statSol = document.getElementById('lpStatSol');
  if (statSol) statSol.textContent = fmtNumber(totalSolLamports / 1e9, { maximumFractionDigits: 4 });
}

async function loadTransparencyStatus() {
  try {
    const res = await hubApiFetch('/api/transparency/status');
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'transparency_status_failed');

    // Token / mint card
    document.getElementById('mintLoading')?.classList.add('hidden');
    if (data.mint && !data.mint.error) {
      document.getElementById('mintData')?.classList.remove('hidden');
      document.getElementById('mintSupply').textContent = fmtNumber(data.mint.supply);
      document.getElementById('mintDecimalsStat').textContent = data.mint.decimals ?? '—';
      document.getElementById('mintAuthorityStat').textContent = data.mint.mintAuthority ? short(data.mint.mintAuthority) : 'Renounced';
      document.getElementById('freezeAuthorityStat').textContent = data.mint.freezeAuthority ? short(data.mint.freezeAuthority) : 'None';
      const heroAuthority = document.getElementById('heroMintAuthority');
      if (heroAuthority) heroAuthority.textContent = data.mint.mintAuthority ? 'Active' : 'Renounced';
      const heroSupply = document.getElementById('heroTotalSupply');
      if (heroSupply) heroSupply.textContent = fmtNumber(data.mint.supply);
    } else {
      const loading = document.getElementById('mintLoading');
      if (loading) { loading.textContent = "⚠️ Couldn't load live supply data right now — try refreshing."; loading.classList.remove('hidden'); }
    }

    // One card per ecosystem component
    const grid = document.getElementById('componentGrid');
    if (grid) {
      grid.innerHTML = '';
      (data.components || []).forEach((component) => grid.appendChild(renderComponent(component)));
      wireCopyButtons(grid);
    }
    const heroCount = document.getElementById('heroComponentCount');
    if (heroCount) heroCount.textContent = (data.components || []).length || '—';
    const heroVerified = document.getElementById('heroVerifiedNow');
    if (heroVerified) heroVerified.textContent = (data.components || []).filter((c) => c.ok !== false).length;

    renderCommunityLiquidity(data.communityLiquidity);
    wireCopyButtons(document);
  } catch (e) {
    console.warn('[transparency] status load failed:', e);
    const grid = document.getElementById('componentGrid');
    if (grid) grid.innerHTML = '<div class="box"><p class="compError">⚠️ Couldn\'t reach the transparency data right now. Try refreshing in a moment.</p></div>';
  }
}

document.addEventListener('DOMContentLoaded', loadTransparencyStatus);

function wireNavWalletConnect() {
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => {
    walletLogin({ triggerBtn: e.currentTarget, onSuccess: () => window.location.reload() });
  });
  if (getAuth().session) setConnectedUi(getCachedWallet() || 'connected');
  refreshWalletBalance();
}
document.addEventListener('DOMContentLoaded', wireNavWalletConnect);
