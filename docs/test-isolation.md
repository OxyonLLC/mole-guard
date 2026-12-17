# Test isolation: what protects real data when tests run

Tests run in two modes, each with its own guard.

| Mode | Runs | Guard |
|---|---|---|
| Supervised stages (`node tools/test-audit/run.cjs <stage>`, CI "Isolated tests") | browser, staging and settlement tests | `test/support/isolation-guard.cjs`: disposable root; every write canonicalised; protected reads refused; child processes allowlisted; network denied; integrity snapshot before and after |
| Plain suite (`npm test`, `npm run test:ci`, CI "Tests") | ~200 files | `test/support/plain-suite-guard.cjs` (below) |

## The plain-suite data boundary (2026-12-04)

**Why.** An audit preload recorded every write during a full `test:ci` run.
- **Writes to real data:** ten test files wrote to the checkout's **real** data files:
  - `data/governance_*.json`;
  - `data/` and `src/data/linked_wallets.json`;
  - `src/faucet/wallet_links.json`;
  - `src/quiz/data`;
  - the payout ledger `src/data/game_payouts.json`.
- **Unsafe protection:** they relied on backing up before and restoring after. A crash or kill skips the restore, three files raced on the same file in parallel, and the governance test records that the backup was once a silent no-op that leaked test rows into real votes.
- **`.env` loads:** tests also tried to load `.env` 37 times, which on a machine with a real `.env` means production credentials and the live database.

**What the guard does.** `--require=./test/support/plain-suite-guard.cjs` is part of `npm test` and of `tools/ci/run-suite.mjs`, so it loads in every test process before any test code.

1. **Disposable data:** `DATA_DIR`, `LINKED_WALLETS_DIRS`, `FAUCET_DATA_DIR`, `QUIZ_DATA_DIR` and `GAME_PAYOUT_LEDGER_DIR` are forced to a fresh per-process directory under the OS temp dir. They are forced, not defaulted, so an inherited production value cannot leak in. The payout worker gained `GAME_PAYOUT_LEDGER_DIR`; its production default is unchanged.
2. **No `.env`, no live database:** `DOTENV_CONFIG_PATH` points at a file that does not exist, `MONGO_ENABLED=false`, and `MONGO_URI` is removed.
3. **No writes into the repository** except `.test-tmp/` and `test-results.jsonl`.
   - **Writes** are checked on both the resolved and the canonical path (the realpath of the nearest existing ancestor), so `../` traversal, symlinks and Windows junctions leading back in are refused.
   - **Removals** (`rm`, `unlink`, `rmdir`, a rename's source) canonicalise only the parent. Deleting a link is allowed; deleting something reached through a link into the repository is not.
   - **On refusal** the guard throws and the process exits 86, even if the test swallowed the error.
4. **Repository root:** the working directory must be the repository root (exit 87 otherwise).
5. **Cleanup:** on exit the guard removes its own temp directory, and only that exact directory.

`test/support/testData.mjs` gives tests the path of a data file in their disposable `DATA_DIR`. It refuses to answer when no boundary is loaded, for example `node --test <file>` run directly, instead of falling back to the real `data/`.

**Verified (2026-12-04).**
- **Full run:** a full `test:ci` run under the guard refused 0 writes, recreated none of the repository data paths above, left 0 temp directories, and produced the same pass/fail set as before.
- **Regression tests:** `test/support/plainSuiteGuard.test.mjs` (11 tests) probes, each in a child process:
  - repository writes, including swallowed errors;
  - `../` traversal;
  - writes and deletes through a junction, and deleting the junction itself;
  - rename and rm;
  - async and stream writes;
  - forced data dirs;
  - no `.env` and Mongo off;
  - the wrong working directory;
  - cleanup;
  - standing aside under the supervised guard.

  Probes target names that never exist, so a regression could not overwrite anything real.

## Limitations (known, not yet addressed)

- **Node `fs` only.** Writes by non-Node child processes (browsers, Docker, shell tools) and by native addons are not intercepted. The supervised guard allowlists child processes; the plain guard does not.
- **Writes only.** Reads of real files are allowed in the plain suite. The supervised guard refuses protected reads.
- **Network not blocked.** The plain suite doesn't block the network. A preload audit after OA-045 (#40) found 0 non-loopback connections in a full run, but nothing enforces that yet.
- **Direct runs.** A test file run with plain `node --test <file>` runs without the guard. Data-path helpers refuse in that case, but other code paths are unprotected. Use `npm test` or `--require=./test/support/plain-suite-guard.cjs`.
- **Scope.** The guard protects the repository it lives in. It does not know about data stored outside the checkout, such as a production runtime directory elsewhere; those paths are protected only because tests never get a reason to name them.
