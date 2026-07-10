// Actual process entry point for the `faucetpayouts` service (see
// src/runner.js). All logic lives in payout-worker.js, which has no
// import-time side effects and is safe to import from tests — this file's
// only job is "load env, then start", so there's nothing to get confused
// about when running directly vs. being imported.
import 'dotenv/config';
import { start } from './payout-worker.js';

start();
