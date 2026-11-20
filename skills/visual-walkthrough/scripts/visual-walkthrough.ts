#!/usr/bin/env bun
/**
 * Opens a walkthrough of a design or prototype in the browser and, by default, waits for it:
 * the user's feedback is printed to stdout as Markdown for the agent that ran this, and the
 * script exits.
 *
 *   visual-walkthrough.ts <walkthrough.json>   open it and wait for the feedback
 *   visual-walkthrough.ts <file> --no-wait     only open it
 *   visual-walkthrough.ts <file> --no-open     print the URL instead of opening the browser
 *   visual-walkthrough.ts --stop               stop the background server
 *
 * The JSON file is described in SKILL.md. Image paths in it are relative to the file.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const appDir = join(dirname(import.meta.path), "..");
const stateDir = join(homedir(), ".cache", "visual-walkthrough");
const pidFile = join(stateDir, "server.pid");
const logFile = join(stateDir, "server.log");
const secretFile = join(stateDir, "secret");
const port = Number(process.env.VISUAL_WALKTHROUGH_PORT || 5391);
const base = `http://127.0.0.1:${port}`;
const api = `${base}/__visual-walkthrough`;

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

async function createSession(input: Record<string, unknown>): Promise<{ id: string; title: string; screens: unknown[] }> {
  const response = await fetch(`${api}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Visual-Walkthrough-Secret": secret() },
    body: JSON.stringify(input),
  });
  const body = (await response.json()) as { id?: string; title?: string; screens?: unknown[]; error?: string };
  if (!response.ok || !body.id) fail(body.error ?? `could not start a walkthrough session (${response.status})`);
  return { id: body.id, title: body.title ?? "", screens: body.screens ?? [] };
}

async function waitForResult(id: string): Promise<string> {
  for (;;) {
    try {
      const response = await fetch(`${api}/sessions/${id}/result`, {
        headers: { "X-Visual-Walkthrough-Secret": secret() },
      });
      if (response.status === 200) return ((await response.json()) as { markdown: string }).markdown;
      if (response.status === 404) fail("the walkthrough session disappeared");
    } catch {
      await ensureServer();
    }
    await Bun.sleep(1500);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--stop")) return stopServer();
  const wait = !argv.includes("--no-wait");
  const unknown = argv.find((arg) => arg.startsWith("--") && arg !== "--no-wait" && arg !== "--no-open");
  if (unknown) fail(`unknown option ${unknown}`);
  const file = argv.find((arg) => !arg.startsWith("--"));
  if (!file) fail("pass the walkthrough JSON file (see SKILL.md for its shape)");

  const walkthrough = readWalkthrough(resolve(file));
  await ensureServer();
  const session = await createSession(walkthrough);
  const target = `${base}/#/${session.id}`;
  if (!argv.includes("--no-open")) openBrowser(target);
  console.log(`visual-walkthrough: opened "${session.title}" (${session.screens.length} screens)\n${target}`);

  if (!wait) return;
  console.log("visual-walkthrough: waiting for the feedback in the browser…\n");
  console.log(await waitForResult(session.id));
}

await main();
