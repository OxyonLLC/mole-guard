(function () {
  'use strict'

  const T = window.XL1Telemetry
  const FEEDS = [
    { key: 'windows', label: 'Windows', url: 'https://raw.githubusercontent.com/LewSales/xl1-status-data/main/windows.json' },
    { key: 'rbpi3', label: 'Raspberry Pi 3 B+', url: 'https://raw.githubusercontent.com/LewSales/xl1-status-data/main/rbpi3.json' },
  ]
  const REFRESH_MS = 30 * 1000
  const REQUEST_TIMEOUT_MS = 8 * 1000
  const $ = (id) => document.getElementById(id)
  const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]))
  const num = (number) => T.value(number, (v) => Number(v).toLocaleString())

  async function fetchFeed(feed) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const separator = feed.url.includes('?') ? '&' : '?'
      const response = await fetch(`${feed.url}${separator}t=${Date.now()}`, {
        cache: 'no-store', signal: controller.signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (data.schema !== 1) throw new Error('unsupported telemetry schema')
      return data
    } finally {
      clearTimeout(timeout)
    }
  }

  function setState(element, state, label = state) {
    if (!element) return
    const cssState = { online: 'on', stale: 'stale', offline: 'off', unknown: 'unk' }[state] || 'unk'
    element.className = `status-dot ${cssState}`
    element.textContent = label
  }

  // This module is shared across pages that don't all carry the same tiles
  // (index has the full observatory grid, compare/crypto-spades/geohackers/
  // verify don't) -- every DOM write here must tolerate a missing element
  // the same way setState already does, or one page's markup crashes the
  // render for every page that includes this file.
  function setText(element, text) {
    if (!element) return
    element.textContent = text
  }

  function resultState(result) {
    return result.ok ? T.sourceState(result.data) : { state: 'unknown', label: 'unknown', age: null }
  }

  function renderObservatory(results) {
    const states = results.map(resultState)
    results.forEach((result, index) => {
      const prefix = index === 0 ? 'win' : 'pi'
      const state = states[index]
      setState($(`obs-${prefix}-status`), state.state, state.label)
      setState($(`card-${prefix}-status`), state.state, state.state === 'online' ? '' : state.label)
      setText($(`card-${prefix}-pill`), state.label)
      setText($(`card-${prefix}-metric`), result.ok && result.data.producer?.sharePercent != null
        ? `${result.data.producer.sharePercent}% observed share` : '')
    })

    const liveCount = states.filter((state) => state.state === 'online').length
    const knownCount = states.filter((state) => state.state !== 'unknown').length
    const overall = liveCount ? ['online', `${liveCount} source${liveCount === 1 ? '' : 's'} live`]
      : knownCount ? ['stale', 'telemetry not current'] : ['unknown', 'telemetry unavailable']
    setState($('obs-overall'), ...overall)

    const available = results.filter((result) => result.ok)
    const primary = available.find((result) => result.data.network) || available[0]
    const network = primary?.data.network
    setText($('obs-block'), num(network?.observed?.toBlock ?? primary?.data.chain?.currentBlock))
    setText($('obs-blocktime'), network?.blockTime?.meanSeconds != null
      ? `${Number(network.blockTime.meanSeconds).toFixed(1)}s mean` : '—')
    setText($('obs-observed'), num(network?.observed?.blocks))
    setText($('obs-produced'), available.length
      ? num(available.reduce((sum, result) => sum + Number(result.data.producer?.blocks?.total || 0), 0)) : '—')

    const times = available.map((result) => T.timestampMs(result.data.generatedAt)).filter(Number.isFinite)
    setText($('obs-updated'), times.length
      ? `Last telemetry update: ${T.ageText(Date.now() - Math.max(...times))}`
      : 'No telemetry reachable right now.')
  }

  function comparisonRows(results) {
    const data = results.map((result) => result.ok ? result.data : null)
    const display = (item, getter, formatter) => item ? T.value(getter(item), formatter) : '—'
    const percent = (v) => `${v}%`
    const seconds = (v) => `${Number(v).toFixed(1)}s`
    const milliseconds = (v) => `${Math.round(v)}ms`
    const row = (label, getter, formatter) => ({ label, values: data.map((item) => display(item, getter, formatter)) })
    return [
      { label: 'Status', values: results.map((result) => resultState(result).label) },
      row('Blocks observed', (d) => d.network?.observed?.blocks, num),
      row('Blocks produced', (d) => d.producer?.blocks?.total, num),
      row('Production %', (d) => d.producer?.sharePercent, percent),
      row('Average block time', (d) => d.network?.blockTime?.meanSeconds, seconds),
      row('Build-cycle P50', (d) => d.latency?.cycleP50Ms, milliseconds),
      row('Build-cycle P95', (d) => d.latency?.cycleP95Ms, milliseconds),
      row('Candidates built', (d) => d.race?.built, num),
      row('Latest produced block', (d) => d.producer?.lastBlock, num),
      { label: 'Telemetry age', values: results.map((result) => {
        const state = resultState(result)
        return state.age == null ? '—' : T.ageText(state.age)
      }) },
    ]
  }

  function renderComparison(results) {
    if (!$('cmp-table-body') || !$('cmp-cards')) return
    const rows = comparisonRows(results)
    $('cmp-table-body').innerHTML = rows.map((row) =>
      `<tr><td>${esc(row.label)}</td><td class="num">${esc(row.values[0])}</td><td class="num">${esc(row.values[1])}</td></tr>`
    ).join('')
    $('cmp-cards').innerHTML = ['🖥️ Windows', '🍓 Pi 3 B+'].map((name, index) => `
      <div class="cmp-card"><h3>${name}</h3>${rows.map((row) =>
        `<div class="row"><span class="k">${esc(row.label)}</span><span>${esc(row.values[index])}</span></div>`
      ).join('')}</div>`).join('')
  }

  function renderProofs(results) {
    if (!$('proof-list')) return
    const events = results.filter((result) => result.ok && result.data.producer?.lastBlockUrl && result.data.producer?.lastBlock != null)
      .map((result) => ({
        source: result.feed.label,
        block: result.data.producer.lastBlock,
        url: result.data.producer.lastBlockUrl,
      }))
    $('proof-list').innerHTML = events.length ? events.map((event) => `
      <div class="proof-item"><span class="ico" aria-hidden="true">🧱</span>
        <div class="body">Produced block #${num(event.block)}<div class="src">BLOCK · ${esc(event.source)}</div></div>
        <a class="verify" href="${esc(event.url)}" target="_blank" rel="noopener" aria-label="Verify block ${esc(event.block)} from ${esc(event.source)}">Verify →</a>
      </div>`).join('') : '<div class="proof-item"><span class="ico" aria-hidden="true">◆</span><div class="body">No recent verifiable activity available.</div></div>'
  }

  async function refresh(force) {
    if (document.hidden && !force) return
    const settled = await Promise.allSettled(FEEDS.map(fetchFeed))
    const results = settled.map((result, index) => result.status === 'fulfilled'
      ? { ok: true, feed: FEEDS[index], data: result.value }
      : { ok: false, feed: FEEDS[index], error: result.reason })
    renderObservatory(results)
    renderComparison(results)
    renderProofs(results)
  }

  // Small public surface for focused state/render tests; it performs no work.
  window.XL1Observatory = { resultState, renderObservatory, renderComparison, renderProofs }

  refresh(true)
  setInterval(refresh, REFRESH_MS)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
})()
