// One process with its own MongoDB connection, driven over IPC by guestBalanceRealMongo.test.mjs.
// It can stop after its n-th write until told to go on, or kill itself there like a crash.
import { Collection } from "mongodb";
import * as rewards from "../../src/mole/rewardHistory.js";
import { getMongoDb } from "../../src/lib/mongo.js";

let rule = null, writes = 0, resume = null;
const updateOne = Collection.prototype.updateOne;
Collection.prototype.updateOne = async function (...args) {
  const result = await updateOne.apply(this, args);
  if (rule && (result.modifiedCount || result.upsertedCount) && ++writes === rule.afterWrite) {
    if (rule.action === "crash") process.kill(process.pid, "SIGKILL");
    await new Promise((resolve) => { resume = resolve; process.send({ paused: true }); });
  }
  return result;
};
process.on("message", async ({ call, args, stop, go, at }) => {
  if (go) { resume(); return; }
  rule = stop || null; writes = 0;
  while (Date.now() < (at || 0)) { /* start together */ }
  try { process.send({ result: await rewards[call](...args) }); } catch (error) { process.send({ result: { thrown: String(error?.message || error) } }); }
});
await getMongoDb();
process.send({ ready: true });
