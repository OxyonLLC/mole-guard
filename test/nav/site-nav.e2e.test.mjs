// Browser-driven regression test for the shared site nav (src/public/assets/nav.css
// + nav.js). Serves src/public as static files on an ephemeral port and drives real
// Chromium via Playwright — no forced clicks; every interaction goes through
// Playwright's actionability checks (visible, stable, receiving pointer events)
// so a tap-interception bug fails the test instead of being silently bypassed.
//
// Requires Chromium to be installed once: `npx playwright install chromium`.
// If it isn't installed, this whole file is skipped (not failed) so `npm test`
// stays usable on machines that never run browser tests.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', '..', 'src', 'public');

// Pages that load the shared nav (src/public/assets/nav.js + nav.css). One
// representative discord-bots policy page stands in for all twelve — they
// share byte-identical nav markup from the scripted retrofit, so testing
// every copy would just repeat the same assertions twelve times.
const PAGES = [
  { path: '/', label: 'Homepage' },
  { path: '/mole-hub/', label: 'Mole Hub (reference implementation)' },
  { path: '/quiz/', label: 'Quiz' },
  { path: '/faucet/', label: 'Faucet' },
  { path: '/whitepaper/', label: 'Whitepaper' },
  { path: '/transparency/', label: 'Transparency Center' },
  { path: '/burn/', label: 'Burn Center' },
  { path: '/partners/', label: 'Sponsors & Partners' },
  { path: '/events/', label: 'Community Events' },
  { path: '/governance/', label: 'Governance' },
  { path: '/governance/proposal/?id=gov-launch-2026', label: 'Governance proposal detail (Launch record)' },
  { path: '/verify/', label: 'Verify' },
  { path: '/verify/profile.html', label: 'Dashboard (evolved from Profile, Version 2.2)' },
  { path: '/discord-bots/', label: 'Discord Bots hub' },
  { path: '/discord-bots/terms-mole.html', label: 'Discord Bots policy page (representative)' },
  { path: '/health/', label: 'Health' },
  { path: '/winlew-forge/', label: 'WinLEW Forge' },
  { path: '/modules/', label: 'Modules & Roadmap Status' },
  { path: '/modules/core-infrastructure.html', label: 'Module: Core Infrastructure (representative)' },
];

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'tablet-768', width: 768, height: 1024, isMobile: true, hasTouch: true },
  { name: 'desktop-1440', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

// Known-noisy console *text* that isn't a nav bug: this test serves plain
// static files with no backend behind it, so page-specific app.js code that
// fetches an API (quiz leaderboard, faucet status, wallet balance) or an
// external price/stats ticker logs a network failure. That's a missing-
// backend/no-internet artifact of this test harness, not a navigation defect.
// It does NOT cover generic "Failed to load resource: 404" text, since that
// text never includes the URL — a real missing shared asset (nav.js, nav.css)
// would look identical. Those are instead checked precisely via 404 response
// tracking below, which DOES know the URL.
function isIgnorableConsoleMessage(text) {
  return (
    /leaderboard load failed/.test(text) ||
    /cycle load failed/.test(text) ||
    /Failed to fetch/.test(text) ||
    /loadStats/.test(text) ||
    // Chromium logs a URL-less generic console.error for every failed
    // resource load IN ADDITION TO the 'response' event this file already
    // inspects precisely (with the URL) via isIgnorable404. Suppressing the
    // generic text here avoids double-counting the same failure; the
    // response-based check below is what actually decides pass/fail.
    /^Failed to load resource: the server responded with a status of 404/.test(text)
  );
}

// A failed/404 response is only acceptable if it's an API call (no backend
// in this test harness) or a known third-party endpoint. Anything under the
// site's own static paths (assets, css, js) failing is a real bug — most
// notably the "missing shared asset on nested routes" failure class, where a
// document-relative reference like "assets/nav.js" 404s or resolves to HTML
// once the page lives under a subdirectory.
function isIgnorable404(url) {
  const u = new URL(url);
  return u.pathname.startsWith('/api/') || u.hostname !== '127.0.0.1';
}

let server;
let baseUrl;
let browser;
let chromiumAvailable = true;

before(async () => {
  const app = express();
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
  } catch (err) {
    chromiumAvailable = false;
    console.warn(`[site-nav.e2e] Skipping: Chromium unavailable (${err.message}). Run "npx playwright install chromium" to enable this suite.`);
  }
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function openPage(viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isIgnorableConsoleMessage(msg.text())) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => {
    if (!isIgnorableConsoleMessage(err.message)) consoleErrors.push(`pageerror: ${err.message}`);
  });
  page.on('response', (res) => {
    if (res.status() === 404 && !isIgnorable404(res.url())) {
      consoleErrors.push(`404: ${res.url()}`);
    }
  });
  return { context, page, consoleErrors };
}

for (const viewport of VIEWPORTS) {
  describe(`nav @ ${viewport.name} (${viewport.width}x${viewport.height})`, () => {
    for (const { path: pagePath, label } of PAGES) {
      test(`${label} — ${pagePath}`, async (t) => {
        if (!chromiumAvailable) {
          t.skip('Chromium not installed');
          return;
        }
        const { context, page, consoleErrors } = await openPage(viewport);
        try {
          await page.goto(baseUrl + pagePath, { waitUntil: 'networkidle' });

          // Catches the class of bug found in the platform completeness
          // audit: a wide table (or any other unconstrained-width content)
          // silently making the whole PAGE scroll sideways on mobile,
          // rather than just the offending element scrolling within its
          // own container. scrollWidth still reports pre-clip content size
          // even once overflow-x:hidden is applied (that's how the DOM API
          // works), so this only catches genuinely-unclipped overflow —
          // exactly the case that's a real user-visible bug.
          const overflowsHorizontally = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
          );
          assert.equal(overflowsHorizontally, false, `${pagePath} must not cause horizontal page scroll at ${viewport.width}px (found scrollWidth > clientWidth)`);

          const toggleCount = await page.locator('.navToggle').count();
          assert.equal(toggleCount, 1, 'exactly one .navToggle button must exist');
          const toggle = page.locator('.navToggle').first();

          const toggleDisplay = await toggle.evaluate((el) => getComputedStyle(el).display);

          if (viewport.width > 860) {
            // Desktop: hamburger must be hidden, full link row visible without interaction.
            assert.equal(toggleDisplay, 'none', 'hamburger must be hidden above the 860px breakpoint');
            const linksId = await toggle.getAttribute('aria-controls');
            const linksVisible = await page.locator('#' + linksId).isVisible();
            assert.equal(linksVisible, true, 'nav links must be visible by default on desktop, no toggle needed');
          } else {
            // Mobile/tablet: hamburger visible, collapsed by default, real tap opens it.
            assert.notEqual(toggleDisplay, 'none', 'hamburger must be visible at/under the 860px breakpoint');
            await assert.doesNotReject(
              toggle.click(),
              'the hamburger must be tappable with no invisible layer intercepting the click (a forced click is never used here — a real Playwright click fails loudly if something else receives the pointer event)'
            );

            assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'aria-expanded must flip to true on open');
            const linksId = await toggle.getAttribute('aria-controls');
            assert.ok(linksId, 'toggle must have aria-controls pointing at the menu');
            const links = page.locator('#' + linksId);
            assert.equal(await links.isVisible(), true, 'menu must become visible after opening');

            // Every anchor in the open menu must have a real, non-placeholder href
            // and must actually be reachable by a real tap (not force-clicked).
            const anchors = links.locator('a[href]');
            const anchorCount = await anchors.count();
            assert.ok(anchorCount > 0, 'menu must contain at least one link');
            for (let i = 0; i < anchorCount; i += 1) {
              const href = await anchors.nth(i).getAttribute('href');
              assert.ok(href && href !== '#' && !href.startsWith('javascript:'), `menu link ${i} must not be a placeholder href (got "${href}")`);
            }

            // Tap the first non-active (non-self) link to prove real navigation
            // works end-to-end, not just that the element is visible.
            const nonActive = links.locator('a.pill:not(.active)').first();
            const hasNonActive = (await nonActive.count()) > 0;
            if (hasNonActive) {
              const href = await nonActive.getAttribute('href');
              const isInternalSamePage = href.startsWith('#');
              const urlBefore = page.url();
              await assert.doesNotReject(nonActive.tap(), 'tapping a menu link must not be blocked by an intercepting element');
              await page.waitForTimeout(300);
              if (!isInternalSamePage) {
                assert.notEqual(page.url(), urlBefore, `tapping "${href}" must navigate somewhere new`);
                // menu must not remain open/blocking on the destination page
                const stillOpen = await page.evaluate(() => {
                  const el = document.querySelector('.navLinks.navOpen');
                  return !!el;
                });
                assert.equal(stillOpen, false, 'menu must not remain open after navigating to a new page');
                await page.goBack({ waitUntil: 'networkidle' });
              }
            }

            // Reopen, then verify Escape closes it.
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            await page.keyboard.press('Escape');
            await page.waitForTimeout(150);
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'Escape must close the open menu');

            // Reopen, then verify outside-click closes it.
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
            await page.mouse.click(5, 5);
            await page.waitForTimeout(150);
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'a tap outside the menu must close it');

            // Reopening after a close must still work (no stuck state).
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'menu must be able to reopen after closing');
          }

          assert.deepEqual(consoleErrors, [], `no unexpected console errors on ${pagePath}`);
        } finally {
          await context.close();
        }
      });
    }
  });
}
