// Launches Playwright's Chromium once, at module load, so a suite can decide to skip BEFORE node:test reads
// its `{ skip }` option. A flag set inside before() is read too late: the suite never skipped, and a missing
// browser surfaced as "Cannot read properties of undefined (reading 'newPage')" or as an empty page.
//
// On CI a failed launch is an error, not a skip: CI installs the browser, so skipping there would hide a
// broken install behind a green run.
export async function launchChromium() {
  try {
    const { chromium } = await import("playwright");
    return { browser: await chromium.launch(), skip: false };
  } catch (error) {
    if (process.env.CI) throw error;
    const reason = String(error?.message ?? error).split("\n")[0].slice(0, 200);
    return { browser: undefined, skip: `Playwright Chromium unavailable (${reason}); run: npx playwright install chromium` };
  }
}
