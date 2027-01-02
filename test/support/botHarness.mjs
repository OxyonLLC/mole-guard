// The real faucet bot with its real message handler, but no Discord: login is replaced and
// any connection outside this machine is refused. Driven over IPC, one message at a time.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "discord.js";
import { Keypair } from "@solana/web3.js";

const connect = net.Socket.prototype.connect; const refused = [];
net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0], host = typeof target === "object" ? target.host || target.path || "127.0.0.1" : args[1] || "127.0.0.1";
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) { refused.push(host); throw new Error("outside connection refused: " + host); }
  return connect.apply(this, args);
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bot-harness-")), key = path.join(dir, "throwaway-key.json");
fs.writeFileSync(key, JSON.stringify([...Keypair.generate().secretKey]));
Object.assign(process.env, { BOT_KEYPAIR_PATH: key, DISCORD_BOT_TOKEN: "synthetic-not-a-token", RPC_URL: "http://127.0.0.1:1", SOLANA_RPC: "http://127.0.0.1:1", SINGLE_INSTANCE_GUARD: "false", FAUCET_PAYOUTS_DRY_RUN: "true" });
const client = await new Promise((resolve) => { Client.prototype.login = async function () { resolve(this); return "synthetic"; }; import("../../src/faucet/bot.js"); });

let messageId = 0;
process.on("message", async ({ id, text, by, roles, times = 1 }) => {
  const replies = [];
  const message = { id: String(id || `m${++messageId}`), content: text, author: { id: by, bot: false }, mentions: { users: new Map() },
    member: roles ? { roles: { cache: new Map(roles.map((role) => [role, {}])) } } : null,
    reply: async (answer) => { const content = typeof answer === "string" ? answer : answer.content; if (content.length > 2000) throw new Error("over Discord's limit"); replies.push({ content, allowedMentions: answer.allowedMentions }); } };
  for (let i = 0; i < times; i += 1) for (const listener of client.listeners("messageCreate")) await listener(message);
  process.send({ id, replies, refused });
});
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
process.send({ ready: true });
