// WinLEW Gaming Hub game chunk: Grub Drop
// Mole-themed tap-to-clear puzzle (SameGame / Collapse). Tap a group of 2+ touching
// same-colored grubs to pop them; grubs above fall, columns collapse to fill gaps.
// Bigger groups score exponentially; rapid clears build a combo. Session ends when
// no group of 2+ remains; clearing the whole board earns a bonus. Then a reward box.
(function () {
  window.WinLEWGameFactories = window.WinLEWGameFactories || {};
  window.WinLEWGameFactories.grubdrop = function create_grubdrop(deps) {
    // eslint-disable-next-line no-with
    with (deps) {
      return (() => {
        const canvas = $('grubDropCanvas');
        if (!canvas || typeof canvas.getContext !== 'function') {
          return { __missing: true, startOrResume() {}, reset() {}, renderAll() {}, draw() {} };
        }
        const ctx = canvas.getContext('2d');
        const W = canvas.width;   // 900
        const H = canvas.height;  // 1280

        const scoreEl = $('grubScore');
        const bestEl = $('grubBest');
        const comboEl = $('grubCombo');
        const movesEl = $('grubMoves');
        const modeEl = $('grubMode');
        const hintEl = $('grubHint');

        const COLS = 8;
        const ROWS = 11;
        const PAD = 18;
        const CELL = Math.floor((W - PAD * 2) / COLS);          // grub cell size
        const BOARD_W = CELL * COLS;
        const BOARD_H = CELL * ROWS;
        const OX = Math.floor((W - BOARD_W) / 2);               // board origin x
        const OY = H - BOARD_H - PAD;                           // board sits at the bottom (thumb reach)
        const SCORE_PER_LEW = 6;                                // score -> raw base divisor; hub economy scale applies below
        const CLEAR_BONUS = 500;                                // full board clear bonus
        const COMBO_WINDOW_MS = 2600;

        // Mole-dirt grub palette (4 types keeps groups easy to spot on a phone).
        const GRUBS = [
          { body: '#e3b277', belly: '#f2d3a4', eye: '#5a3a1c' }, // sand
          { body: '#d9706a', belly: '#f0a39d', eye: '#5a1f1c' }, // red
          { body: '#7bb06a', belly: '#b7e0a6', eye: '#234a1b' }, // green
          { body: '#6aa3d6', belly: '#a9d2f0', eye: '#1c3a5a' }, // blue
        ];
        const TYPES = GRUBS.length;

        let meta = load(Storage.grubState, { best: 0, plays: 0 });
        if (typeof meta.best !== 'number') meta.best = 0;
        let state = null;
        let raf = 0;
        let lastTs = 0;
        // anim: { kind:'pop'|'settle', t, dur, cells:Set("r,c") }
        let anim = null;
        let inputLocked = false;

        function emptyGrid() {
          const g = [];
          for (let r = 0; r < ROWS; r++) { g[r] = []; for (let c = 0; c < COLS; c++) g[r][c] = rand(TYPES); }
          return g;
        }

        function newSession() {
          state = {
            grid: emptyGrid(),
            score: 0,
            combo: 0,
            bestCombo: 0,
            comboTimer: 0,
            moves: 0,
            over: false,
            rewardOpen: false,
          };
          anim = null;
          inputLocked = false;
          meta.plays = Number(meta.plays || 0) + 1;
          save(Storage.grubState, meta);
        }

        function key(r, c) { return r + ',' + c; }
        function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }

        // Flood-fill the connected same-type group containing (r,c).
        function groupAt(r, c) {
          const grid = state.grid;
          const t = grid[r][c];
          if (t < 0) return [];
          const seen = new Set([key(r, c)]);
          const stack = [[r, c]];
          const out = [];
          while (stack.length) {
            const [cr, cc] = stack.pop();
            out.push([cr, cc]);
            const nb = [[cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]];
            for (const [nr, nc] of nb) {
              if (inBounds(nr, nc) && !seen.has(key(nr, nc)) && grid[nr][nc] === t) {
                seen.add(key(nr, nc));
                stack.push([nr, nc]);
              }
            }
          }
          return out;
        }

        function anyMovesLeft() {
          const grid = state.grid;
          for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
              if (grid[r][c] < 0) continue;
              const t = grid[r][c];
              if ((inBounds(r + 1, c) && grid[r + 1][c] === t) || (inBounds(r, c + 1) && grid[r][c + 1] === t)) return true;
            }
          }
          return false;
        }

        function boardEmpty() {
          for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (state.grid[r][c] >= 0) return false;
          return true;
        }

        // Gravity (cells fall within their column) then collapse empty columns left.
        function settleBoard() {
          const grid = state.grid;
          for (let c = 0; c < COLS; c++) {
            const stackCol = [];
            for (let r = ROWS - 1; r >= 0; r--) if (grid[r][c] >= 0) stackCol.push(grid[r][c]);
            for (let r = ROWS - 1; r >= 0; r--) grid[r][c] = stackCol.length ? (r >= ROWS - stackCol.length ? stackCol[ROWS - 1 - r] : -1) : -1;
          }
          // collapse: keep only non-empty columns, shift left
          const nonEmpty = [];
          for (let c = 0; c < COLS; c++) {
            let has = false;
            for (let r = 0; r < ROWS; r++) if (grid[r][c] >= 0) { has = true; break; }
            if (has) nonEmpty.push(c);
          }
          if (nonEmpty.length < COLS) {
            const next = [];
            for (let r = 0; r < ROWS; r++) { next[r] = []; for (let c = 0; c < COLS; c++) next[r][c] = -1; }
            nonEmpty.forEach((srcC, dstC) => { for (let r = 0; r < ROWS; r++) next[r][dstC] = grid[r][srcC]; });
            state.grid = next;
          }
        }

        function tapAt(px, py) {
          if (!state || state.over || inputLocked || anim) return;
          const c = Math.floor((px - OX) / CELL);
          const r = Math.floor((py - OY) / CELL);
          if (!inBounds(r, c) || state.grid[r][c] < 0) return;
          const popType = state.grid[r][c];
          const group = groupAt(r, c);
          if (group.length < 2) {
            // dead tap: drop the combo, low blip
            state.combo = 0;
            state.comboTimer = 0;
            if (Sound) Sound.blip(180, 0.06, 'sawtooth', 0.03);
            renderHud();
            return;
          }
          // score: exponential in group size, scaled by the live combo
          const base = group.length * (group.length - 1) * 5;
          const comboMult = 1 + state.combo * 0.15;
          state.score += Math.round(base * comboMult);
          state.combo += 1;
          state.bestCombo = Math.max(state.bestCombo, state.combo);
          state.comboTimer = COMBO_WINDOW_MS;
          state.moves += 1;
          for (const [gr, gc] of group) state.grid[gr][gc] = -1; // logically cleared; pop anim shows it
          anim = { kind: 'pop', t: 0, dur: 170, popType, cells: new Set(group.map(([gr, gc]) => key(gr, gc))) };
          inputLocked = true;
          if (Sound) { state.combo >= 3 ? Sound.power() : Sound.coin(); }
          renderHud();
        }

        function finishPop() {
          settleBoard();
          anim = { kind: 'settle', t: 0, dur: 130, cells: null };
        }

        function finishSettle() {
          anim = null;
          inputLocked = false;
          if (!anyMovesLeft()) endSession();
        }

        function endSession() {
          if (!state || state.over) return;
          state.over = true;
          inputLocked = true;
          const cleared = boardEmpty();
          if (cleared) state.score += CLEAR_BONUS;
          if (state.score > meta.best) { meta.best = state.score; save(Storage.grubState, meta); }
          if (Sound) { cleared ? Sound.win() : Sound.coin(); }
          renderHud();

          const rawBaseReward = clamp(Math.round(state.score / SCORE_PER_LEW), 60, 1000);
          const baseReward = balanceGameReward('grubdrop', rawBaseReward);
          const token = Date.now() + '-' + Math.random().toString(16).slice(2);
          const boxes = buildRewardBoxes();
          state.rewardOpen = true;
          showRewardOverlay({
            title: 'Grub Drop — Session Complete',
            badge: cleared ? 'Board cleared!' : 'No moves left',
            text: `You scored <strong>${state.score}</strong>${cleared ? ` <span class="muted">(+${CLEAR_BONUS} clear bonus)</span>` : ''}.<br>Best combo: <strong>x${state.bestCombo}</strong> over ${state.moves} pops.<br><br>Base payout: <strong>${baseReward.toFixed(2)} WinLEW</strong>. Pick a reward box.`,
            boxes,
            continueLabel: 'Play again',
            onPick: async (box) => {
              const payout = Number((baseReward * Number(box.multiplier || 1)).toFixed(2));
              const walletTotal = addWallet(payout);
              const remote = await Promise.resolve(postRewardClaim({
                game: 'grubdrop',
                roundKey: `session-${token}`,
                roundLabel: `Grub Drop session — ${state.score} pts`,
                baseReward: rawBaseReward,
                multiplier: box.multiplier,
                payout,
                meta: { score: state.score, bestCombo: state.bestCombo, moves: state.moves, cleared, rawBaseReward },
              }));
              const saved = remote && remote.ok ? '<br><span class="muted">Saved to your profile history.</span>' : '';
              return `Multiplier revealed: <strong>${box.multiplier}x</strong><br>You earned <strong>${payout.toFixed(2)} WinLEW</strong>.<br>Wallet total: <strong>${walletTotal.toFixed(2)} WinLEW</strong>.${saved}`;
            },
            onContinue: () => { start(); },
          });
        }

        // ── rendering ──────────────────────────────────────────────────────────
        function roundRect(x, y, w, h, r) {
          ctx.beginPath();
          ctx.moveTo(x + r, y);
          ctx.arcTo(x + w, y, x + w, y + h, r);
          ctx.arcTo(x + w, y + h, x, y + h, r);
          ctx.arcTo(x, y + h, x, y, r);
          ctx.arcTo(x, y, x + w, y, r);
          ctx.closePath();
        }

        function drawGrub(cx, cy, size, type, scale, alpha) {
          const g = GRUBS[type] || GRUBS[0];
          const s = size * 0.82 * scale;
          const x = cx - s / 2;
          const y = cy - s / 2;
          ctx.globalAlpha = alpha;
          ctx.fillStyle = g.body;
          roundRect(x, y, s, s, s * 0.34);
          ctx.fill();
          ctx.fillStyle = g.belly;
          roundRect(x + s * 0.16, y + s * 0.42, s * 0.68, s * 0.42, s * 0.22);
          ctx.fill();
          // eyes
          const eyeR = s * 0.10;
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.arc(cx - s * 0.18, cy - s * 0.12, eyeR, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(cx + s * 0.18, cy - s * 0.12, eyeR, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = g.eye;
          ctx.beginPath(); ctx.arc(cx - s * 0.18, cy - s * 0.10, eyeR * 0.5, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(cx + s * 0.18, cy - s * 0.10, eyeR * 0.5, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }

        function draw() {
          ctx.clearRect(0, 0, W, H);
          // board backing
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          roundRect(OX - 8, OY - 8, BOARD_W + 16, BOARD_H + 16, 26);
          ctx.fill();
          if (!state) return;
          const popping = anim && anim.kind === 'pop';
          const settling = anim && anim.kind === 'settle';
          const popK = popping ? (anim.t / anim.dur) : 0;       // 0..1
          const settleK = settling ? (anim.t / anim.dur) : 1;
          for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
              const t = state.grid[r][c];
              if (t < 0) continue;
              const cx = OX + c * CELL + CELL / 2;
              const cy = OY + r * CELL + CELL / 2;
              let scale = 1, alpha = 1;
              if (settling) scale = 0.86 + 0.14 * easeOut(settleK);
              drawGrub(cx, cy, CELL, t, scale, alpha);
            }
          }
          // pop animation overlays the cleared cells (they're already -1 in the grid)
          if (popping && anim.cells) {
            for (const k of anim.cells) {
              const [pr, pc] = k.split(',').map(Number);
              const cx = OX + pc * CELL + CELL / 2;
              const cy = OY + pr * CELL + CELL / 2;
              drawGrub(cx, cy, CELL, anim.popType != null ? anim.popType : 0, 1 + popK * 0.55, 1 - popK);
            }
          }
        }

        function easeOut(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 2); }

        function renderHud() {
          if (scoreEl) scoreEl.textContent = state ? String(state.score) : '0';
          if (bestEl) bestEl.textContent = String(meta.best || 0);
          if (comboEl) comboEl.textContent = state && state.combo > 1 ? `x${state.combo}` : '—';
          if (movesEl) movesEl.textContent = state ? String(state.moves) : '0';
          if (modeEl) modeEl.textContent = !state ? 'Ready' : state.over ? 'Session over' : 'Tapping';
        }

        function renderAll() { renderHud(); draw(); }

        function loop(ts) {
          raf = requestAnimationFrame(loop);
          if (!lastTs) lastTs = ts;
          const dt = Math.min(48, ts - lastTs);
          lastTs = ts;
          // Don't run/repaint while the hub or another view is showing.
          if (views.grubdrop.classList.contains('hidden')) return;
          if (state && !state.over) {
            if (state.comboTimer > 0 && !anim) {
              state.comboTimer -= dt;
              if (state.comboTimer <= 0) { state.combo = 0; renderHud(); }
            }
          }
          if (anim) {
            anim.t += dt;
            if (anim.t >= anim.dur) {
              if (anim.kind === 'pop') finishPop();
              else if (anim.kind === 'settle') finishSettle();
            }
          }
          draw();
        }

        function ensureLoop() { if (!raf) { lastTs = 0; raf = requestAnimationFrame(loop); } }

        function start() {
          newSession();
          renderAll();
          ensureLoop();
          if (hintEl) hintEl.textContent = 'Tap a clump of 2+ matching grubs to pop them. Chain fast for combo bonuses!';
        }

        function startOrResume() {
          if (rewardOverlay && !rewardOverlay.classList.contains('hidden')) return;
          if (!state || state.over) start();
          else { renderAll(); ensureLoop(); }
        }

        function reset() { start(); }

        // ── input ────────────────────────────────────────────────────────────
        function pointerToCanvas(ev) {
          const rect = canvas.getBoundingClientRect();
          const sx = canvas.width / rect.width;
          const sy = canvas.height / rect.height;
          return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy };
        }
        canvas.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          if (views.grubdrop.classList.contains('hidden')) return;
          const p = pointerToCanvas(ev);
          tapAt(p.x, p.y);
        }, { passive: false });

        // In-view buttons (each game wires its own, like burrow-blaster).
        const wireBtn = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
        wireBtn('grubStartBtn', startOrResume);
        wireBtn('grubResetBtn', reset);
        wireBtn('grubStartTop', startOrResume);
        wireBtn('grubResetTop', reset);
        wireBtn('grubHomeTop', () => {
          hideRewardOverlay();
          showView('hub');
          if (typeof renderHubBoards === 'function') renderHubBoards();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        renderAll();
        return { startOrResume, reset, renderAll, draw, start };
      })();
    }
  };
})();
