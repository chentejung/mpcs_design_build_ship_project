import { createHash } from "node:crypto";
import { INSTRUCTIONS, SUGGESTION_KINDS, type SuggestionKind } from "./instructions";

export type SuggestItem = { id: string; text: string };
export type Suggestion = { id: string; target: string; reasoning: string };

/** A language model asked for suggestions: returns the parsed JSON object, or null if it declined. */
export type SuggestModel = (task: { system: string; user: string; targets: string[] }) => Promise<unknown | null>;

export type SuggestDeps = {
  model: SuggestModel;
  /** Whether the caller may prepare (upload, map, classify on) this engagement. */
  canPrepare: (engagementId: string) => Promise<boolean>;
  /**
   * Claims one model call against the caller's hourly allowance; false once it is used up. Only
   * questions the cache can't answer count, so re-opening a page costs nothing.
   */
  claimModelCall?: () => Promise<boolean>;
  /**
   * The model's earlier answers, per engagement and question. The same file version gives the same
   * items, so asking again (or re-running) doesn't call the model twice.
   */
  cache?: {
    get: (engagementId: string, key: string) => Promise<unknown | null>;
    set: (engagementId: string, key: string, value: unknown) => Promise<void>;
  };
};

/** Identifies one question: the kind, the items asked about and the allowed targets. */
export function questionKey(kind: SuggestionKind, items: SuggestItem[], targets: string[]): string {
  return createHash("sha256").update(JSON.stringify([INSTRUCTIONS[kind], items, targets])).digest("hex");
}

export const MAX_ITEMS = 200;
/** Caps on what one request may send the model, so a request can't run up the bill. */
export const MAX_TEXT = 1000;
export const MAX_ID = 200;
export const MAX_TARGETS = 300;
export const MAX_TARGET = 200;
/** Model calls each auditor may make per hour (enforced by the database, see migration 0011). */
export const MODEL_CALLS_PER_HOUR = 30;

function parseRequest(body: unknown) {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b.engagementId !== "string" || !SUGGESTION_KINDS.includes(b.kind as SuggestionKind)) return null;
  if (!Array.isArray(b.items) || !b.items.every((i) => i && typeof i.id === "string" && typeof i.text === "string")) return null;
  if (!Array.isArray(b.targets) || !b.targets.length || !b.targets.every((t) => typeof t === "string")) return null;
  return { engagementId: b.engagementId, kind: b.kind as SuggestionKind, items: b.items as SuggestItem[], targets: b.targets as string[] };
}

/**
 * POST /api/suggestions: AI suggestions for column mappings, account mappings or classifications.
 * Only ids that were asked about and targets from the allowed list come back, with reasoning.
 */
export async function handleSuggest(request: Request, deps: SuggestDeps): Promise<Response> {
  let req: ReturnType<typeof parseRequest>;
  try {
    req = parseRequest(await request.json());
  } catch {
    req = null;
  }
  if (!req) return Response.json({ error: "Expected { engagementId, kind, items: {id, text}[], targets: string[] }." }, { status: 400 });
  if (req.items.length > MAX_ITEMS) return Response.json({ error: `At most ${MAX_ITEMS} items per request.` }, { status: 400 });
  if (req.targets.length > MAX_TARGETS || req.targets.some((t) => t.length > MAX_TARGET)) {
    return Response.json({ error: `At most ${MAX_TARGETS} targets of up to ${MAX_TARGET} characters.` }, { status: 400 });
  }
  if (req.items.some((i) => i.id.length > MAX_ID || i.text.length > MAX_TEXT)) {
    return Response.json({ error: `Each item's text can be at most ${MAX_TEXT} characters.` }, { status: 400 });
  }
  if (!(await deps.canPrepare(req.engagementId))) {
    return Response.json({ error: "Only the engagement's preparers can ask for suggestions." }, { status: 403 });
  }
  if (!req.items.length) return Response.json({ suggestions: [] });

  const key = questionKey(req.kind, req.items, req.targets);
  let raw: unknown = deps.cache ? await deps.cache.get(req.engagementId, key) : null;
  if (raw === null) {
    if (deps.claimModelCall && !(await deps.claimModelCall())) {
      return Response.json({ error: `You've used this hour's ${MODEL_CALLS_PER_HOUR} AI suggestions. Map these by hand or try again later.` }, { status: 429 });
    }
    try {
      raw = await deps.model({
        system: INSTRUCTIONS[req.kind],
        user: [`Allowed targets: ${req.targets.map((t) => JSON.stringify(t)).join(", ")}`, "", "Items:", ...req.items.map((i) => `- id ${JSON.stringify(i.id)}: ${i.text}`)].join("\n"),
        targets: req.targets,
      });
    } catch (err) {
      console.error("suggestion model failed", err);
      return Response.json({ error: "The suggestion service is unavailable. Map these by hand or try again shortly." }, { status: 502 });
    }
    // A declined answer (null) isn't cached, so the next request asks again.
    if (raw !== null && deps.cache) await deps.cache.set(req.engagementId, key, raw);
  }

  const asked = new Set(req.items.map((i) => i.id));
  const allowed = new Set(req.targets);
  const suggestions: Suggestion[] = [];
  for (const s of (raw as { suggestions?: unknown[] } | null)?.suggestions ?? []) {
    const { id, target, reasoning } = (s ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || !asked.has(id) || typeof target !== "string" || !allowed.has(target)) continue;
    asked.delete(id);
    suggestions.push({ id, target, reasoning: typeof reasoning === "string" ? reasoning : "" });
  }
  return Response.json({ suggestions });
}
