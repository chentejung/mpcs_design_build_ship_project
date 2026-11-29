import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { SuggestModel } from "./handleSuggest";

/** Sonnet-class model for mapping and classification suggestions (PLAN.md); override with CLAUDE_MODEL. */
const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

let client: Anthropic | null = null;

/** Claude, called only from the server with the key in ANTHROPIC_API_KEY. Returns null on a refusal. */
export const claudeSuggest: SuggestModel = async ({ system, user, targets }) => {
  client ??= new Anthropic();
  const Output = z.object({
    suggestions: z.array(z.object({ id: z.string(), target: z.enum(targets as [string, ...string[]]), reasoning: z.string() })),
  });
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    // Server-side fallback if the model declines; routes by refusal category.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(Output) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") return null;
  return response.parsed_output;
};
