// Path of a data file inside THIS test process's disposable DATA_DIR (set by plain-suite-guard.cjs, or by the
// supervised isolation guard). Refuses to answer when neither boundary is loaded, e.g. `node --test file`
// run directly, rather than falling back to the checkout's real data/ directory.
import path from 'node:path';

export function testDataPath(name) {
  if (!process.env.WINLEW_PLAIN_SUITE_ROOT && process.env.WINLEW_TEST_ISOLATED !== '1') {
    throw new Error('The test data boundary is not loaded: run `npm test` or `npm run test:ci` ' +
      '(or `node --require=./test/support/plain-suite-guard.cjs --test <file>`), never against the real data/.');
  }
  return path.join(path.resolve(process.env.DATA_DIR), name);
}
