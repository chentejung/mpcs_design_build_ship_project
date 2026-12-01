/**
 * The Claude Code skills' command line over the examination engine (ADR 0003): every amount comes
 * from web/src/lib/engine, read from an engagement folder by web/src/lib/folder.
 *
 *   npm run --silent --prefix web audit -- <command> …     (from the repo root; paths are relative to it)
 *
 *   scan <eng> [--out f]              what the folder still needs: missing files, file problems,
 *                                     column proposals, account mappings, lines to classify (JSON)
 *   preview <eng> [--out f]           the result a run would record now, writing nothing (JSON)
 *   run <eng> [--narratives f] [--by name]
 *                                     runs the engine and records runs/<run-id>/ (run.json, flags.md,
 *                                     workpapers.xlsx); refreshes status.html
 *   status <eng> [--open] [--live]    writes status.html from the latest run; --open serves and opens it
 *   adjust add <eng> <file.json>      records confirmed proposed adjustments in adjustments.json
 *   adjust apply <eng> [run-id]       writes adjusted-statements.md and .xlsx from an examined run
 *   fixtures <dir> [--force]          writes the four demo engagements (Harbour, Bayside, Meridian,
 *                                     Northwind) with answer keys
 *   check <run.json> <answer-key.json>
 *                                     compares a run with an answer key; exits 1 on a mismatch
 */
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AnswerKey } from "../src/lib/engine/fixtures";
import {
  addAdjustments,
  applyAdjustments,
  checkAgainstAnswerKey,
  examineFolder,
  recordRun,
  renderCheckReport,
  scanFolder,
  writeFixtureFolders,
  writeStatusPage,
  type RunRecord,
} from "../src/lib/folder";

const base = process.env.INIT_CWD ?? process.cwd();
const here = path.dirname(new URL(import.meta.url).pathname);
const rel = (p: string) => path.relative(base, p) || ".";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parse(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) positional.push(a);
    else if (["--out", "--narratives", "--by"].includes(a)) flags[a.slice(2)] = argv[++i] ?? fail(`${a} needs a value.`);
    else flags[a.slice(2)] = true;
  }
  return { positional, flags };
}

const folderArg = (p: string | undefined, usage: string) => {
  if (!p) fail(`Usage: ${usage}`);
  const dir = path.resolve(base, p);
  if (!fs.existsSync(dir)) fail(`No such folder: ${dir}`);
  return dir;
};

function emit(value: unknown, out: string | true | undefined) {
  const text = JSON.stringify(value, null, 2) + "\n";
  if (typeof out === "string") {
    const file = path.resolve(base, out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    console.log(rel(file));
  } else process.stdout.write(text);
}

const readJson = (p: string) => {
  const file = path.resolve(base, p);
  if (!fs.existsSync(file)) fail(`No such file: ${file}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
};

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positional, flags } = parse(rest);

  switch (command) {
    case "scan": {
      const dir = folderArg(positional[0], "scan <engagement-folder> [--out file]");
      emit(await scanFolder(dir), flags.out);
      return;
    }
    case "preview": {
      const dir = folderArg(positional[0], "preview <engagement-folder> [--out file]");
      const { result } = await examineFolder(dir);
      emit({ note: "A preview: nothing was recorded. Narrative keys must come from this result.", result }, flags.out);
      return;
    }
    case "run": {
      const dir = folderArg(positional[0], "run <engagement-folder> [--narratives file] [--by name]");
      const narratives = typeof flags.narratives === "string" ? readJson(flags.narratives) : undefined;
      const { runId, runDir, record } = await recordRun(dir, { narratives, startedBy: typeof flags.by === "string" ? flags.by : undefined });
      await writeStatusPage(dir);
      emit(summary(record, runId, runDir), undefined);
      return;
    }
    case "status": {
      const dir = folderArg(positional[0], "status <engagement-folder> [--open] [--live]");
      const page = await writeStatusPage(dir, { live: flags.live === true });
      if (!flags.open) {
        console.log(rel(page));
        return;
      }
      const url = await serveUrl(dir);
      const opened = url ? openInBrowser(url) : null;
      emit(
        {
          page: rel(page),
          url,
          opened: opened ?? false,
          note: opened ? `Opened with ${opened}.` : url ? "No browser opener available here; open the URL yourself (VS Code forwards the port)." : "Could not start the local server; open the file directly.",
        },
        undefined,
      );
      return;
    }
    case "adjust": {
      const [sub, eng, arg] = positional;
      if (sub === "add") {
        const dir = folderArg(eng, "adjust add <engagement-folder> <adjustments.json>");
        if (!arg) fail("Usage: adjust add <engagement-folder> <adjustments.json>");
        const input = readJson(arg);
        const out = await addAdjustments(dir, Array.isArray(input) ? input : [input]);
        await writeStatusPage(dir);
        emit(out, undefined);
      } else if (sub === "apply") {
        const dir = folderArg(eng, "adjust apply <engagement-folder> [run-id]");
        const out = await applyAdjustments(dir, arg);
        await writeStatusPage(dir);
        emit({ runId: out.runId, applied: out.applied, corrections: out.corrections, outputs: out.outputs.map(rel) }, undefined);
      } else fail("Usage: adjust add <engagement-folder> <adjustments.json> | adjust apply <engagement-folder> [run-id]");
      return;
    }
    case "fixtures": {
      if (!positional[0]) fail("Usage: fixtures <dir> [--force]");
      const written = await writeFixtureFolders(path.resolve(base, positional[0]), { force: flags.force === true });
      emit(written.map((w) => ({ ...w, folder: rel(w.folder), answerKey: rel(w.answerKey) })), undefined);
      return;
    }
    case "check": {
      const [runFile, keyFile] = positional;
      if (!runFile || !keyFile) fail("Usage: check <run.json> <answer-key.json>");
      const report = checkAgainstAnswerKey(readJson(runFile) as RunRecord, readJson(keyFile) as AnswerKey);
      console.log(renderCheckReport(report));
      process.exit(report.ok ? 0 : 1);
    }
    default:
      fail(`Unknown command "${command ?? ""}". Commands: scan, preview, run, status, adjust add|apply, fixtures, check.`);
  }
}

function summary(record: RunRecord, runId: string, runDir: string) {
  const r = record.result;
  const outputs = fs.readdirSync(runDir).map((f) => rel(path.join(runDir, f)));
  if (r.outcome === "refused") return { runId, outcome: r.outcome, problems: r.problems.map((p) => p.message), outputs };
  return {
    runId,
    outcome: r.outcome,
    differences: r.differences.length,
    statementDifferences: r.statements.differences.length,
    judgementFlags: {
      "above-pm": r.judgementFlags.filter((f) => f.rank === "above-pm").length,
      between: r.judgementFlags.filter((f) => f.rank === "between").length,
      "clearly-trivial": r.judgementFlags.filter((f) => f.rank === "clearly-trivial").length,
    },
    fluctuationsNeedingExplanation: r.fluctuations.filter((f) => f.needsExplanation).length,
    narratives: Object.keys(record.narratives).length,
    outputs,
  };
}

/** A running serve-status.mjs for this folder (reused if alive), as http://localhost:<port>/status.html. */
async function serveUrl(dir: string): Promise<string | null> {
  const stateFile = path.join(dir, ".status-server.json");
  const read = (): { pid?: number; port?: number } | null => {
    try {
      return JSON.parse(fs.readFileSync(stateFile, "utf8"));
    } catch {
      return null;
    }
  };
  const alive = async (st: { pid?: number; port?: number } | null) => {
    if (!st?.pid || !st?.port) return false;
    try {
      process.kill(st.pid, 0);
    } catch {
      return false;
    }
    return new Promise<boolean>((resolve) => {
      const req = http.request({ host: "127.0.0.1", port: st.port, path: "/status.html", method: "HEAD", timeout: 1000 }, (res) => resolve(res.statusCode === 200));
      req.on("error", () => resolve(false));
      req.on("timeout", () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    });
  };
  let st = read();
  if (!(await alive(st))) {
    fs.rmSync(stateFile, { force: true });
    spawn(process.execPath, [path.join(here, "serve-status.mjs"), dir], { detached: true, stdio: "ignore" }).unref();
    for (let i = 0; i < 30 && !(await alive((st = read()))); i++) await new Promise((r) => setTimeout(r, 100));
    if (!(await alive(st))) return null;
  }
  return `http://localhost:${st!.port}/status.html`;
}

/** Opens a URL in the user's browser; returns the opener used, or null. */
function openInBrowser(url: string): string | null {
  const candidates: [string, string[]][] = [];
  if (process.env.BROWSER) candidates.push([process.env.BROWSER, [url]]);
  if (process.platform === "darwin") candidates.push(["open", [url]]);
  else if (process.platform === "win32") candidates.push(["cmd", ["/c", "start", "", url]]);
  else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) candidates.push(["xdg-open", [url]]);
  for (const [cmd, args] of candidates) {
    try {
      execFileSync(cmd, args, { stdio: "ignore", timeout: 10000 });
      return path.basename(cmd);
    } catch {
      /* try the next opener */
    }
  }
  return null;
}

main().catch((e) => fail((e as Error).message));
