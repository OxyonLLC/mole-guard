// WinLEW Community Events — fetches /api/events/status and renders exactly
// what the backend returns. Bucketing (upcoming/live/completed/cancelled)
// comes from the server's classifyEventBucket() (src/mole/eventsData.js),
// never recomputed or guessed on the frontend.
const { hubApiFetch, walletLogin, setConnectedUi, getAuth, getCachedWallet, refreshWalletBalance } = window.WinLEWAuth;

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

const TYPE_LABELS = {
  'quiz-tournament': '🧠 Quiz Tournament',
  ama: '🎙️ AMA',
  'community-meetup': '👥 Community Meetup',
  'game-competition': '🎮 Game Competition',
  giveaway: '🎁 Giveaway',
  'sponsored-trivia': '💠 Sponsored Trivia',
  hackathon: '🛠️ Hackathon',
  'partnership-event': '🤝 Partnership Event',
  announcement: '📣 Announcement',
  'liquidity-program': '💧 Liquidity Program',
};

const STATUS_LABELS = {
  upcoming: { text: 'Upcoming', cls: 'upcoming' },
  live: { text: 'Live', cls: 'live' },
  completed: { text: 'Completed', cls: 'completed' },
  cancelled: { text: 'Cancelled', cls: 'cancelled' },
  postponed: { text: 'Postponed', cls: 'postponed' },
};

const EMPTY_MESSAGES = {
  upcoming: 'No upcoming events are currently scheduled. Follow Discord for real-time announcements.',
  live: 'Nothing is live right now.',
  completed: 'No completed events with public evidence yet.',
  cancelledOrPostponed: 'Nothing cancelled or postponed.',
};

let currentBucket = 'upcoming';
let lastGroups = null;

function dateRangeText(event) {
  const start = fmtDate(event.startIso);
  const end = fmtDate(event.endIso);
  if (start && end && start !== end) return `${start} → ${end}`;
  if (start) return start;
  return 'Date to be announced';
}

function bucketOf(event, groups) {
  if (groups.upcoming.includes(event)) return 'upcoming';
  if (groups.live.includes(event)) return 'live';
  if (groups.completed.includes(event)) return 'completed';
  return 'cancelledOrPostponed';
}

function renderEventCard(event, groups, featured) {
  const el = document.createElement('div');
  el.className = featured ? 'eventCard featured' : 'eventCard';
  el.id = `event-${event.id}`;

  const bucket = bucketOf(event, groups);
  const statusInfo = STATUS_LABELS[event.status] || STATUS_LABELS[bucket] || { text: event.status, cls: 'completed' };
  const featuredBadge = featured ? '<div class="featuredBadge">⭐ Next up</div>' : '';

  const evidenceLinks = (event.evidence || [])
    .map((e) => `<a class="btn" href="${esc(e.url)}" target="_blank" rel="noreferrer">${esc(e.label)} ↗</a>`)
    .join('');
  const participateLink = event.participationUrl
    ? `<a class="btn primary" href="${esc(event.participationUrl)}" target="_blank" rel="noreferrer">Participate ↗</a>`
    : '';

  // The full write-up, when one exists. Internal link, so no target="_blank" —
  // the evidence buttons open externally and this deliberately does not, since
  // it stays on winlew.co.
  const articleLink = event.articleUrl
    ? `<a class="btn" href="${esc(event.articleUrl)}">Full rules &amp; announcement</a>`
    : '';

  const resultsHtml = event.results && (event.results.summary || event.results.standingsUrl)
    ? `<p class="muted"><strong>Results:</strong> ${esc(event.results.summary || '')}${event.results.standingsUrl ? ` — <a href="${esc(event.results.standingsUrl)}" target="_blank" rel="noreferrer">standings ↗</a>` : ''}</p>`
    : '';

  el.innerHTML = `
    ${featuredBadge}
    <div class="eventHead">
      <h3>${esc(TYPE_LABELS[event.type] || event.type)} — ${esc(event.title)}</h3>
      <span class="statusPill ${statusInfo.cls}">${esc(statusInfo.text)}</span>
    </div>
    <div class="eventMeta">${esc(dateRangeText(event))}${event.host ? ` · Host: ${esc(event.host)}` : ''}</div>
    <p class="eventSummary">${esc(event.description || '')}</p>
    ${event.eligibility ? `<p class="muted"><strong>Eligibility:</strong> ${esc(event.eligibility)}</p>` : ''}
    ${event.rewards ? `<p class="muted"><strong>Rewards:</strong> ${esc(event.rewards)}</p>` : ''}
    ${resultsHtml}
    ${event.partnerId ? `<p class="muted"><a href="/partners/#partner-${esc(event.partnerId)}">See related partner record →</a></p>` : ''}
    <div class="eventLinks">${participateLink}${articleLink}${evidenceLinks}</div>
  `;
  return el;
}

function renderBucket(bucket) {
  currentBucket = bucket;
  document.querySelectorAll('#eventTabs .tab').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-bucket') === bucket);
  });
  const grid = document.getElementById('eventGrid');
  if (!grid || !lastGroups) return;
  const list = lastGroups[bucket] || [];
  grid.innerHTML = '';
  if (!list.length) {
    grid.innerHTML = `<div class="muted">${esc(EMPTY_MESSAGES[bucket] || 'Nothing here yet.')}</div>`;
    return;
  }
  list.forEach((event, i) => grid.appendChild(renderEventCard(event, lastGroups, bucket === 'upcoming' && i === 0)));
}

async function loadEventsStatus() {
  try {
    const res = await hubApiFetch('/api/events/status');
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error || 'events_status_failed');
    lastGroups = data.groups || { upcoming: [], live: [], completed: [], cancelledOrPostponed: [] };
    renderBucket(currentBucket);

    const heroUpcoming = document.getElementById('heroEventsUpcoming');
    if (heroUpcoming) heroUpcoming.textContent = lastGroups.upcoming.length;
    const heroCompleted = document.getElementById('heroEventsCompleted');
    if (heroCompleted) heroCompleted.textContent = lastGroups.completed.length;
    const heroLive = document.getElementById('heroEventsLive');
    if (heroLive) heroLive.textContent = lastGroups.live.length;
    const heroCancelled = document.getElementById('heroEventsCancelled');
    if (heroCancelled) heroCancelled.textContent = lastGroups.cancelledOrPostponed.length;
  } catch (e) {
    console.warn('[events] status load failed:', e);
    const grid = document.getElementById('eventGrid');
    if (grid) grid.innerHTML = '<p class="muted">⚠️ Could not load event records right now. Try refreshing.</p>';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('#eventTabs .tab').forEach((btn) => {
    btn.addEventListener('click', () => renderBucket(btn.getAttribute('data-bucket')));
  });
  loadEventsStatus();
});

function wireNavWalletConnect() {
  document.getElementById('navWalletConnect')?.addEventListener('click', (e) => {
    walletLogin({ triggerBtn: e.currentTarget, onSuccess: () => window.location.reload() });
  });
  if (getAuth().session) setConnectedUi(getCachedWallet() || 'connected');
  refreshWalletBalance();
}
document.addEventListener('DOMContentLoaded', wireNavWalletConnect);
