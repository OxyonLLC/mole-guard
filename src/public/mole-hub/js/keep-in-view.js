// Keeps the game on screen on phones when a round ends (2026-10-24). At the end of a round some
// games reveal panels around the canvas (DigLEW's .diglew-ended-run shows the sidebar, about
// 1,450 px, ABOVE the canvas on a phone). The page doubles in height and the browser's scroll
// anchoring leaves the player at the footer. So: no scroll anchoring, and when the page changes
// size while the game is off screen, scroll back to it, unless the player was just scrolling.
// Touches on the game itself are play, not scrolling, so they don't hold this back.
(() => {
  const STAGE = '.view:not(.hidden):not(#hubView) canvas, .view:not(.hidden):not(#hubView) .mole-spades-board';
  const style = document.createElement('style');
  style.textContent = 'html{overflow-anchor:none}';
  document.head.appendChild(style);

  let scrolledAt = 0;
  let pending = 0;
  const onPlayer = (e) => {
    if (e.target instanceof Element && e.target.closest('.play-area, #rewardOverlay')) return;
    scrolledAt = Date.now();
  };
  for (const type of ['touchstart', 'touchmove', 'wheel']) window.addEventListener(type, onPlayer, { passive: true, capture: true });
  window.addEventListener('keydown', (e) => { if (/^(PageUp|PageDown|Home|End)$/.test(e.key)) scrolledAt = Date.now(); }, { capture: true });

  const keepGameInView = () => {
    if (pending || Date.now() - scrolledAt < 3000) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      const stage = document.querySelector(STAGE);
      if (!stage) return;
      const r = stage.getBoundingClientRect();
      if (r.height === 0 || (r.bottom > 0 && r.top < window.innerHeight)) return;
      window.scrollTo({ top: Math.max(0, r.top + window.scrollY), behavior: 'auto' });
    });
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(keepGameInView).observe(document.body);
})();
