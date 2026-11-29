import { describe, expect, it } from "vitest";
import { handleSuggest, type SuggestDeps } from "./handleSuggest";

const post = (body: unknown) =>
  new Request("http://localhost/api/suggestions", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

const columnsRequest = {
  engagementId: "eng-1",
  kind: "columns",
  items: [
    { id: "Doc No.", text: 'Header "Doc No." in the journal export; sample values: JE0001, JE0002' },
    { id: "Posting dt", text: 'Header "Posting dt" in the journal export; sample values: 2026-01-03' },
  ],
  targets: ["Entry number", "Date", "Account", "Description", "Amount"],
};

/** An in-memory stand-in for the suggestions table. */
function memoryCache(): NonNullable<SuggestDeps["cache"]> {
  const store = new Map<string, unknown>();
  return {
    get: async (engagementId, key) => store.get(`${engagementId}|${key}`) ?? null,
    set: async (engagementId, key, value) => void store.set(`${engagementId}|${key}`, value),
  };
}

const deps = (over: Partial<SuggestDeps> = {}): SuggestDeps => ({
  canPrepare: async () => true,
  model: async () => ({
    suggestions: [
      { id: "Doc No.", target: "Entry number", reasoning: "Document numbers group journal lines into entries." },
      { id: "Posting dt", target: "Date", reasoning: "A posting date." },
    ],
  }),
  ...over,
});

describe("handleSuggest", () => {
  it("returns a target and reasoning for each item it was asked about", async () => {
    const res = await handleSuggest(post(columnsRequest), deps());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      suggestions: [
        { id: "Doc No.", target: "Entry number", reasoning: "Document numbers group journal lines into entries." },
        { id: "Posting dt", target: "Date", reasoning: "A posting date." },
      ],
    });
  });

  it("drops anything outside the allowed targets or the items asked, and never passes amounts through", async () => {
    const model: SuggestDeps["model"] = async () => ({
      suggestions: [
        { id: "Doc No.", target: "Entry number", reasoning: "Entry numbers.", amount: 4200 },
        { id: "Posting dt", target: "Invented field", reasoning: "?" },
        { id: "Not asked", target: "Date", reasoning: "?" },
      ],
    });

    const res = await handleSuggest(post(columnsRequest), deps({ model }));

    expect(await res.json()).toEqual({ suggestions: [{ id: "Doc No.", target: "Entry number", reasoning: "Entry numbers." }] });
  });

  it("rejects a request from someone who can't prepare the engagement", async () => {
    const res = await handleSuggest(post(columnsRequest), deps({ canPrepare: async () => false }));

    expect(res.status).toBe(403);
  });

  it("rejects an unknown kind of suggestion or a malformed request", async () => {
    const badKind = await handleSuggest(post({ ...columnsRequest, kind: "amounts" }), deps());
    const noItems = await handleSuggest(post({ ...columnsRequest, items: "x" }), deps());

    expect([badKind.status, noItems.status]).toEqual([400, 400]);
  });

  it("returns no suggestions rather than a guess when the model fails or declines", async () => {
    const failing = await handleSuggest(post(columnsRequest), deps({ model: async () => { throw new Error("overloaded"); } }));
    const declined = await handleSuggest(post(columnsRequest), deps({ model: async () => null }));

    expect(failing.status).toBe(502);
    expect(await declined.json()).toEqual({ suggestions: [] });
  });

  describe("caching", () => {
    it("answers the same question for the same engagement from the cache, without asking the model again", async () => {
      let calls = 0;
      const model: SuggestDeps["model"] = async () => {
        calls++;
        return { suggestions: [{ id: "Doc No.", target: "Entry number", reasoning: "Entry numbers." }] };
      };
      const shared = { model, cache: memoryCache() };

      const first = await (await handleSuggest(post(columnsRequest), deps(shared))).json();
      const second = await (await handleSuggest(post(columnsRequest), deps(shared))).json();

      expect(calls).toBe(1);
      expect(second).toEqual(first);
    });

    it("asks the model again when the items, the targets or the engagement differ", async () => {
      let calls = 0;
      const model: SuggestDeps["model"] = async () => {
        calls++;
        return { suggestions: [] };
      };
      const shared = { model, cache: memoryCache() };

      await handleSuggest(post(columnsRequest), deps(shared));
      await handleSuggest(post({ ...columnsRequest, items: columnsRequest.items.slice(1) }), deps(shared));
      await handleSuggest(post({ ...columnsRequest, targets: ["Entry number", "Date"] }), deps(shared));
      await handleSuggest(post({ ...columnsRequest, engagementId: "eng-2" }), deps(shared));

      expect(calls).toBe(4);
    });

    it("doesn't cache a failure, so the next request tries the model again", async () => {
      let calls = 0;
      const model: SuggestDeps["model"] = async () => {
        calls++;
        if (calls === 1) throw new Error("overloaded");
        return { suggestions: [{ id: "Doc No.", target: "Entry number", reasoning: "Entry numbers." }] };
      };
      const shared = { model, cache: memoryCache() };

      const failed = await handleSuggest(post(columnsRequest), deps(shared));
      const retried = await (await handleSuggest(post(columnsRequest), deps(shared))).json();

      expect(failed.status).toBe(502);
      expect(retried.suggestions).toHaveLength(1);
    });

    it("still drops anything outside the allowed targets when the answer comes from the cache", async () => {
      const cache = memoryCache();
      const model: SuggestDeps["model"] = async () => ({ suggestions: [{ id: "Doc No.", target: "Invented field", reasoning: "?" }] });

      await handleSuggest(post(columnsRequest), deps({ model, cache }));
      const cached = await (await handleSuggest(post(columnsRequest), deps({ model, cache }))).json();

      expect(cached).toEqual({ suggestions: [] });
    });
  });
});
