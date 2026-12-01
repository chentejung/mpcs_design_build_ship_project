// Writes the engine's synthetic engagements in folder layout, with their answer keys:
//   <dir>/harbour-trading-clean/      + harbour-trading-clean.answer-key.json      (Harbour Trading Ltd)
//   <dir>/bayside-co-messy/           + bayside-co-messy.answer-key.json           (Bayside Co)
//   <dir>/meridian-group/             + meridian-group.answer-key.json             (Meridian Group plc)
//   <dir>/northwind-foods-first-year/ + northwind-foods-first-year.answer-key.json (Northwind Foods Ltd)
// Preparation is written as the auditor would have confirmed it: the full account mapping, the messy
// client's journal column mapping, the journal line the messy client's auditor deferred and the line
// Meridian's auditor classified from an AI suggestion.
import fs from "node:fs";
import path from "node:path";
import type { SlotId, UploadedFile } from "@/lib/engine";
import { buildFixture, type Fixture, type FixtureVariant } from "@/lib/engine/fixtures";
import { columnMapLocation, CYCLES, SIDE_FILES, SLOT_PATHS } from "./layout";
import { renderEngagementMd } from "./settings";

export const FIXTURE_FOLDERS: Record<FixtureVariant, string> = {
  clean: "harbour-trading-clean",
  messy: "bayside-co-messy",
  group: "meridian-group",
  "first-year": "northwind-foods-first-year",
};

const writeJson = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};

export async function writeFixtureFolder(f: Fixture, folder: string) {
  const put = (rel: string, file: UploadedFile) => {
    const abs = path.join(folder, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data));
  };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, SIDE_FILES.engagement), renderEngagementMd({ client: f.client, framework: "IAS 1" }, f.settings));

  for (const [slot, file] of Object.entries(f.files) as [SlotId, UploadedFile | UploadedFile[] | undefined][]) {
    if (!file) continue;
    if (Array.isArray(file)) file.forEach((j) => put(`${SLOT_PATHS[slot]}/${j.name}`, j));
    else put(SLOT_PATHS[slot], file);
  }
  put(SLOT_PATHS.priorYearTb, f.priorFiles.priorYearTb);
  put(SLOT_PATHS.priorYearStatements, f.priorFiles.priorYearStatements);
  for (const li of CYCLES.flatMap((c) => c.lineItems)) fs.mkdirSync(path.join(folder, li.folder), { recursive: true });

  writeJson(path.join(folder, SIDE_FILES.accountMap), {
    accounts: Object.fromEntries(Object.entries(f.accountMap).map(([a, m]) => [a, { ...m, confirmed: true }])),
  });

  const maps = new Map<string, Record<string, Record<string, string>>>();
  for (const [slot, map] of Object.entries(f.columnMaps) as [SlotId, Record<string, string>][]) {
    const { file, key } = columnMapLocation(slot);
    maps.set(file, { ...(maps.get(file) ?? {}), [key]: Object.fromEntries(Object.entries(map).map(([header, field]) => [field, header])) });
  }
  for (const [file, value] of maps) writeJson(path.join(folder, file), value);

  if (Object.keys(f.classifications).length) {
    writeJson(path.join(folder, SIDE_FILES.confirmations), {
      lines: Object.fromEntries(
        Object.entries(f.classifications).map(([id, c]) => [
          id,
          {
            category: c.category,
            confirmedBy: "auditor",
            ...(c.aiSuggested ? { aiSuggested: true, suggestion: c.category } : {}),
            ...(c.category === "deferred" ? { reasoning: "Deferred by the auditor: no evidence yet of what cleared the suspense account." } : {}),
          },
        ]),
      ),
    });
  }
}

/** Writes every fixture engagement and its answer key into dir; refuses to overwrite unless force. */
export async function writeFixtureFolders(dirArg: string, options: { force?: boolean } = {}) {
  const dir = path.resolve(dirArg);
  const out: { variant: FixtureVariant; client: string; folder: string; answerKey: string }[] = [];
  for (const variant of Object.keys(FIXTURE_FOLDERS) as FixtureVariant[]) {
    const folder = path.join(dir, FIXTURE_FOLDERS[variant]);
    const answerKey = `${folder}.answer-key.json`;
    if (fs.existsSync(folder)) {
      if (!options.force) throw new Error(`${folder} already exists; pass --force to replace it (its runs are deleted).`);
      fs.rmSync(folder, { recursive: true, force: true });
    }
    const f = await buildFixture(variant);
    await writeFixtureFolder(f, folder);
    writeJson(answerKey, f.answerKey);
    out.push({ variant, client: f.client, folder, answerKey });
  }
  return out;
}
