(function () {
  'use strict'

  const frame = document.getElementById('game')
  if (!frame) return

  const translate = value => String(value || '')
    // Mole Spades predates the arcade's XL1 rewards.
    .replace(/XL1 support is planned for a future payout adapter and is not active\./g, 'In the XL1 Arcade, a finished match earns XL1 for the time played.')
    .replace(/Back to Hub/g, 'Back to Arcade')
    .replace(/Stored WinLEW/gi, 'Stored game points')
    .replace(/WinLEW wallet/gi, 'game-point total')
    .replace(/WinLEW/gi, 'game points')

  function scrub(win, root) {
    const walker = win.document.createTreeWalker(root, win.NodeFilter.SHOW_TEXT)
    const nodes = []
    while (walker.nextNode()) nodes.push(walker.currentNode)
    nodes.forEach(node => {
      const next = translate(node.nodeValue)
      if (next !== node.nodeValue) node.nodeValue = next
    })
    root.querySelectorAll?.('[title],[aria-label],[placeholder]').forEach(node => {
      for (const name of ['title', 'aria-label', 'placeholder']) {
        if (node.hasAttribute(name)) node.setAttribute(name, translate(node.getAttribute(name)))
      }
    })
  }

  frame.addEventListener('load', () => {
    const win = frame.contentWindow
    scrub(win, win.document)
    new win.MutationObserver(records => records.forEach(record => {
      record.addedNodes.forEach(node => {
        if (node.nodeType === win.Node.TEXT_NODE) {
          const next = translate(node.nodeValue)
          if (next !== node.nodeValue) node.nodeValue = next
        } else if (node.nodeType === win.Node.ELEMENT_NODE) {
          scrub(win, node)
        }
      })
    })).observe(win.document.documentElement, { childList: true, subtree: true })
  })
})()
