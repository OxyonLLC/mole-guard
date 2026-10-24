(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  root.XL1Onboarding = api
  if (typeof document !== 'undefined' && document.documentElement) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.mount())
    else api.mount()
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  // "New to XL1? Start here" (2026-10-24 onboarding sprint): the three-step guide on /xl1/arcade/
  // (get a wallet, connect and verify, play and earn). It opens for a first-time visitor, stays
  // closed once someone closes it or their wallet is verified, and never connects or installs
  // anything by itself: every step is a link the visitor chooses. The preference is one
  // localStorage key, and the page works the same without it (private windows, blocked storage).
  const KEY = 'wl.xl1.start'

  /** Which wallet options to show first, from the user agent. Every option stays one tap away. */
  function platformOf(ua) {
    const s = String(ua || '')
    if (/Android/i.test(s)) return 'android'
    if (/iPhone|iPad|iPod/i.test(s) || (/Macintosh/i.test(s) && /Mobile/i.test(s))) return 'iphone'
    return 'desktop'
  }

  /**
   * Whether the guide starts open. A choice the visitor made wins; otherwise it is open for a
   * newcomer and closed for someone whose wallet is already verified.
   */
  function initialOpen({ stored, account }) {
    if (stored === 'open') return true
    if (stored === 'closed') return false
    return account !== 'ready'
  }

  /** The step to point at for an account state (see arcade.js walletState). */
  function currentStep(account) {
    if (account === 'ready') return 3
    if (account === 'needs-wallet' || account === 'wallet-login') return 2
    return 1
  }

  const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
  const write = (v) => { try { localStorage.setItem(KEY, v) } catch {} }

  function choosePlatform(guide, platform) {
    for (const tab of guide.querySelectorAll('[data-platform-tab]')) {
      const on = tab.dataset.platformTab === platform
      tab.setAttribute('aria-selected', String(on))
      tab.tabIndex = on ? 0 : -1
    }
    for (const panel of guide.querySelectorAll('[data-platform-panel]')) panel.hidden = panel.dataset.platformPanel !== platform
  }

  function mount() {
    const guide = document.getElementById('start')
    if (!guide || guide.dataset.mounted) return
    guide.dataset.mounted = '1'
    let account = null
    let touched = false
    // A link to #start (the hub's "Get an XL1 wallet") always opens it.
    const linked = () => location.hash === '#start'
    guide.open = linked() || initialOpen({ stored: read(), account })
    window.addEventListener('hashchange', () => { if (linked()) guide.open = true })
    // Only a visitor's own click is remembered, not the page opening or closing it.
    guide.querySelector('summary')?.addEventListener('click', () => { touched = true; setTimeout(() => write(guide.open ? 'open' : 'closed'), 0) })

    choosePlatform(guide, platformOf(navigator.userAgent))
    const tabs = [...guide.querySelectorAll('[data-platform-tab]')]
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => choosePlatform(guide, tab.dataset.platformTab))
      tab.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!step) return
        e.preventDefault()
        const next = tabs[(i + step + tabs.length) % tabs.length]
        choosePlatform(guide, next.dataset.platformTab); next.focus()
      })
    })

    // arcade.js reports the account state; the guide marks the step the visitor is on.
    window.addEventListener('wl:account', (e) => {
      account = e.detail?.state ?? null
      const step = currentStep(account)
      guide.querySelectorAll('[data-step]').forEach((li) => {
        const n = Number(li.dataset.step)
        li.dataset.state = account === 'ready' && n < 3 ? 'done' : n === step ? 'current' : ''
      })
      if (!touched && !linked() && read() === null) guide.open = initialOpen({ stored: null, account })
    })
  }

  return { KEY, platformOf, initialOpen, currentStep, mount }
})
