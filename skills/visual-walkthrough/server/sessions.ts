import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import {
  formatFeedback,
  formatQuestions,
  type AgentNote,
  type Decision,
  type Feedback,
  type Link,
  type Mark,
  type Question,
  type Response,
  type Round,
  type Screen,
  type SessionInfo,
  type Submission,
  type WaitResult,
} from "../shared/walkthrough.ts";

interface StoredRound extends Round {
  images: { file: string; type: string }[];
  /** The round as sent, for the agent. */
  markdown?: string;
}

interface StoredSession extends SessionInfo {
  updatedAt: string;
  /** The walkthrough file the launcher opened, so opening it again continues this session. */
  jsonPath?: string;
  rounds: StoredRound[];
}

const stateDir = join(homedir(), ".cache", "visual-walkthrough");
const sessionDir = join(stateDir, "sessions");
const imageDir = join(stateDir, "screens");
const feedbackDir = join(stateDir, "feedback");
const secretFile = join(stateDir, "secret");
const MAX_SCREENS = 80;
/** A page that polled within this many ms is still open, so a new round needs no new tab. */
const SEEN_MS = 10_000;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const STATUSES = new Set<Response["status"]>(["done", "wontfix", "question"]);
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

/** Checks which screens are side states of another, and puts them right after that screen. */
function statesAfterParents(raw: Record<string, unknown>[]): Record<string, unknown>[] {
  const byId = new Map(raw.map((screen) => [screen?.id, screen]));
  raw.forEach((screen, index) => {
    if (screen?.parent === undefined) return;
    const at = `Screen ${index + 1} ("${String(screen.id)}")`;
    const parent = byId.get(screen.parent);
    if (!parent || parent === screen) throw new Error(`${at}: parent "${String(screen.parent)}" is not the id of another screen`);
    if (parent.parent !== undefined) throw new Error(`${at}: parent "${String(screen.parent)}" is itself a state; use its parent`);
  });
  return raw
    .filter((screen) => screen?.parent === undefined)
    .flatMap((screen) => [screen, ...raw.filter((other) => other?.parent !== undefined && other.parent === screen?.id)]);
}

/**
 * Checks the walkthrough the launcher sent and writes its screenshots next to the sessions.
 * @param earlier the session's rounds before this one, whose feedback the responses answer
 */
function parseRound(input: Record<string, unknown>, sessionId: string, number: number, earlier: Round[]): StoredRound {
  const rawScreens = input.screens;
  if (!Array.isArray(rawScreens) || rawScreens.length === 0) throw new Error("A walkthrough needs at least one screen");
  if (rawScreens.length > MAX_SCREENS) throw new Error(`At most ${MAX_SCREENS} screens per walkthrough`);

  const dir = join(imageDir, sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ids = new Set<string>();
  const images: StoredRound["images"] = [];
  const screens = statesAfterParents(rawScreens).map((raw, index): Screen => {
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
    const file = join(dir, `r${number}-${index}.${ext}`);
    writeFileSync(file, Buffer.from(image.data, "base64"), { mode: 0o600 });
    images.push({ file, type });
    return {
      id: raw.id,
      title: text(raw.title) ?? raw.id,
      description: text(raw.description),
      state: text(raw.state),
      parent: text(raw.parent),
      url: typeof raw.url === "string" && /^https?:\/\//i.test(raw.url) ? raw.url : undefined,
      annotations: parseNotes(raw.annotations, `${where} ("${raw.id}")`),
    };
  });

  const rawDecisions = input.decisions ?? [];
  if (!Array.isArray(rawDecisions)) throw new Error("decisions must be an array");
  const decisions = rawDecisions.map((raw: Record<string, unknown>, index): Decision => {
    const at = `Decision ${index + 1}`;
    if (typeof raw?.id !== "string" || !ID.test(raw.id)) throw new Error(`${at}: id must be letters, digits, "-" or "_"`);
    if (ids.has(raw.id)) throw new Error(`${at}: duplicate id "${raw.id}"`);
    if (!text(raw.title)) throw new Error(`${at} ("${raw.id}") has no title`);
    ids.add(raw.id);
    return { id: raw.id, title: String(raw.title) };
  });

  const rawLinks = input.links ?? [];
  if (!Array.isArray(rawLinks)) throw new Error("links must be an array");
  const links = rawLinks.map((raw: Record<string, unknown>, index): Link => {
    for (const end of ["from", "to"] as const) {
      if (typeof raw?.[end] !== "string" || !ids.has(raw[end])) {
        throw new Error(`Link ${index + 1}: "${end}" is not the id of a screen or decision`);
      }
    }
    if (raw.tone !== undefined && raw.tone !== "error") throw new Error(`Link ${index + 1}: tone can only be "error"`);
    return { from: raw.from as string, to: raw.to as string, label: text(raw.label), ...(raw.tone ? { tone: "error" as const } : {}) };
  });

  const feedbackIds = new Set(earlier.flatMap((round) => round.feedback.map((item) => item.id)));
  const rawResponses = input.responses ?? [];
  if (!Array.isArray(rawResponses)) throw new Error("responses must be an array");
  const responses = rawResponses.map((raw: Record<string, unknown>, index): Response => {
    const at = `Response ${index + 1}`;
    if (typeof raw?.feedbackId !== "string" || !feedbackIds.has(raw.feedbackId)) {
      throw new Error(`${at}: "${String(raw?.feedbackId)}" is not the id of feedback from an earlier round`);
    }
    if (!text(raw.body)) throw new Error(`${at} has no body`);
    const status = (raw.status ?? "done") as Response["status"];
    if (!STATUSES.has(status)) throw new Error(`${at}: status must be "done", "wontfix" or "question"`);
    return { feedbackId: raw.feedbackId, body: String(raw.body), status };
  });

  return {
    number,
    uploadedAt: new Date().toISOString(),
    title: text(input.title) ?? "Walkthrough",
    description: text(input.description),
    screens,
    decisions,
    links,
    responses,
    feedback: [],
    questions: [],
    viewed: [],
    images,
  };
}

const isMark = (value: unknown): value is Mark => {
  const mark = value as Mark | undefined;
  return (
    (mark?.kind === "pin" && isFraction(mark.x) && isFraction(mark.y)) ||
    (mark?.kind === "box" && [mark.x, mark.y, mark.w, mark.h].every(isFraction)) ||
    (mark?.kind === "draw" && Array.isArray(mark.points) && mark.points.every((p) => isFraction(p?.[0]) && isFraction(p?.[1])))
  );
};

/** Keeps the comments that are on a screen of the round and well formed. */
function cleanFeedback(input: unknown, round: Round): Feedback[] {
  const known = new Set(round.screens.map((screen) => screen.id));
  if (!Array.isArray(input)) return [];
  return input
    .filter((item: Feedback) => typeof item?.id === "string" && ID.test(item.id) && known.has(item.screenId) && text(item.body))
    .map((item: Feedback) => ({
      id: item.id,
      screenId: item.screenId,
      body: item.body,
      ...(item.kind === "question" ? { kind: "question" as const } : {}),
      ...(isMark(item.mark) ? { mark: item.mark } : {}),
      ...(typeof item.note === "number" ? { note: item.note } : {}),
    }));
}

/** Writes the screenshots with the user's marks drawn on them, and returns their paths by screen id. */
function saveAnnotated(sessionId: string, round: Round, images: Submission["images"] | undefined): Record<string, string> {
  const paths: Record<string, string> = {};
  const dir = join(feedbackDir, sessionId);
  round.screens.forEach((screen, index) => {
    const match = /^data:image\/png;base64,(.+)$/.exec(images?.[screen.id] ?? "");
    if (!match?.[1]) return;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `r${round.number}-${String(index + 1).padStart(2, "0")}-${screen.id}.png`);
    writeFileSync(file, Buffer.from(match[1], "base64"), { mode: 0o600 });
    paths[screen.id] = file;
  });
  return paths;
}

/** Writes a question's screenshot with its mark drawn on it. */
function saveQuestionImage(sessionId: string, questionId: string, image: unknown): string | undefined {
  const match = /^data:image\/png;base64,(.+)$/.exec(typeof image === "string" ? image : "");
  if (!match?.[1]) return undefined;
  const dir = join(feedbackDir, sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `question-${questionId}.png`);
  writeFileSync(file, Buffer.from(match[1], "base64"), { mode: 0o600 });
  return file;
}

function publicInfo({ updatedAt: _u, jsonPath: _j, rounds, ...info }: StoredSession): SessionInfo {
  return { ...info, rounds: rounds.map(({ images: _i, markdown: _m, ...round }) => round) };
}

const latest = (session: StoredSession) => session.rounds[session.rounds.length - 1] as StoredRound;

/** What a waiting launcher should print now, if anything. New questions are marked as given. */
function nextForAgent(session: StoredSession): WaitResult | null {
  const round = latest(session);
  if (session.status !== "open") {
    return { kind: session.status === "done" ? "done" : "round", round: round.number, markdown: round.markdown ?? "" };
  }
  const users = (question: Question) => question.messages.filter((message) => message.from === "user").length;
  const fresh = round.questions.filter((question) => users(question) > question.delivered);
  if (fresh.length === 0) return null;
  const markdown = formatQuestions(round, fresh);
  for (const question of fresh) question.delivered = users(question);
  return { kind: "questions", round: round.number, markdown };
}

/** Walkthrough sessions an agent opens and waits on. */
export function walkthroughSessions(port: number): Plugin {
  const sessions = new Map<string, StoredSession>();
  /** When the page last loaded each session, by id. */
  const seen = new Map<string, number>();
  const key = secret();
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  mkdirSync(sessionDir, { recursive: true, mode: 0o700 });
  for (const file of readdirSync(sessionDir)) {
    try {
      const session = JSON.parse(readFileSync(join(sessionDir, file), "utf8")) as StoredSession;
      if (Array.isArray(session.rounds)) sessions.set(session.id, session);
    } catch {}
  }
  const save = (session: StoredSession) => {
    session.updatedAt = new Date().toISOString();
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

          if (parts.length === 1 && req.method === "GET") {
            if (!hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            const list = [...sessions.values()]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
              .map((session) => ({
                id: session.id,
                title: latest(session).title,
                round: latest(session).number,
                status: session.status,
                updatedAt: session.updatedAt,
                jsonPath: session.jsonPath,
              }));
            return send(res, 200, list);
          }

          // A new session, or the next round of one: by --session, or by opening the same file again.
          if (parts.length === 1 && req.method === "POST") {
            if (!hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            const input = (await body(req)) as Record<string, unknown>;
            const jsonPath = text(input.jsonPath);
            let session: StoredSession | undefined;
            if (typeof input.session === "string") {
              session = sessions.get(input.session);
              if (!session) return send(res, 404, { error: `No walkthrough session ${input.session}` });
              if (session.status === "done") return send(res, 409, { error: "That walkthrough is done; start a new one" });
            } else if (jsonPath && !input.fresh) {
              session = [...sessions.values()]
                .filter((other) => other.jsonPath === jsonPath && other.status !== "done")
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
            }
            const now = new Date().toISOString();
            session ??= { id: randomUUID(), createdAt: now, updatedAt: now, status: "open", title: "", rounds: [] };
            const current = session.rounds.at(-1);
            // An unsent round gets the new screens in place and keeps what the user wrote so far.
            const replace = current && !current.submittedAt;
            let round: StoredRound;
            try {
              const number = replace ? current.number : session.rounds.length + 1;
              round = parseRound(input, session.id, number, session.rounds.slice(0, number - 1));
            } catch (error) {
              return send(res, 400, { error: error instanceof Error ? error.message : String(error) });
            }
            if (replace) Object.assign(round, { feedback: current.feedback, questions: current.questions, viewed: current.viewed });
            session.rounds = [...session.rounds.slice(0, round.number - 1), round];
            session.title = round.title;
            session.status = "open";
            session.jsonPath = jsonPath ?? session.jsonPath;
            const continued = session.rounds.length > 1 || Boolean(replace);
            save(session);
            const watching = Date.now() - (seen.get(session.id) ?? 0) < SEEN_MS;
            return send(res, continued ? 200 : 201, { ...publicInfo(session), round: round.number, continued, watching });
          }

          const session = parts[1] ? sessions.get(parts[1]) : undefined;
          if (!session) return send(res, 404, { error: "No such walkthrough session" });
          const action = parts[2];
          const round = latest(session);

          if (!action && req.method === "GET") {
            if (!hasSecret(req)) seen.set(session.id, Date.now());
            return send(res, 200, publicInfo(session));
          }

          if (action === "screens" && req.method === "GET") {
            const image = session.rounds[Number(parts[3]) - 1]?.images[Number(parts[4])];
            if (!image) return send(res, 404, { error: "No such screen" });
            res.statusCode = 200;
            res.setHeader("Content-Type", image.type);
            res.setHeader("Cache-Control", "private, max-age=86400");
            return res.end(await readFile(image.file));
          }

          // The page keeps the user's comments and viewed steps on the server, so any browser picks them up.
          if (action === "state" && req.method === "PUT") {
            if (session.status !== "open") return send(res, 409, { error: "This round was already sent" });
            const input = (await body(req)) as { feedback?: unknown; viewed?: unknown };
            round.feedback = cleanFeedback(input.feedback, round);
            if (Array.isArray(input.viewed)) round.viewed = input.viewed.filter((id): id is string => typeof id === "string");
            save(session);
            return send(res, 200, { ok: true });
          }

          if (action === "questions" && !parts[3] && req.method === "POST") {
            if (session.status !== "open") return send(res, 409, { error: "This round was already sent" });
            const input = (await body(req)) as Record<string, unknown>;
            if (!round.screens.some((screen) => screen.id === input.screenId)) return send(res, 400, { error: "No such screen" });
            if (!text(input.body)) return send(res, 400, { error: "A question needs a body" });
            const id = randomBytes(4).toString("hex");
            const size = input.size as { w?: unknown; h?: unknown } | undefined;
            const question: Question = {
              id,
              screenId: String(input.screenId),
              ...(isMark(input.mark) ? { mark: input.mark } : {}),
              ...(typeof input.note === "number" ? { note: input.note } : {}),
              ...(typeof size?.w === "number" && typeof size.h === "number" ? { size: { w: size.w, h: size.h } } : {}),
              messages: [{ from: "user", body: String(input.body), at: new Date().toISOString() }],
              delivered: 0,
              image: saveQuestionImage(session.id, id, input.image),
            };
            round.questions.push(question);
            save(session);
            return send(res, 201, question);
          }

          // A follow-up from the page, or the agent's answer (with the secret).
          if (action === "questions" && (parts[4] === "follow-up" || parts[4] === "answer") && req.method === "POST") {
            const question = session.rounds.flatMap((r) => r.questions).find((q) => q.id === parts[3]);
            if (!question) return send(res, 404, { error: `No question ${parts[3]} in this walkthrough` });
            const agent = parts[4] === "answer";
            if (agent && !hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            if (!agent && session.status !== "open") return send(res, 409, { error: "This round was already sent" });
            const input = (await body(req)) as { body?: unknown };
            if (!text(input.body)) return send(res, 400, { error: "The message is empty" });
            question.messages.push({ from: agent ? "agent" : "user", body: String(input.body), at: new Date().toISOString() });
            save(session);
            return send(res, 200, question);
          }

          if (action === "submit" && req.method === "POST") {
            if (session.status !== "open") return send(res, 409, { error: "This round was already sent" });
            const submission = (await body(req)) as Submission;
            round.feedback = submission.dismissed ? [] : cleanFeedback(submission.feedback, round);
            round.summary = String(submission.summary ?? "");
            round.submittedAt = new Date().toISOString();
            round.markdown = formatFeedback(
              round,
              { ...submission, summary: round.summary, feedback: round.feedback, sizes: submission.sizes ?? {} },
              submission.dismissed ? {} : saveAnnotated(session.id, round, submission.images),
            );
            // Questions sent with the round reach the agent in it.
            for (const question of round.questions) question.delivered = question.messages.filter((m) => m.from === "user").length;
            session.status = submission.final || submission.dismissed ? "done" : "submitted";
            save(session);
            return send(res, 200, { ok: true });
          }

          if (action === "wait" && req.method === "GET") {
            if (!hasSecret(req)) return send(res, 403, { error: "Forbidden" });
            const next = nextForAgent(session);
            if (next?.kind === "questions") save(session);
            if (next) return send(res, 200, next);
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
