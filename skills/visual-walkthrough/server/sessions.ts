import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import {
  formatFeedback,
  type AgentNote,
  type Link,
  type Screen,
  type SessionInfo,
  type SessionResult,
  type Submission,
} from "../shared/walkthrough.ts";

interface StoredSession extends SessionInfo {
  images: { file: string; type: string }[];
  result?: SessionResult;
}

const stateDir = join(homedir(), ".cache", "visual-walkthrough");
const sessionDir = join(stateDir, "sessions");
const imageDir = join(stateDir, "screens");
const feedbackDir = join(stateDir, "feedback");
const secretFile = join(stateDir, "secret");
const MAX_SCREENS = 80;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

function secret(): string {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  if (!existsSync(secretFile)) {
    writeFileSync(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(secretFile, "utf8").trim();
}

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);
const isFraction = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

function parseNotes(input: unknown, where: string): AgentNote[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) throw new Error(`${where}: annotations must be an array`);
  return input.map((raw: Record<string, unknown>, index): AgentNote => {
    const at = `${where}, annotation ${index + 1}`;
    if (!text(raw?.body)) throw new Error(`${at} has no body`);
    if (!isFraction(raw.x) || !isFraction(raw.y)) throw new Error(`${at}: x and y must be fractions between 0 and 1`);
    const sized = raw.w !== undefined || raw.h !== undefined;
    if (sized && (!isFraction(raw.w) || !isFraction(raw.h))) {
      throw new Error(`${at}: w and h must both be fractions between 0 and 1`);
    }
    return {
      x: raw.x,
      y: raw.y,
      ...(sized ? { w: raw.w as number, h: raw.h as number } : {}),
      title: text(raw.title),
      body: String(raw.body),
    };
  });
}

/** Checks the walkthrough the launcher sent and writes its screenshots next to the sessions. */
function createSession(input: Record<string, unknown>): StoredSession {
  const id = randomUUID();
  const rawScreens = input.screens;
  if (!Array.isArray(rawScreens) || rawScreens.length === 0) throw new Error("A walkthrough needs at least one screen");
  if (rawScreens.length > MAX_SCREENS) throw new Error(`At most ${MAX_SCREENS} screens per walkthrough`);

  const dir = join(imageDir, id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ids = new Set<string>();
  const images: StoredSession["images"] = [];
  const screens = rawScreens.map((raw: Record<string, unknown>, index): Screen => {
    const where = `Screen ${index + 1}`;
    if (typeof raw?.id !== "string" || !ID.test(raw.id)) {
      throw new Error(`${where}: id must be letters, digits, "-" or "_"`);
    }
    if (ids.has(raw.id)) throw new Error(`${where}: duplicate id "${raw.id}"`);
    ids.add(raw.id);
    const image = raw.image as { name?: unknown; data?: unknown } | undefined;
    const ext = /\.([a-z]+)$/i.exec(String(image?.name ?? ""))?.[1]?.toLowerCase() ?? "";
    const type = IMAGE_TYPES[ext];
    if (!type || typeof image?.data !== "string") {
      throw new Error(`${where} ("${raw.id}"): image must be a png, jpg, webp or gif`);
    }
    const file = join(dir, `${index}.${ext}`);
    writeFileSync(file, Buffer.from(image.data, "base64"), { mode: 0o600 });
    images.push({ file, type });
    return {
      id: raw.id,
      title: text(raw.title) ?? raw.id,
      description: text(raw.description),
      state: text(raw.state),
      url: typeof raw.url === "string" && /^https?:\/\//i.test(raw.url) ? raw.url : undefined,
      annotations: parseNotes(raw.annotations, `${where} ("${raw.id}")`),
    };
  });

  const rawLinks = input.links ?? [];
  if (!Array.isArray(rawLinks)) throw new Error("links must be an array");
  const links = rawLinks.map((raw: Record<string, unknown>, index): Link => {
    for (const end of ["from", "to"] as const) {
      if (typeof raw?.[end] !== "string" || !ids.has(raw[end])) {
        throw new Error(`Link ${index + 1}: "${end}" is not the id of a screen`);
      }
    }
    return { from: raw.from as string, to: raw.to as string, label: text(raw.label) };
  });

  return {
    id,
    createdAt: new Date().toISOString(),
    status: "open",
    title: text(input.title) ?? "Walkthrough",
    description: text(input.description),
    screens,
    links,
    images,
  };
}

/** Writes the screenshots with the user's marks drawn on them, and returns their paths by screen id. */
function saveAnnotated(session: StoredSession, images: Submission["images"] | undefined): Record<string, string> {
  const paths: Record<string, string> = {};
  const dir = join(feedbackDir, session.id);
  session.screens.forEach((screen, index) => {
    const match = /^data:image\/png;base64,(.+)$/.exec(images?.[screen.id] ?? "");
    if (!match?.[1]) return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `${String(index + 1).padStart(2, "0")}-${screen.id}.png`);
    writeFileSync(file, Buffer.from(match[1], "base64"), { mode: 0o600 });
    paths[screen.id] = file;
  });
  return paths;
}

function publicInfo({ images: _images, result: _result, ...info }: StoredSession): SessionInfo {
  return info;
}

/** Walkthrough sessions an agent opens and waits on. */
export function walkthroughSessions(port: number): Plugin {
  const sessions = new Map<string, StoredSession>();
  const key = secret();
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  mkdirSync(sessionDir, { recursive: true, mode: 0o700 });
  for (const file of readdirSync(sessionDir)) {
    try {
      const session = JSON.parse(readFileSync(join(sessionDir, file), "utf8")) as StoredSession;
      sessions.set(session.id, session);
    } catch {}
  }
  const save = (session: StoredSession) => {
    sessions.set(session.id, session);
    writeFileSync(join(sessionDir, `${session.id}.json`), JSON.stringify(session), { mode: 0o600 });
  };

  const hasSecret = (req: IncomingMessage) => {
    const given = Buffer.from(String(req.headers["x-visual-walkthrough-secret"] ?? ""));
    const expected = Buffer.from(key);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  const body = async (req: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  };

  const send = (res: ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
  };

  return {
    name: "visual-walkthrough-sessions",
    configureServer(server) {
      server.middlewares.use("/__visual-walkthrough", async (req, res) => {
        try {
          const origin = req.headers.origin;
          if (!allowedHosts.has(String(req.headers.host)) || (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, "")))) {
            return send(res, 403, { error: "Forbidden" });
          }
          const url = new URL(req.url ?? "/", "http://local");
          const parts = url.pathname.split("/").filter(Boolean);

          if (parts.length === 0) return send(res, 200, { app: "visual-walkthrough" });
          if (parts[0] !== "sessions") return send(res, 404, { error: "Not found" });

          if (parts.length === 1 && req.method === "POST") {
            if (!hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            let session: StoredSession;
            try {
              session = createSession((await body(req)) as Record<string, unknown>);
            } catch (error) {
              return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
            }
            save(session);
            return send(res, 201, publicInfo(session));
          }

          const session = parts[1] ? sessions.get(parts[1]) : undefined;
          if (!session) return send(res, 404, { error: "No such walkthrough session" });
          const action = parts[2];

          if (!action && req.method === "GET") return send(res, 200, publicInfo(session));

          if (action === "screens" && req.method === "GET") {
            const image = session.images[Number(parts[3])];
            if (!image) return send(res, 404, { error: "No such screen" });
            res.statusCode = 200;
            res.setHeader("Content-Type", image.type);
            res.setHeader("Cache-Control", "private, max-age=86400");
            return res.end(await readFile(image.file));
          }

          if (action === "submit" && req.method === "POST") {
            if (session.status === "submitted") return send(res, 409, { error: "This walkthrough was already sent" });
            const submission = (await body(req)) as Submission;
            const known = new Set(session.screens.map((screen) => screen.id));
            const feedback = (submission.feedback ?? []).filter(
              (item) => known.has(item.screenId) && typeof item.body === "string" && item.body.trim(),
            );
            const markdown = formatFeedback(
              session,
              { ...submission, summary: String(submission.summary ?? ""), feedback, sizes: submission.sizes ?? {} },
              submission.dismissed ? {} : saveAnnotated(session, submission.images),
            );
            save({ ...session, status: "submitted", result: { markdown, submittedAt: new Date().toISOString() } });
            return send(res, 200, { ok: true });
          }

          if (action === "result" && req.method === "GET") {
            if (!hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            if (session.result) return send(res, 200, session.result);
            res.statusCode = 204;
            return res.end();
          }

          return send(res, 404, { error: "Not found" });
        } catch (error) {
          send(res, 500, { error: error instanceof Error ? error.message : String(error) });
        }
      });
    },
  };
}
