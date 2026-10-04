(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  root.XL1Shell = api
  if (typeof document !== 'undefined' && document.documentElement) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.mount())
    else api.mount()
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  // One navigation config for every XL1 page. Only real destinations: if a thing has no page,
  // it has no link. External links open in a new tab and are marked ↗.
  const DISCORD = 'https://discord.gg/dJ7rPhy333'
  const NAV = [
    { group: null, items: [{ icon: '⌂', label: 'Overview', href: '/xl1/' }] },
    // The producers and their dashboards are Oxyon's, and live on oxyon.io now.
    { group: 'Infrastructure · Oxyon', items: [
      { icon: '◆', label: 'Oxyon on XL1', href: 'https://oxyon.io/xl1/', external: true },
      { icon: '🖥️', label: 'Windows Producer', href: 'https://oxyon.io/xl1/windows/', external: true },
      { icon: '🍓', label: 'Pi Producer', href: 'https://oxyon.io/xl1/rbpi3/', external: true },
      { icon: '⚔️', label: 'Compare', href: 'https://oxyon.io/xl1/compare/', external: true },
      { icon: '🏁', label: 'Block Race', href: 'https://oxyon.io/xl1/race/', external: true },
    ] },
    { group: 'Build', items: [
      { icon: '🌎', label: 'GeoHackers', href: '/xl1/geohackers/' },
      { icon: '♠️', label: 'CryptoSpades', href: '/xl1/crypto-spades/' },
      { icon: '🐹', label: 'Mole Spades', href: '/mole-hub/' },
      { icon: '🎮', label: 'Arcade', href: '/xl1/arcade/' },
      { icon: '🔐', label: 'Verify', href: '/xl1/verify/' },
    ] },
    { group: 'Tools', items: [
      { icon: '🚰', label: 'XL1 Faucet', href: '/xl1/geohackers/#faucet' },
      { icon: '🔎', label: 'XL1 Explorer', href: 'https://explore.xyo.network/xl1/sequence', external: true },
      { icon: '📡', label: 'Data feeds', href: 'https://github.com/LewSales/xl1-status-data', external: true },
      { icon: '🧾', label: 'Proofs', href: '/xl1/#proofs' },
    ] },
    { group: 'Learn', items: [
      { icon: '📖', label: 'What is XL1?', href: '/xl1/#about' },
      { icon: '⚙️', label: 'Run a producer', href: '/xl1/#run' },
      { icon: '💬', label: 'WinLEW Discord', href: DISCORD, external: true },
    ] },
  ]

  const normPath = (p) => {
    let path = String(p || '/').split('#')[0].split('?')[0]
    if (!path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path)) path += '/'
    return path
  }

  /** The nav item for a pathname: exact path match on internal, hash-free links; the longest wins. */
  function currentItem(pathname) {
    const here = normPath(pathname)
    let best = null
    for (const g of NAV) for (const it of g.items) {
      if (it.external || it.href.includes('#')) continue
      const p = normPath(it.href)
      if ((here === p || (p !== '/xl1/' && here.startsWith(p))) && (!best || p.length > normPath(best.href).length)) best = it
    }
    return best
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

  function sideHtml(pathname) {
    const cur = currentItem(pathname)
    const groups = NAV.map((g) => `<div class="grp">${g.group ? `<h2 class="grp-h">${esc(g.group)}</h2>` : ''}${g.items.map((it) => {
      const attrs = it.external ? ' target="_blank" rel="noopener"' : ''
      const current = it === cur ? ' aria-current="page"' : ''
      return `<a class="item" href="${esc(it.href)}"${attrs}${current}><span class="ico" aria-hidden="true">${it.icon}</span><span>${esc(it.label)}</span>${it.external ? '<span class="ext" aria-hidden="true">↗</span><span class="sr-only" style="position:absolute;left:-9999px"> (opens in a new tab)</span>' : ''}</a>`
    }).join('')}</div>`).join('')
    return `<a class="side-brand" href="/xl1/"><span class="mark" aria-hidden="true">◆</span> XL1 <small>Control Center</small></a>
      <nav aria-label="XL1">${groups}</nav>
      <div class="side-foot"><div class="net" id="xl1-net" data-state="unknown" role="status" aria-live="polite"><span class="net-dot" aria-hidden="true"></span><span id="xl1-net-label">XL1 network</span></div>
        <div class="side-note" id="xl1-net-note">Status appears on pages that read producer telemetry.</div>
        <div class="side-note">Built by the team behind WinLEW and <a href="https://oxyon.io/" target="_blank" rel="noopener">Oxyon</a>. Independent community work, not affiliated with XYO Network.</div></div>`
  }

  let mounted = false
  function mount() {
    if (mounted || !document.body || !document.body.classList.contains('xl1-shell')) return
    mounted = true
    document.documentElement.classList.add('xl1-js')
    const side = document.createElement('aside')
    side.className = 'xl1-side'; side.id = 'xl1-side'; side.setAttribute('aria-label', 'XL1 navigation')
    side.innerHTML = sideHtml(location.pathname)
    const top = document.createElement('div')
    top.className = 'xl1-top'
    top.innerHTML = '<a href="/xl1/"><span class="mark" aria-hidden="true">◆</span> XL1</a><button type="button" aria-controls="xl1-side" aria-expanded="false" aria-label="Open XL1 menu">☰</button>'
    const scrim = document.createElement('div')
    scrim.className = 'xl1-scrim'
    document.body.prepend(scrim); document.body.prepend(side); document.body.prepend(top)

    const button = top.querySelector('button')
    const mobile = () => window.matchMedia('(max-width: 1023.98px)').matches
    const links = () => [...side.querySelectorAll('a')]
    let lastFocus = null
    // Off-screen drawer links must not be reachable by Tab on mobile until it opens.
    const syncInert = () => { if (mobile() && !side.classList.contains('open')) side.setAttribute('inert', ''); else side.removeAttribute('inert') }
    const setOpen = (open) => {
      side.classList.toggle('open', open); scrim.classList.toggle('open', open)
      syncInert() // before moving focus: an inert drawer cannot take it
      document.documentElement.classList.toggle('xl1-drawer-open', open)
      button.setAttribute('aria-expanded', String(open)); button.setAttribute('aria-label', open ? 'Close XL1 menu' : 'Open XL1 menu')
      button.textContent = open ? '✕' : '☰'
      if (open) { lastFocus = document.activeElement; (side.querySelector('[aria-current="page"]') || links()[0])?.focus() }
      else if (lastFocus) { lastFocus.focus(); lastFocus = null }
    }
    button.addEventListener('click', () => { setOpen(!side.classList.contains('open')) })
    scrim.addEventListener('click', () => setOpen(false))
    side.addEventListener('click', (e) => { if (e.target.closest('a') && mobile()) setOpen(false) })
    document.addEventListener('keydown', (e) => {
      if (!side.classList.contains('open')) return
      if (e.key === 'Escape') { setOpen(false); return }
      if (e.key !== 'Tab') return
      const f = [button, ...links()], i = f.indexOf(document.activeElement)
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus() }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus() }
    })
    window.matchMedia('(max-width: 1023.98px)').addEventListener?.('change', () => { if (!mobile()) setOpen(false); syncInert() })
    syncInert()

    // Network status comes only from telemetry the page already fetched (observatory.js
    // dispatches it). The shell never fetches anything itself.
    window.addEventListener('xl1:network', (e) => {
      const d = e.detail || {}
      const net = document.getElementById('xl1-net'), label = document.getElementById('xl1-net-label'), note = document.getElementById('xl1-net-note')
      if (!net || !label) return
      net.dataset.state = d.state || 'unknown'
      label.textContent = { online: 'XL1 network · online', stale: 'XL1 network · stale', offline: 'XL1 network · no telemetry', unknown: 'XL1 network · unknown' }[d.state] || 'XL1 network'
      if (note) note.textContent = d.note || ''
    })
  }

  return { NAV, DISCORD, normPath, currentItem, sideHtml, mount }
})
