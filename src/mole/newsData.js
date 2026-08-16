/**
 * WinLEW News Center — the article registry.
 *
 * This file is the ONLY source of truth for /news/. Both the index and every
 * article page are generated from it by `npm run news:build`, the same shape as
 * build-roadmap.mjs and build-sitemap.mjs, whose outputs are likewise committed.
 *
 * WHY GENERATED STATIC HTML, NOT CLIENT-SIDE RENDERING
 *
 * /modules/ renders from /api/modules/status and is the obvious precedent, but
 * it cannot work here for two reasons that are not stylistic:
 *
 *  1. Social previews. Discord and X read og: tags out of the raw HTML — they
 *     do not run JavaScript. A client-rendered article would share as a bare
 *     URL forever, which is most of what a news section is for.
 *  2. The archive has to outlive the backend. Apache 404s every /api/ path on
 *     winlew.co (only /verify/api-proxy.php reaches Node), and that hop has
 *     gone down. A permanent record that disappears during an outage is not a
 *     permanent record.
 *
 * So articles are real files at real URLs. No CMS, no runtime dependency, and
 * nothing to keep running for the archive to stay readable.
 *
 * ADDING AN ARTICLE
 *
 *   1. Add an entry below.
 *   2. `npm run news:build`
 *   3. Commit the generated files under src/public/news/.
 *
 * Set `status: "draft"` while writing. Drafts are never written to disk, never
 * listed, and have no URL — see test/mole/newsData.test.mjs, which fails if a
 * draft's slug appears anywhere under src/public/news/.
 */

export const NEWS_STATUSES = Object.freeze({
  DRAFT: "draft",
  PUBLISHED: "published",
});

/**
 * Categories. The emoji is decorative — every card also carries the text
 * label, so a platform without the glyph still says what the article is.
 */
export const NEWS_CATEGORIES = Object.freeze({
  announcements: { label: "Announcements", emoji: "📢" },
  development: { label: "Development", emoji: "🛠️" },
  security: { label: "Security", emoji: "🔐" },
  burns: { label: "Burns", emoji: "🔥" },
  governance: { label: "Governance", emoji: "🏛️" },
  ecosystem: { label: "Ecosystem", emoji: "🌎" },
  milestones: { label: "Milestones", emoji: "🏆" },
  community: { label: "Community", emoji: "🤝" },
});

/** Recommended hero ratio. Kept here so future graphics use one template. */
export const NEWS_HERO_RATIO = "16 / 9";

/**
 * Reading time, computed rather than authored.
 *
 * A hand-typed "4 min read" is the RELEASE_VERSION bug in miniature: right on
 * the day it ships, wrong after the first edit, and nobody notices. 200 wpm is
 * the usual prose estimate; the floor of 1 stops a short notice reading
 * "0 min read".
 */
export function readingTimeMinutes(html) {
  const words = String(html || "")
    .replace(/<[^>]+>/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/**
 * ARTICLES, newest first.
 *
 * Fields:
 *   slug       URL segment. /news/<slug>/ — permanent, never rename a published one.
 *   status     draft | published
 *   featured   at most one true; the builder throws on more than one.
 *   category   key of NEWS_CATEGORIES
 *   title      headline
 *   subtitle   one-line standfirst, also the og:description
 *   date       ISO date (publication)
 *   image      hero, from /images/news/ — omit rather than reuse an unrelated one
 *   imageAlt   required whenever image is set
 *   body       article HTML
 *   sources    optional [{label, url}] — the "Verify / Sources" block
 *   related    optional [{label, path}] — existing WinLEW pages
 */
export const NEWS_ARTICLES = Object.freeze([
  {
    slug: "security-update-august-16-2026",
    status: NEWS_STATUSES.PUBLISHED,
    featured: true,
    category: "security",
    title: "The Guard Was Watching.",
    subtitle:
      "How The Mole Guard detected abnormal wallet activity in real time — and what WinLEW did next.",
    date: "2026-08-16",
    image: "/images/news/security-update-august-16-2026.png",
    // Alt describes what is actually in the frame. The source is 1024x1024 and
    // the hero renders 16:9, so object-fit centre-crops it — the mole's face
    // and the dog stay in view and the baked-in banner text falls outside.
    imageAlt:
      "The WinLEW Watch Dog \u2014 an armoured mole in a visored helmet holding a snarling guard dog, against a starfield",
    // Deliberately narrow. Everything below is established by the incident
    // record; nothing is inferred, and no detection threshold, time window or
    // configuration value appears anywhere — publishing those would tell the
    // next person exactly how to stay under them.
    body: `
<p>In the early hours of <strong>August 16, 2026</strong>, WinLEW's monitoring reported an unusual pattern: the same wallet signing in over and over, and then, in short bursts, a run of wallets that had never been seen before.</p>

<p>None of it looked like people using the site.</p>

<h2>What was observed</h2>
<p>Three things stood out, all of them visible in the live log as they happened:</p>
<ul>
  <li>repeated wallet-only sessions from the same wallet in quick succession</li>
  <li>bursts of newly created wallets signing in for the first time</li>
  <li>the two patterns repeating over roughly forty minutes</li>
</ul>

<p>A wallet-only session is the lightest form of access WinLEW offers. It lets someone connect and look around without linking a Discord account, and deliberately unlocks nothing that pays out. That distinction turned out to matter.</p>

<h2>What was done</h2>
<p>The activity was watched in real time rather than discovered afterwards. While it was ongoing, the bot was taken offline so that changes could be made without racing whoever was generating the wallets, and the logs and on-chain evidence were preserved before anything was modified.</p>

<p>The Mole Guard — WinLEW's own monitoring bot — was the tool used throughout the response, both to see the pattern and to check it against records afterwards.</p>

<h2>What was not reached</h2>
<p>This is the part worth stating plainly, because it is the part that was checked rather than assumed. Every wallet involved was compared against WinLEW's own records:</p>
<ul>
  <li><strong>No funds were taken.</strong></li>
  <li>None of the wallets reached the <a href="/faucet/">faucet claim system</a>.</li>
  <li>None of them appeared in faucet registrations.</li>
  <li>Nothing was paid out to any of them.</li>
</ul>

<p>Signing in cost the project nothing. The systems that move tokens sit behind separate checks, and those checks held.</p>

<h2>What changed afterwards</h2>
<p>The response did not stop at "nothing was taken." Several protections were strengthened in the days that followed:</p>
<ul>
  <li>Wallet verification now measures how long an identity has <em>existed</em>, not merely that it exists.</li>
  <li>Every path that releases tokens — faucet, rewards and game payouts alike — now passes through a single shared block list. One of them previously did not.</li>
  <li>Bursts of anonymous sign-ins are now detected automatically rather than by someone happening to watch the channel.</li>
  <li>Every automated refusal now tells the person how to appeal it, because these checks can be wrong about real people.</li>
</ul>

<p>The investigation continued after the immediate response, including tracing the on-chain funding relationships between the wallets involved. That work is ongoing.</p>

<h2>What we are not saying</h2>
<p>WinLEW is not naming anyone, and is not calling this an attack by a named party. What is established is a pattern of automated wallet creation and sign-ins. Intent is not something a log can prove, and we would rather publish less than publish something we cannot stand behind.</p>

<p>We are also not publishing the specific thresholds, timings or configuration involved in detection. Those details would help the next attempt more than they would help anyone reading this.</p>

<h2>Why this is published at all</h2>
<p>Nothing was lost, so nothing obliged us to write this. We are publishing it because a project that only reports its good days is not being transparent — it is marketing. The record should show what happened and how it was handled, including the part where a gap was found in the payout checks and closed.</p>
`,
    sources: [
      {
        label: "View the original announcement on X",
        url: "https://x.com/LewSales/status/2088920058508484742",
      },
      { label: "Transparency Center — reserves, locks and burns", url: "/transparency/" },
      { label: "How abuse is detected and decided", url: "/policies/abuse/" },
    ],
    related: [
      { label: "Transparency Center", path: "/transparency/" },
      { label: "Discord Bots", path: "/discord-bots/" },
      { label: "System Status", path: "/health/" },
    ],
  },

  {
    // DRAFT — the owner's mock-up, corrected. Not published until approved.
    //
    // THE ONE THING THAT HAD TO CHANGE: the mock-up said "THE SNAPSHOT HAS
    // ALREADY BEEN TAKEN." It has not (owner confirmed 2026-08-16). That
    // sentence is load-bearing — the entire fairness argument rests on it —
    // and publishing it on a site built around checkable claims would put a
    // false statement in the worst possible place. Rewritten to describe what
    // WILL happen, with a slot/timestamp to fill in once it does.
    //
    // Arithmetic verified rather than copied: 300,000/week over 90 days is
    // 12.857 weeks = 3,857,143, so "~3.86M" is right; 3M + 2M + 1M = 6M is
    // right. Both kept.
    //
    // DATES are placeholders. A campaign with no end date cannot be run
    // fairly and cannot be audited afterwards.
    slug: "liquidity-and-hodl-campaign",
    status: NEWS_STATUSES.DRAFT,
    featured: false,
    category: "announcements",
    title: "Fine. Let's Make This More Interesting.",
    subtitle:
      "1,000,000 $WinLEW to one random participant — and you do not have to provide liquidity to qualify.",
    date: "2026-08-16",
    body: `
<p>The last $WinLEW liquidity push didn't exactly move mountains.</p>

<p>After thinking about it — that's fair. Not everyone holds enough SOL and $WinLEW to comfortably provide liquidity. Not everyone understands LPs yet. And nobody should lock up capital or take on liquidity-pool risk just to support a project.</p>

<p>So the challenge is changing.</p>

<h2>1,000,000 $WinLEW goes to one random participant</h2>
<p>And you do <strong>not</strong> have to provide liquidity to qualify.</p>

<h2>How you enter</h2>
<p>During the campaign window, two things count:</p>
<ul>
  <li><strong>Buy and hold $WinLEW</strong>, or</li>
  <li><strong>Add liquidity</strong> to the $WinLEW / SOL Raydium pool.</li>
</ul>
<p>Do either and your wallet joins the eligible pool. Entry is not weighted by size — a small participant and a large one hold the same single entry.</p>

<h2>The snapshot</h2>
<p>A holder snapshot marks the campaign's starting point, so nobody has to prove anything afterwards with screenshots. It is taken from the chain, and both the slot number and the timestamp are published here once it exists.</p>
<p><strong>Status: not yet taken.</strong> It will be taken at the campaign start time above, <em>after</em> the Burn Wallet finished locking its tokens on August 16, 2026. That lock is not liquidity and does not count as campaign participation.</p>
<p>Once the snapshot is taken, this section is updated with its exact slot so anyone can reproduce the starting balances themselves. Until then, treat the campaign as not yet started.</p>

<h2>If participation grows</h2>
<p>At least one participant receives 1,000,000 $WinLEW. That part is committed.</p>
<p>Beyond that, the prize pool <em>may</em> grow to three winners — 3,000,000 / 2,000,000 / 1,000,000, 6,000,000 total. To be clear about what that is: it is discretionary, decided by the project, and not a promise. Only the single 1,000,000 prize is committed.</p>
<p>The original liquidity challenge also still stands. With enough real liquidity participation, the proposed 90-day Raydium farm goes ahead: 300,000 $WinLEW per week for 90 days, about 3,857,143 $WinLEW in farm rewards.</p>

<h2>Risks, plainly</h2>
<ul>
  <li>Nothing here is presented as guaranteed profit, and buying a token is not an investment recommendation.</li>
  <li>Providing liquidity carries additional risk, including <strong>impermanent loss</strong> — you can withdraw less value than you deposited even if the price rises.</li>
  <li>The prize is a fixed number of $WinLEW, not a fixed value. $WinLEW's price can fall.</li>
  <li>Participate within your means, and do your own research.</li>
</ul>

<h2>Proof of Value, not Proof of Wealth</h2>
<p>That line is the whole point, so it is worth being straight about the tension in it: both entry routes above currently involve spending money, which is closer to Proof of Wealth than the phrase suggests. If a free participation route is added to this campaign, it will be listed here.</p>

<p>Let everyone win.</p>
`,
    sources: [
      { label: "Raydium $WinLEW / SOL pool — add liquidity", url: "https://raydium.io/liquidity/increase/?mode=add&pool_id=5nTz6Cq7U54TArLEFMgFUatcZXh5NG9BVrecqMrJ92Lx" },
      { label: "$WinLEW contract on Solscan", url: "https://solscan.io/token/DnrcdQVH7fdbmm4EyD7LjT9mNNozF5HuWMeKcpvjpump" },
      { label: "Transparency Center — reserves, locks and burns", url: "/transparency/" },
      { label: "Community Events — campaign record", url: "/events/" },
    ],
    related: [
      { label: "Community Events", path: "/events/" },
      { label: "Transparency Center", path: "/transparency/" },
      { label: "Proof of Value", path: "/proof-of-value/" },
    ],
  },

  // ── Draft ────────────────────────────────────────────────────────────────
  // Present on purpose: it exercises the draft path (never written to disk,
  // never listed, no URL) and gives the v4 announcement somewhere to be
  // written before it is approved. Per the build brief, historical articles
  // are NOT manufactured from repository text — real backfill happens later,
  // deliberately, with approved wording.
  {
    slug: "winlew-v4",
    status: NEWS_STATUSES.DRAFT,
    featured: false,
    category: "development",
    title: "WinLEW v4.0.0",
    subtitle: "Placeholder — not yet approved for publication.",
    date: "2026-08-16",
    body: "<p>Draft. Not published.</p>",
  },
]);

/** Published only, newest first. The one accessor every consumer should use. */
export function publishedArticles(articles = NEWS_ARTICLES) {
  return articles
    .filter((a) => a.status === NEWS_STATUSES.PUBLISHED)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/**
 * The featured article, or null.
 *
 * Throws on more than one rather than silently picking: two featured articles
 * is an authoring mistake, and quietly choosing one hides it until someone
 * notices the wrong story on the front page.
 */
export function featuredArticle(articles = NEWS_ARTICLES) {
  const featured = publishedArticles(articles).filter((a) => a.featured === true);
  if (featured.length > 1) {
    throw new Error(
      `multiple_featured_articles:${featured.map((a) => a.slug).join(",")} — exactly one article may set featured: true`
    );
  }
  return featured[0] || null;
}

/** Previous/next within the published, date-sorted list. */
export function articleNeighbours(slug, articles = NEWS_ARTICLES) {
  const list = publishedArticles(articles);
  const i = list.findIndex((a) => a.slug === slug);
  if (i === -1) return { previous: null, next: null };
  return {
    // "Previous" reads as older to a person, and the list is newest-first.
    previous: list[i + 1] || null,
    next: list[i - 1] || null,
  };
}

/** Up to `limit` other published articles, preferring the same category. */
export function relatedArticles(slug, { limit = 3, articles = NEWS_ARTICLES } = {}) {
  const list = publishedArticles(articles).filter((a) => a.slug !== slug);
  const self = NEWS_ARTICLES.find((a) => a.slug === slug);
  const sameCategory = list.filter((a) => a.category === self?.category);
  const rest = list.filter((a) => a.category !== self?.category);
  return [...sameCategory, ...rest].slice(0, limit);
}

/** Categories that actually have published articles, for the filter row. */
export function activeCategories(articles = NEWS_ARTICLES) {
  const used = new Set(publishedArticles(articles).map((a) => a.category));
  return Object.entries(NEWS_CATEGORIES)
    .filter(([key]) => used.has(key))
    .map(([key, meta]) => ({ key, ...meta }));
}

export function formatArticleDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}
