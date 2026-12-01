/**
 * Writes each demo client's FY2026 files (the engine's fixtures) to demo-files/<client>/ for uploading
 * in the fair demo; a first-year client (Northwind) also gets last year's audited TB and statements,
 * which the auditor uploads because there is no completed FY2025 engagement. Touches no database;
 * the demo seed calls the same function.
 *
 *   npx tsx scripts/write-demo-files.ts          (from web/)
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildFixture, type Fixture, type FixtureVariant } from "../src/lib/engine/fixtures";

/** Every demo client, in the order the seed creates them. */
export const DEMO_VARIANTS: FixtureVariant[] = ["clean", "messy", "group", "first-year"];

export function writeDemoFiles(f: Fixture, root = "demo-files") {
  const dir = path.join(root, f.client);
  // Replace the folder, so files of an earlier fixture (e.g. another month layout) do not linger.
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const write = (file: { name: string; data: ArrayBuffer | Uint8Array }) =>
    writeFileSync(path.join(dir, file.name), file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data));
  for (const value of Object.values(f.files)) for (const file of Array.isArray(value) ? value : value ? [value] : []) write(file);
  if (f.firstYear) Object.values(f.priorFiles).forEach(write);
  console.log(`Wrote ${f.client}'s FY2026 files${f.firstYear ? " and last year's audited TB and statements" : ""} to ${dir}/`);
}

export async function writeAllDemoFiles(root = "demo-files") {
  const fixtures: Fixture[] = [];
  for (const v of DEMO_VARIANTS) fixtures.push(await buildFixture(v));
  fixtures.forEach((f) => writeDemoFiles(f, root));
  return fixtures;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  writeAllDemoFiles().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
