// Mole Spades — Mole Hub production adaptation of GeoHackers CryptoSpades.
(function () {
  window.WinLEWGameFactories = window.WinLEWGameFactories || {};
  window.WinLEWGameFactories.molespades = function createMoleSpades(deps) {
    // eslint-disable-next-line no-with
    with (deps) {
      return (() => {
        const SUITS = [
          { key: 'SPADE', name: 'Deep Spades', symbol: '♠', color: '#17130f', accent: '#f4b942' },
          { key: 'LANTERN', name: 'Lanterns', symbol: '◆', color: '#b64c25', accent: '#ff9b57' },
          { key: 'GEM', name: 'Cave Gems', symbol: '⬢', color: '#316fc4', accent: '#75c8ff' },
          { key: 'GRUB', name: 'Golden Grubs', symbol: '●', color: '#738c28', accent: '#cbe66b' },
        ];
        const NAMES = ['You', 'Molegan', 'Dirt Digger', 'Lady Burrow'];
        const BOT_ICONS = ['⛏️', '🕳️', '🪱'];
        const TARGET = 25;
        const TRUMP = 0;
        const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
        const board = $('moleSpadesBoard');
        const statusEl = $('moleSpadesStatus');
        const statsEl = $('moleSpadesStats');
        const logEl = $('moleSpadesLog');
        const metaKey = Storage.moleSpadesState;
        let meta = load(metaKey, { matches: 0, wins: 0, best: 0, winlew: 0 });
        let game = null;
        let botTimer = 0;
        let matchToken = '';

        function hashSeed(value) {
          let hash = 2166136261;
          for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
          return hash >>> 0;
        }
        function seeded(seed) {
          let value = hashSeed(seed);
          return () => { value += 0x6d2b79f5; let x = value; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
        }
        function deckFor(seed) {
          const deck = [];
          for (let suit = 0; suit < 4; suit++) for (let rank = 0; rank < 13; rank++) deck.push({ id: `${suit}-${rank}`, suit, rank });
          const random = seeded(seed);
          for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
          return deck;
        }
        const sortHand = (hand) => [...hand].sort((a, b) => (a.suit - b.suit) || (a.rank - b.rank));
        function aiContract(hand, personality) {
          const high = hand.filter((c) => c.rank >= 9).length;
          const trump = hand.filter((c) => c.suit === TRUMP).length;
          const bias = personality === 1 ? 0.35 : personality === 2 ? -0.3 : 0;
          const bid = clamp(Math.round(high * 0.72 + Math.max(0, trump - 3) * 0.55 + bias), 0, 7);
          return { bid, stake: bid >= 5 ? 3 : bid >= 2 ? 2 : 1 };
        }
        function newRound(scores = [0, 0, 0, 0], round = 0, topStreak = [0, 0, 0, 0]) {
          const deck = deckFor(`${matchToken}:${round}`);
          game = {
            round, scores: [...scores], topStreak: [...topStreak], hands: [0, 1, 2, 3].map((seat) => sortHand(deck.slice(seat * 13, seat * 13 + 13))),
            trick: [], leadSuit: null, trumpBroken: false, turn: round % 4, tricks: [0, 0, 0, 0], streaks: [0, 0, 0, 0], drops: [0, 0, 0, 0],
            bids: null, stakes: [1, 1, 1, 1], settle: null, phase: 'contract', bid: 3, stake: 1, message: 'Study your hand and set a contract.', log: [], lastWinner: null, rewardClaimed: false,
          };
          addLog(`Round ${round + 1} dealt. Deep Spades are trump.`);
          render();
        }
        function startOrResume() {
          hideRewardOverlay();
          if (!game || game.phase === 'matchEnd') {
            matchToken = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            newRound();
          }
          showView('molespades');
          render();
        }
        function reset() { clearTimeout(botTimer); game = null; hideRewardOverlay(); render(); }
        function addLog(message) {
          if (!game) return;
          game.log.unshift(message); game.log = game.log.slice(0, 10);
        }
        function legalCards(player) {
          const hand = game.hands[player];
          if (!game.trick.length) {
            const nonTrump = hand.filter((c) => c.suit !== TRUMP);
            return game.trumpBroken || !nonTrump.length ? hand : nonTrump;
          }
          const follow = hand.filter((c) => c.suit === game.leadSuit);
          return follow.length ? follow : hand;
        }
        function currentWinner(trick = game.trick) {
          let best = trick[0];
          for (const candidate of trick.slice(1)) {
            if (candidate.card.suit === TRUMP && best.card.suit !== TRUMP) best = candidate;
            else if (candidate.card.suit === best.card.suit && candidate.card.rank > best.card.rank) best = candidate;
          }
          return best;
        }
        function cardBeats(card, winning, leadSuit) {
          if (card.suit === TRUMP && winning.suit !== TRUMP) return true;
          if (card.suit === winning.suit) return card.rank > winning.rank;
          return winning.suit !== TRUMP && card.suit === leadSuit;
        }
        function aiChoose(player) {
          const legal = [...legalCards(player)].sort((a, b) => a.rank - b.rank);
          const personality = player - 1;
          if (!game.trick.length) {
            if (personality === 0) return legal.find((c) => c.suit !== TRUMP && c.rank >= 9) || legal[0];
            if (personality === 1) return legal.at(-1);
            return legal[Math.floor(legal.length / 2)];
          }
          const winning = currentWinner().card;
          const winners = legal.filter((c) => cardBeats(c, winning, game.leadSuit));
          if (winners.length) return personality === 1 ? winners.at(-1) : winners[0];
          return legal[0];
        }
        function playCard(player, cardId) {
          if (game.phase !== 'playing' || game.turn !== player) return;
          const legal = legalCards(player);
          const card = game.hands[player].find((c) => c.id === cardId);
          if (!card || !legal.some((c) => c.id === cardId)) { game.message = 'Follow the led faction when you can.'; Sound.blip(150, .08, 'sawtooth', .025); render(); return; }
          game.hands[player] = game.hands[player].filter((c) => c.id !== cardId);
          if (!game.trick.length) game.leadSuit = card.suit;
          if (card.suit === TRUMP) game.trumpBroken = true;
          game.trick.push({ player, card });
          game.turn = (player + 1) % 4;
          game.message = `${NAMES[player]} played ${RANKS[card.rank]} ${SUITS[card.suit].name}.`;
          Sound.blip(280 + card.rank * 16, .045, 'triangle', .018);
          if (game.trick.length === 4) {
            game.phase = 'trickEnd';
            const winner = currentWinner().player;
            game.lastWinner = winner;
            game.message = `${NAMES[winner]} takes the trick!`;
            render();
            botTimer = setTimeout(resolveTrick, 850);
            return;
          }
          render();
          scheduleBot();
        }
        function resolveTrick() {
          if (!game || game.phase !== 'trickEnd') return;
          const winner = currentWinner().player;
          game.tricks[winner]++;
          game.streaks = game.streaks.map((n, i) => i === winner ? n + 1 : 0);
          if (game.streaks[winner] === 3) { game.drops[winner]++; game.streaks[winner] = 0; addLog(`${NAMES[winner]} earned a 3-trick Tunnel Drop.`); }
          addLog(`${NAMES[winner]} won trick ${game.tricks.reduce((a, b) => a + b, 0)}.`);
          const roundOver = game.hands.every((hand) => hand.length === 0);
          game.trick = []; game.leadSuit = null; game.turn = winner; game.lastWinner = winner;
          if (roundOver) settleRound();
          else { game.phase = 'playing'; game.message = winner === 0 ? 'You lead the next trick.' : `${NAMES[winner]} leads next.`; render(); scheduleBot(); }
        }
        function settleRound() {
          const top = Math.max(...game.tricks);
          game.tricks.forEach((count, i) => { if (count >= 6) game.drops[i] += 2; });
          game.topStreak = game.topStreak.map((n, i) => game.tricks[i] === top ? n + 1 : 0);
          game.topStreak.forEach((n, i) => { if (n >= 3) { game.drops[i] += 3; game.topStreak[i] = 0; } });
          game.settle = game.tricks.map((count, i) => { const miss = Math.abs(count - game.bids[i]); return miss === 0 ? game.stakes[i] * 3 : miss === 1 ? 0 : -game.stakes[i]; });
          game.scores = game.scores.map((score, i) => score + game.tricks[i] + game.settle[i] + game.drops[i]);
          const best = Math.max(...game.scores);
          const leaders = game.scores.map((score, i) => score === best ? i : -1).filter((i) => i >= 0);
          game.phase = best >= TARGET && leaders.length === 1 ? 'matchEnd' : 'roundEnd';
          game.message = game.phase === 'matchEnd' ? `${NAMES[leaders[0]]} rules the Deep Table!` : `${NAMES[game.tricks.indexOf(top)]} topped the round.`;
          if (game.phase === 'matchEnd') finishMatch(leaders[0]);
          render();
        }
        function finishMatch(winner) {
          meta.matches++; if (winner === 0) meta.wins++; meta.best = Math.max(meta.best, game.scores[0]); save(metaKey, meta);
          const won = winner === 0;
          const rawBase = won ? 65 + game.scores[0] + Math.max(0, 8 - game.round) * 3 : 16 + Math.max(0, game.scores[0]);
          const baseReward = balanceGameReward('molespades', rawBase);
          showRewardOverlay({
            title: won ? 'Deep Table Champion' : 'Match Complete',
            badge: 'Mole Spades reward',
            text: `${won ? 'You conquered the burrow table.' : 'You completed a full verified-rules match.'}<br><br>Score: <strong>${game.scores[0]}</strong> · Rounds: <strong>${game.round + 1}</strong><br>Base payout: <strong>${baseReward.toFixed(2)} WinLEW</strong><br><small>XL1 payout rail: planned, not active.</small>`,
            boxes: buildRewardBoxes(),
            continueLabel: 'Return to the table',
            onPick: (box) => {
              if (game.rewardClaimed) return { immediate: 'This match reward was already claimed.' };
              game.rewardClaimed = true;
              const payout = Number((baseReward * box.multiplier).toFixed(2));
              const total = addWallet(payout); meta.winlew = Number((meta.winlew + payout).toFixed(2)); save(metaKey, meta);
              const sync = postRewardClaim({ game: 'molespades', roundKey: `match-${matchToken}`, roundLabel: `Mole Spades match ${game.round + 1}`, baseReward: rawBase, multiplier: box.multiplier, payout, meta: { won, score: game.scores[0], rounds: game.round + 1, payoutCurrency: 'WINLEW', futureCurrencies: ['XL1'] } });
              return { immediate: `You earned <strong>${payout.toFixed(2)} WinLEW</strong>.<br>Stored total: <strong>${total.toFixed(2)} WinLEW</strong>.`, sync };
            },
            onContinue: () => { game = null; render(); },
          });
        }
        function scheduleBot() {
          clearTimeout(botTimer);
          if (!game || game.phase !== 'playing' || game.turn === 0) return;
          botTimer = setTimeout(() => { if (game?.phase === 'playing' && game.turn !== 0) playCard(game.turn, aiChoose(game.turn).id); }, 460 + Math.random() * 330);
        }
        function lockContract() {
          if (!game || game.phase !== 'contract') return;
          const bots = game.hands.slice(1).map((hand, i) => aiContract(hand, i));
          game.bids = [game.bid, ...bots.map((c) => c.bid)];
          game.stakes = [game.stake, ...bots.map((c) => c.stake)];
          game.phase = 'playing'; game.message = game.turn === 0 ? 'Contract locked. You lead.' : `${NAMES[game.turn]} opens the round.`;
          addLog(`You bid ${game.bid} at ${game.stake}× risk.`); render(); scheduleBot();
        }
        function nextRound() { if (game?.phase === 'roundEnd') newRound(game.scores, game.round + 1, game.topStreak); }
        function cardHtml(card, playable = false, compact = false, winner = false) {
          const suit = SUITS[card.suit];
          return `<button class="ms-card${compact ? ' compact' : ''}${playable ? ' playable' : ''}${winner ? ' winner' : ''}" style="--suit:${suit.color};--accent:${suit.accent}" data-card="${card.id}" ${playable ? '' : 'disabled'} aria-label="${RANKS[card.rank]} ${suit.name}"><span class="ms-corner">${RANKS[card.rank]} ${suit.symbol}</span><b>${suit.symbol}</b><small>${suit.key}</small>${card.suit === TRUMP ? '<em>TRUMP</em>' : ''}</button>`;
        }
        function renderScoreboard() {
          return NAMES.map((name, i) => `<div class="ms-seat-score${game.turn === i && game.phase === 'playing' ? ' active' : ''}"><span>${i ? `${BOT_ICONS[i - 1]} ${name}` : '🟠 You'}</span><strong>${game.scores[i]}</strong><small>${game.bids ? `Bid ${game.bids[i]} · Tricks ${game.tricks[i]} · ${game.stakes[i]}×` : `${game.hands[i].length} cards`}</small></div>`).join('');
        }
        function renderTable() {
          const trickBySeat = new Map(game.trick.map((entry) => [entry.player, entry]));
          const winningEntry = game.trick.length ? currentWinner() : null;
          return `<div class="ms-table">
            <div class="ms-bot ms-bot-top"><span>⛏️</span><strong>${NAMES[2]}</strong><small>${game.hands[2].length} cards</small></div>
            <div class="ms-bot ms-bot-left"><span>🕳️</span><strong>${NAMES[1]}</strong><small>${game.hands[1].length} cards</small></div>
            <div class="ms-bot ms-bot-right"><span>🪱</span><strong>${NAMES[3]}</strong><small>${game.hands[3].length} cards</small></div>
            <div class="ms-trick">${[0,1,2,3].map((seat) => { const entry = trickBySeat.get(seat); return `<div class="ms-trick-card seat-${seat}">${entry ? cardHtml(entry.card, false, true, winningEntry === entry) : ''}</div>`; }).join('')}<div class="ms-table-message"><span>${game.phase === 'playing' && game.turn === 0 ? 'YOUR MOVE' : game.phase === 'contract' ? 'SET CONTRACT' : 'DEEP TABLE'}</span><strong>${game.message}</strong></div></div>
            <div class="ms-trump"><span>♠</span> Deep Spades ${game.trumpBroken ? 'broken' : 'locked'}</div>
          </div>`;
        }
        function renderContract() {
          if (game.phase !== 'contract') return '';
          return `<div class="ms-overlay"><section class="ms-modal"><span class="eyebrow">ROUND ${game.round + 1} CONTRACT</span><h2>How deep will you dig?</h2><p>Bid the tricks you expect to win. Exact bids earn <strong>3 × risk</strong>; missing by two or more costs your risk.</p><div class="ms-contract"><label>TRICK BID<div><button data-adjust="bid:-1">−</button><strong>${game.bid}</strong><button data-adjust="bid:1">+</button></div></label><label>RISK<div><button data-adjust="stake:-1">−</button><strong>${game.stake}×</strong><button data-adjust="stake:1">+</button></div></label></div><button class="btn primary" id="moleSpadesLock">Lock Contract</button></section></div>`;
        }
        function renderResults() {
          if (!['roundEnd', 'matchEnd'].includes(game.phase)) return '';
          return `<div class="ms-overlay"><section class="ms-modal ms-results"><span class="eyebrow">${game.phase === 'matchEnd' ? 'MATCH COMPLETE' : `ROUND ${game.round + 1} SETTLED`}</span><h2>${game.message}</h2><div class="ms-result-grid">${NAMES.map((name, i) => `<div><span>${name}</span><b>${game.tricks[i]}/${game.bids[i]}</b><small>${game.settle[i] >= 0 ? '+' : ''}${game.settle[i]} contract · +${game.drops[i]} drops</small></div>`).join('')}</div>${game.phase === 'roundEnd' ? '<button class="btn primary" id="moleSpadesNext">Deal Next Round</button>' : '<p class="muted">Choose your WinLEW reward box to complete the match.</p>'}</section></div>`;
        }
        function bindBoard() {
          board.querySelectorAll('[data-card]').forEach((el) => el.addEventListener('click', () => playCard(0, el.dataset.card)));
          board.querySelectorAll('[data-adjust]').forEach((el) => el.addEventListener('click', () => { const [field, delta] = el.dataset.adjust.split(':'); game[field] = clamp(game[field] + Number(delta), field === 'bid' ? 0 : 1, field === 'bid' ? 7 : 3); render(); }));
          $('moleSpadesLock')?.addEventListener('click', lockContract);
          $('moleSpadesNext')?.addEventListener('click', nextRound);
        }
        function render() {
          if (!board) return;
          statsEl.innerHTML = `<div class="stat"><div class="stat-label">Matches</div><div class="stat-value">${meta.matches}</div></div><div class="stat"><div class="stat-label">Wins</div><div class="stat-value">${meta.wins}</div></div><div class="stat"><div class="stat-label">Best</div><div class="stat-value">${meta.best}</div></div><div class="stat"><div class="stat-label">Earned</div><div class="stat-value">${Number(meta.winlew || 0).toFixed(2)}</div></div>`;
          if (!game) {
            statusEl.textContent = 'Ready'; logEl.innerHTML = '<div class="log-entry">The Deep Table is ready.</div>';
            board.innerHTML = `<div class="ms-lobby"><div><span class="eyebrow">PROOF-OF-TRICK · SOLO TABLE</span><h2>Mole <em>Spades</em></h2><p>Contract-driven trick taking against three distinct mole rivals. Follow faction, break Deep Spades, land exact bids, and reach 25 first.</p><div class="ms-feature-row"><span>♠ Trump strategy</span><span>🎯 Exact-bid bonuses</span><span>🪙 WinLEW rewards</span><span class="planned">XL1 · Planned</span></div><button class="btn primary" id="moleSpadesLobbyStart">Take Your Seat</button></div><div class="ms-hero-card"><span>DEEP TABLE</span><b>♠</b><small>MOLE SPADES</small></div></div>`;
            $('moleSpadesLobbyStart')?.addEventListener('click', startOrResume); return;
          }
          statusEl.textContent = game.phase === 'contract' ? 'Contract' : game.phase === 'playing' ? (game.turn === 0 ? 'Your turn' : `${NAMES[game.turn]} thinking`) : game.phase === 'trickEnd' ? 'Resolving trick' : game.phase === 'roundEnd' ? 'Round settled' : 'Match complete';
          logEl.innerHTML = game.log.map((line) => `<div class="log-entry">${line}</div>`).join('');
          const playable = new Set(game.phase === 'playing' && game.turn === 0 ? legalCards(0).map((c) => c.id) : []);
          board.innerHTML = `<div class="ms-matchbar"><span>ROUND ${game.round + 1}</span><span>FIRST TO ${TARGET}</span><span class="${game.turn === 0 ? 'your-turn' : ''}">${game.message}</span></div><div class="ms-scoreboard">${renderScoreboard()}</div>${renderTable()}<div class="ms-hand-head"><span>YOUR HAND · ${game.hands[0].length} CARDS</span><span>${game.phase === 'playing' && game.turn === 0 ? 'Glowing cards are legal' : 'Wait for your turn'}</span></div><div class="ms-hand">${game.hands[0].map((card) => cardHtml(card, playable.has(card.id))).join('')}</div>${renderContract()}${renderResults()}`;
          bindBoard();
        }

        $('moleSpadesStartBtn').onclick = startOrResume;
        $('moleSpadesStartTop').onclick = startOrResume;
        $('moleSpadesResetBtn').onclick = reset;
        $('moleSpadesResetTop').onclick = reset;
        $('moleSpadesHomeTop').onclick = () => { clearTimeout(botTimer); showView('hub'); };
        render();
        return { startOrResume, startRun: startOrResume, reset, renderAll: render, draw: render };
      })();
    }
  };
})();
