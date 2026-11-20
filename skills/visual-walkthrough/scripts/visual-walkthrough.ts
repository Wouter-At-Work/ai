#!/usr/bin/env bun
/**
 * Opens a walkthrough of a design or prototype in the browser and, by default, waits for it:
 * questions the user asks right away, or the round they send, are printed to stdout as Markdown
 * for the agent that ran this, and the script exits.
 *
 *   visual-walkthrough.ts <walkthrough.json>       open it and wait (the same file again: next round)
 *   visual-walkthrough.ts <file> --session <id>    upload the file as the next round of that session
 *   visual-walkthrough.ts <file> --new             start a new session even if this file has one
 *   visual-walkthrough.ts <file> --no-wait         only open it
 *   visual-walkthrough.ts <file> --no-open         print the URL instead of opening the browser
 *   visual-walkthrough.ts --wait <id>              wait again for the next questions or round
 *   visual-walkthrough.ts --answer <id> <question id> <text | @file.md>
 *   visual-walkthrough.ts --list                   the sessions that are not done yet
 *   visual-walkthrough.ts --stop                   stop the background server
 *
 * The JSON file is described in SKILL.md. Image paths in it are relative to the file.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { WaitResult } from "../shared/walkthrough.ts";

const appDir = join(dirname(import.meta.path), "..");
const stateDir = join(homedir(), ".cache", "visual-walkthrough");
const pidFile = join(stateDir, "server.pid");
const logFile = join(stateDir, "server.log");
const secretFile = join(stateDir, "secret");
const port = Number(process.env.VISUAL_WALKTHROUGH_PORT || 5391);
const base = `http://127.0.0.1:${port}`;
const api = `${base}/__visual-walkthrough`;
const self = `bun ${import.meta.path}`;

function fail(message: string): never {
  console.error(`visual-walkthrough: ${message}`);
  process.exit(1);
}

async function isRunning(): Promise<boolean> {
  try {
    const response = await fetch(api, { signal: AbortSignal.timeout(800) });
    const body = (await response.json()) as { app?: string };
    return body.app === "visual-walkthrough";
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isRunning()) return;
  mkdirSync(stateDir, { recursive: true });
  if (!existsSync(join(appDir, "node_modules"))) {
    console.log("visual-walkthrough: installing dependencies (first run)…");
    const install = spawnSync("bun", ["install"], { cwd: appDir, stdio: "inherit" });
    if (install.status !== 0) fail("bun install failed");
  }
  const log = openSync(logFile, "a");
  const child = spawn("bun", ["run", "dev"], {
    cwd: appDir,
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, VISUAL_WALKTHROUGH_PORT: String(port) },
  });
  child.unref();
  if (child.pid) writeFileSync(pidFile, String(child.pid));
  for (let attempt = 0; attempt < 60; attempt++) {
    await Bun.sleep(250);
    if (await isRunning()) return;
  }
  fail(`the server did not start on port ${port}; see ${logFile}`);
}

function stopServer() {
  if (!existsSync(pidFile)) return console.log("visual-walkthrough: no server started by this script");
  const pid = Number(readFileSync(pidFile, "utf8"));
  try {
    process.kill(-pid);
  } catch {
    try {
      process.kill(pid);
    } catch {}
  }
  rmSync(pidFile, { force: true });
  console.log(`visual-walkthrough: stopped server (pid ${pid})`);
}

function openBrowser(url: string) {
  const [command, ...args] =
    platform() === "darwin"
      ? ["open", url]
      : platform() === "win32"
        ? ["cmd", "/c", "start", "", url]
        : ["xdg-open", url];
  const child = spawn(command ?? "xdg-open", args, { detached: true, stdio: "ignore" });
  child.on("error", () => console.log(`visual-walkthrough: open ${url} in your browser`));
  child.unref();
}

/** Reads the walkthrough file and inlines each screen's image, so the server keeps its own copy. */
function readWalkthrough(path: string): Record<string, unknown> {
  if (!existsSync(path)) fail(`no such file: ${path}`);
  let manifest: { screens?: unknown };
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(manifest.screens)) fail(`${path} has no "screens" array`);
  const screens = manifest.screens.map((screen: Record<string, unknown>, index: number) => {
    if (typeof screen?.image !== "string") fail(`screen ${index + 1} has no "image" path`);
    const file = resolve(dirname(path), screen.image);
    if (!existsSync(file)) fail(`screen ${index + 1}: no such image: ${file}`);
    return { ...screen, image: { name: basename(file), data: readFileSync(file).toString("base64") } };
  });
  return { ...manifest, screens };
}

const secret = () => readFileSync(secretFile, "utf8").trim();

/** Calls the server with the secret and fails with its error message. */
async function call<T>(method: string, path: string, input?: unknown): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Visual-Walkthrough-Secret": secret() },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) fail(body.error ?? `the server answered ${response.status}`);
  return body;
}

interface Opened {
  id: string;
  title: string;
  round: number;
  continued: boolean;
  watching: boolean;
  rounds: { screens: unknown[] }[];
}

/** What the agent should do next, after the Markdown the server wrote. */
function nextSteps(id: string, result: WaitResult): string {
  if (result.kind === "questions") {
    return `## What to do

1. Answer each question, one call per question. Read its annotated screenshot first. Answer only; do not change the design or any files unless the user asks for that in the question.
   \`${self} --answer ${id} <question id> "<answer>"\` (Markdown; for a longer answer write it to a file and pass \`@<file>\`)
2. Then wait again, **with run_in_background**, for the next questions or the user's feedback on this round:
   \`${self} --wait ${id}\`
`;
  }
  if (result.kind === "done") return "Act on the feedback above, if any. The user closed the walkthrough: do not start another round.\n";
  return `## What to do

1. Act on the feedback above.
2. Capture fresh screenshots of the screens that changed and update the walkthrough file. Keep the same screen ids for the same screens, and add \`"responses": [{ "feedbackId": "<id>", "body": "Changed: …", "status": "done" }]\` for the comments you acted on (\`"wontfix"\` with the reason, or \`"question"\` to ask back).
3. Start round ${result.round + 1} on the same session, **with run_in_background**:
   \`${self} <walkthrough.json> --session ${id}\`
`;
}

/** Polls until the server has something for the agent, then prints it with the next steps. */
async function waitFor(id: string) {
  for (;;) {
    try {
      const response = await fetch(`${api}/sessions/${id}/wait`, {
        headers: { "X-Visual-Walkthrough-Secret": secret() },
      });
      if (response.status === 200) {
        const result = (await response.json()) as WaitResult;
        console.log(`${result.markdown}\nSession: \`${id}\`\n\n${nextSteps(id, result)}`);
        return;
      }
      if (response.status === 404) fail("the walkthrough session disappeared");
    } catch {
      await ensureServer();
    }
    await Bun.sleep(1500);
  }
}

/** The value after a flag, or a failure that says what is missing. */
function valueAfter(argv: string[], flag: string, what: string): string {
  const value = argv[argv.indexOf(flag) + 1];
  if (!value || value.startsWith("--")) fail(`${flag} needs ${what}`);
  return value;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--stop")) return stopServer();
  const flags = ["--no-wait", "--no-open", "--new", "--session", "--wait", "--answer", "--list"];
  const unknown = argv.find((arg) => arg.startsWith("--") && !flags.includes(arg));
  if (unknown) fail(`unknown option ${unknown}`);

  if (argv.includes("--list")) {
    await ensureServer();
    const list = await call<{ id: string; title: string; round: number; status: string; jsonPath?: string }[]>("GET", "/sessions");
    const open = list.filter((session) => session.status !== "done");
    if (open.length === 0) return console.log("visual-walkthrough: no open sessions");
    for (const session of open) {
      console.log(`${session.id}  round ${session.round}  ${session.status.padEnd(9)}  ${session.title}${session.jsonPath ? `  (${session.jsonPath})` : ""}`);
    }
    return;
  }

  if (argv.includes("--answer")) {
    const [id, question, answer] = argv.slice(argv.indexOf("--answer") + 1);
    if (!id || !question || !answer) fail("use --answer <session id> <question id> <text | @file.md>");
    const body = answer.startsWith("@") ? readFileSync(resolve(answer.slice(1)), "utf8") : answer;
    await ensureServer();
    await call("POST", `/sessions/${id}/questions/${question}/answer`, { body });
    return console.log(`visual-walkthrough: answered question ${question}; the user sees it in the browser`);
  }

  if (argv.includes("--wait")) {
    const id = valueAfter(argv, "--wait", "a session id");
    await ensureServer();
    console.log("visual-walkthrough: waiting for questions or feedback in the browser…\n");
    return waitFor(id);
  }

  const session = argv.includes("--session") ? valueAfter(argv, "--session", "a session id") : undefined;
  const file = argv.find((arg, index) => !arg.startsWith("--") && argv[index - 1] !== "--session");
  if (!file) fail("pass the walkthrough JSON file (see SKILL.md for its shape)");

  const path = resolve(file);
  const walkthrough = readWalkthrough(path);
  await ensureServer();
  const opened = await call<Opened>("POST", "/sessions", { ...walkthrough, jsonPath: path, session, fresh: argv.includes("--new") });
  const target = `${base}/#/${opened.id}`;
  const screens = opened.rounds.at(-1)?.screens.length ?? 0;
  // A page that is still open switches to the new round by itself.
  if (!argv.includes("--no-open") && !(opened.continued && opened.watching)) openBrowser(target);
  console.log(
    `visual-walkthrough: ${opened.continued ? `round ${opened.round} of` : "opened"} "${opened.title}" (${screens} screens), session ${opened.id}\n${target}`,
  );

  if (argv.includes("--no-wait")) return;
  console.log("visual-walkthrough: waiting for questions or feedback in the browser…\n");
  await waitFor(opened.id);
}

await main();
