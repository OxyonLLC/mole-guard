import Anthropic from "@anthropic-ai/sdk";
import dotenv from "dotenv";

dotenv.config();

let anthropic = null;

function getAnthropicClient() {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("Missing ANTHROPIC_API_KEY in .env");
  }

  if (!anthropic) {
    anthropic = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });
  }

  return anthropic;
}

export function isClaudeConfigured() {
  return Boolean(String(process.env.ANTHROPIC_API_KEY || "").trim());
}

export async function askClaude(promptOrContent, options = {}) {
  const content = options.content ?? promptOrContent;
  const messages = options.messages || [
    {
      role: "user",
      content,
    },
  ];

  const res = await getAnthropicClient().messages.create({
    model: process.env.CLAUDE_MODEL || "claude-sonnet-4-5-20250929",
    max_tokens: options.max_tokens || 500,
    temperature: options.temperature ?? 0.4,
    system:
      options.system ||
      "You are Mole-Guard AI. Assist with WinLEW, GeoAgora, and bot logic.",
    messages,
  });

  return res.content
    .map((c) => (c.type === "text" ? c.text : ""))
    .join("\n")
    .trim();
}
