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

  // The XL1 frame, in oxyon.io's shape: a quiet top bar (mark, name, a few doors) and the
  // specification plate as the footer. Every page ships the same header and footer as static
  // HTML, so nothing depends on this file; it re-renders both from this one config so they
  // cannot drift, and marks the current page.
  // Only real destinations: if a thing has no page, it has no link. External links are marked ↗.
  const DISCORD = 'https://discord.gg/dJ7rPhy333'
  const NAV = [
    { group: null, items: [{ label: 'Overview', href: '/xl1/' }] },
    // The producers and their dashboards are Oxyon's, and live on oxyon.io.
    { group: 'Infrastructure', items: [
      { label: 'Producers', href: 'https://oxyon.io/xl1/', external: true, top: true },
      { label: 'Windows producer', href: 'https://oxyon.io/xl1/windows/', external: true },
      { label: 'Pi producer', href: 'https://oxyon.io/xl1/rbpi3/', external: true },
      { label: 'Compare', href: 'https://oxyon.io/xl1/compare/', external: true },
      { label: 'Block race', href: 'https://oxyon.io/xl1/race/', external: true },
    ] },
    { group: 'Build', items: [
      { label: 'GeoHackers', href: '/xl1/geohackers/', top: true },
      { label: 'Arcade', href: '/xl1/arcade/', top: true },
      { label: 'CryptoSpades', href: '/xl1/crypto-spades/', top: true },
      { label: 'Verify', href: '/xl1/verify/', top: true },
      { label: 'Mole Spades', href: '/mole-hub/' },
    ] },
    { group: 'Tools', items: [
      { label: 'XL1 faucet', href: '/xl1/geohackers/#faucet' },
      { label: 'XL1 Explorer', href: 'https://explore.xyo.network/xl1/sequence', external: true },
      { label: 'Data feeds', href: 'https://github.com/LewSales/xl1-status-data', external: true },
      { label: 'Proofs', href: '/xl1/#proofs' },
    ] },
    { group: 'Learn', items: [
      { label: 'What is XL1?', href: '/xl1/#about' },
      { label: 'Run a producer', href: '/xl1/#run' },
      { label: 'Community', href: DISCORD, external: true },
      { label: 'oxyon.io', href: 'https://oxyon.io/', external: true },
    ] },
  ]
  const ALL = NAV.flatMap((g) => g.items)

  const normPath = (p) => {
    let path = String(p || '/').split('#')[0].split('?')[0]
    if (!path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path)) path += '/'
    return path
  }

  /** The nav item for a pathname: exact path match on internal, hash-free links; the longest wins. */
  function currentItem(pathname) {
    const here = normPath(pathname)
    let best = null
    for (const it of ALL) {
      if (it.external || it.href.includes('#')) continue
      const p = normPath(it.href)
      if ((here === p || (p !== '/xl1/' && here.startsWith(p))) && (!best || p.length > normPath(best.href).length)) best = it
    }
    return best
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const link = (it, cur) => `<a href="${esc(it.href)}"${it.external ? ' rel="noopener"' : ''}${it === cur ? ' aria-current="page"' : ''}>${esc(it.label)}${it.external ? '<span class="ext" aria-hidden="true">↗</span>' : ''}</a>`

  /** Inner HTML of <header class="nav">. */
  function navHtml(pathname) {
    const cur = currentItem(pathname)
    const top = ALL.filter((it) => it.top || it.href === '/xl1/')
    return `<a class="brand" href="/xl1/" aria-label="Oxyon XL1 overview">
      <img class="brand-mark" src="/xl1/shared/assets/logo-mark.png" srcset="/xl1/shared/assets/logo-mark.png 1x, /xl1/shared/assets/logo-mark@2x.png 2x" alt="" aria-hidden="true" width="28" height="28">
      OXYON<span class="brand-sub">XL1</span>
    </a>
    <nav aria-label="XL1">${top.map((it) => link(it, cur)).join('')}</nav>`
  }

  /** Inner HTML of the footer: the specification plate, with every destination grouped. */
  function plateHtml(pathname) {
    const cur = currentItem(pathname)
    const groups = NAV.filter((g) => g.group).map((g) => `<div><p class="plate-h">${esc(g.group)}</p>${g.items.map((it) => link(it, cur)).join('')}</div>`).join('')
    return `<div class="plate">
      <img class="plate-mark" src="/xl1/shared/assets/logo-mark.png" alt="" aria-hidden="true" width="26" height="26">
      <p class="plate-name">OXYON</p>
      <p class="plate-role">XL1 CONTROL CENTER&nbsp;&nbsp;·&nbsp;&nbsp;HOSTED ON WINLEW</p>
      <hr>
      <p class="plate-line">TRUTH IS ENGINEERED.</p>
      <p class="plate-line">EVERY DECISION DESERVES EVIDENCE.</p>
      <p class="plate-pillars">OBSERVE&nbsp;&nbsp;•&nbsp;&nbsp;LOCATE&nbsp;&nbsp;•&nbsp;&nbsp;VERIFY&nbsp;&nbsp;•&nbsp;&nbsp;CONNECT</p>
      <nav class="plate-groups" aria-label="All XL1 pages">${groups}</nav>
      <p class="plate-net" id="xl1-net" data-state="unknown" role="status" aria-live="polite"><span class="net-dot" aria-hidden="true"></span><span id="xl1-net-label">XL1 network</span></p>
      <p class="plate-copy">Independent community work, not affiliated with XYO Network. © <span id="year">2026</span> Oxyon</p>
    </div>`
  }

  let mounted = false
  function mount() {
    if (mounted || !document.body || !document.body.classList.contains('xl1-shell')) return
    mounted = true
    const header = document.querySelector('body > header.nav')
    if (!header) return // a page still on the old frame: leave it alone
    const footer = document.querySelector('body > footer')
    if (header) header.innerHTML = navHtml(location.pathname)
    if (footer) footer.innerHTML = plateHtml(location.pathname)
    const year = document.getElementById('year')
    if (year) year.textContent = new Date().getFullYear()

    // Sections fade in once, as on oxyon.io; skipped for reduced motion. Hidden only after this
    // runs (html.js), so without JavaScript everything shows.
    document.documentElement.classList.add('js')
    const targets = document.querySelectorAll('.reveal')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || !('IntersectionObserver' in window)) targets.forEach((t) => t.classList.add('in'))
    else {
      const io = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
      }), { threshold: 0.1 })
      targets.forEach((t) => { if (t.getBoundingClientRect().top < window.innerHeight) t.classList.add('in'); else io.observe(t) })
    }

    // Network status comes only from telemetry the page already fetched (observatory.js
    // dispatches it). The shell never fetches anything itself.
    window.addEventListener('xl1:network', (e) => {
      const d = e.detail || {}
      const net = document.getElementById('xl1-net'), label = document.getElementById('xl1-net-label')
      if (!net || !label) return
      net.dataset.state = d.state || 'unknown'
      label.textContent = { online: 'XL1 network · online', stale: 'XL1 network · stale', offline: 'XL1 network · no telemetry', unknown: 'XL1 network · unknown' }[d.state] || 'XL1 network'
    })
  }

  return { NAV, DISCORD, normPath, currentItem, navHtml, plateHtml, mount }
})
