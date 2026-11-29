import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";

/** Reads the local Supabase stack's URL and keys, failing with a clear message when it isn't running. */
export default function setup(project: TestProject) {
  let out: string;
  try {
    out = execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    throw new Error("The local Supabase stack isn't running. Start it with `npx supabase start` (see README).");
  }
  const env = Object.fromEntries(
    out
      .split("\n")
      .map((line) => line.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => [m[1], m[2]]),
  );
  project.provide("supabase", {
    url: env.API_URL,
    publishableKey: env.PUBLISHABLE_KEY ?? env.ANON_KEY,
    secretKey: env.SECRET_KEY ?? env.SERVICE_ROLE_KEY,
  });
}

declare module "vitest" {
  export interface ProvidedContext {
    supabase: { url: string; publishableKey: string; secretKey: string };
  }
}
