/** A spot on a screenshot. All values are fractions (0–1) of the image's width and height. */
export interface Region {
  x: number;
  y: number;
  w?: number;
  h?: number;
}

/** A note the agent pinned to a screen. Shown lettered (A, B, C…) in the order given. */
export interface AgentNote extends Region {
  title?: string;
  body: string;
}

export interface Screen {
  id: string;
  title: string;
  description?: string;
  /** Short label for a variant of a screen: "empty", "error", "logged out"… */
  state?: string;
  /** The screen this is a side state of. Its card stays folded away under that screen's card. */
  parent?: string;
  /** Where the live prototype of this screen can be opened. */
  url?: string;
  annotations?: AgentNote[];
}

/** A point where the flow splits on a condition: "Signed in?". It has no screenshot. */
export interface Decision {
  id: string;
  title: string;
}

/** A way from one screen or decision to another. */
export interface Link {
  from: string;
  to: string;
  label?: string;
  /** "error" for a failure or a refusal; drawn in red. */
  tone?: "error";
}

/** The agent's answer, in a later round, to one piece of feedback. */
export interface Response {
  feedbackId: string;
  body: string;
  status: "done" | "wontfix" | "question";
}

/** One message in a question's thread. */
export interface Message {
  from: "user" | "agent";
  body: string;
  at: string;
}

/** A question the user asked right away, while going through the screens. */
export interface Question {
  id: string;
  screenId: string;
  mark?: Mark;
  note?: number;
  /** Natural pixel size of the screenshot it was asked on. */
  size?: { w: number; h: number };
  /** The question, the agent's answers and any follow-ups, in order. */
  messages: Message[];
  /** How many of the user's messages the agent has been given. */
  delivered: number;
  /** The screenshot with the question's mark drawn on it. */
  image?: string;
}

/** One pass through the walkthrough: the agent's screens, and what the user said about them. */
export interface Round {
  number: number;
  uploadedAt: string;
  title: string;
  description?: string;
  screens: Screen[];
  /** Missing in rounds from before decisions existed. */
  decisions?: Decision[];
  links: Link[];
  /** The agent's answers to feedback from earlier rounds. */
  responses: Response[];
  feedback: Feedback[];
  questions: Question[];
  viewed: string[];
  summary?: string;
  submittedAt?: string;
}

/** `open`: the user is on the latest round. `submitted`: waiting for the agent's next round. `done`: closed. */
export type Status = "open" | "submitted" | "done";

export interface SessionInfo {
  id: string;
  createdAt: string;
  status: Status;
  title: string;
  rounds: Round[];
}

export type Mark =
  | { kind: "pin"; x: number; y: number }
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "draw"; points: [number, number][] };

/** One comment by the user: on a spot (mark), on one of the agent's notes (note), or on the whole screen. */
export interface Feedback {
  id: string;
  screenId: string;
  body: string;
  /** A question kept for the end of the round; feedback when absent. */
  kind?: "question";
  mark?: Mark;
  note?: number;
}

export interface Submission {
  dismissed?: boolean;
  /** The user pressed Done: this is the last round. */
  final?: boolean;
  summary: string;
  feedback: Feedback[];
  /** Natural pixel size of each screenshot, by screen id. */
  sizes: Record<string, { w: number; h: number }>;
  /** Screenshots with the user's marks drawn on them, as PNG data URLs, by screen id. */
  images: Record<string, string>;
}

/** What a waiting launcher gets: new questions, a sent round, or the end of the walkthrough. */
export interface WaitResult {
  kind: "questions" | "round" | "done";
  round: number;
  markdown: string;
}

/** True when the agent still has to answer the question's last message. */
export const waiting = (question: Question) => question.messages.at(-1)?.from === "user";

export const letter = (index: number): string =>
  index < 26 ? String.fromCharCode(65 + index) : `${letter(Math.floor(index / 26) - 1)}${letter(index % 26)}`;

/**
 * The box around a mark, in fractions.
 * @example bounds({ kind: "pin", x: 0.2, y: 0.4 }) // → { x: 0.2, y: 0.4, w: 0, h: 0 }
 */
export function bounds(mark: Mark): Required<Region> {
  if (mark.kind === "pin") return { x: mark.x, y: mark.y, w: 0, h: 0 };
  if (mark.kind === "box") return { x: mark.x, y: mark.y, w: mark.w, h: mark.h };
  const xs = mark.points.map(([x]) => x);
  const ys = mark.points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

function where(mark: Mark, size?: { w: number; h: number }) {
  const box = bounds(mark);
  if (mark.kind === "pin") {
    const px = size ? ` (x ${Math.round(box.x * size.w)}, y ${Math.round(box.y * size.h)} px)` : "";
    return `Pin at ${pct(box.x)} from the left, ${pct(box.y)} from the top${px}`;
  }
  const right = box.x + box.w;
  const bottom = box.y + box.h;
  const px = size
    ? ` (x ${Math.round(box.x * size.w)}–${Math.round(right * size.w)}, y ${Math.round(box.y * size.h)}–${Math.round(bottom * size.h)} px)`
    : "";
  const what = mark.kind === "box" ? "Region" : "Drawn around the area";
  return `${what} ${pct(box.x)}–${pct(right)} from the left, ${pct(box.y)}–${pct(bottom)} from the top${px}`;
}

const noteName = (notes: AgentNote[], index: number) =>
  `${letter(index)}${notes[index]?.title ? ` "${notes[index].title}"` : ""}`;

/** The agent's note a mark is about, if any: the mark covers the note's pin, or its centre is on the note. */
function noteAt(mark: Mark, notes: AgentNote[]): number {
  const box = bounds(mark);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const inside = (x: number, y: number, r: Required<Region>) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  return notes.findIndex((note) =>
    note.w && note.h
      ? inside(cx, cy, { x: note.x, y: note.y, w: note.w, h: note.h })
      : inside(note.x, note.y, box) || Math.hypot(cx - note.x, cy - note.y) < 0.03,
  );
}

/** Where a comment sits, in words, and which of the agent's notes it is on. */
function heading(item: { mark?: Mark; note?: number }, notes: AgentNote[], size?: { w: number; h: number }) {
  if (item.mark) {
    const on = noteAt(item.mark, notes);
    return where(item.mark, size) + (on >= 0 ? `, on your annotation ${noteName(notes, on)}` : "");
  }
  return item.note !== undefined ? `On your annotation ${noteName(notes, item.note)}` : "Whole screen";
}

const quote = (message: Message) => `- **${message.from === "user" ? "User" : "You"}:** ${message.body.trim().replace(/\n/g, "\n  ")}`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Renders a sent round as the Markdown the agent receives: the user's feedback, and the questions
 * and answers, per screen.
 * @param imagePaths where the annotated screenshots were written, by screen id
 * @example formatFeedback(round, { summary: "Nice", feedback: [], sizes: {}, images: {} }, {}) // → "# Visual walkthrough: …"
 */
export function formatFeedback(round: Round, submission: Submission, imagePaths: Record<string, string>): string {
  const out = [`# Visual walkthrough: ${round.title}, round ${round.number}${submission.final ? " (done)" : ""}`, ""];
  if (submission.dismissed) {
    out.push("**Dismissed.** The user closed the walkthrough without feedback. Make no changes.");
    return out.join("\n") + "\n";
  }
  const { feedback } = submission;
  const questions = round.questions;
  const screens = round.screens.filter(
    (screen) => feedback.some((item) => item.screenId === screen.id) || questions.some((q) => q.screenId === screen.id),
  );
  if (submission.final) {
    out.push("**The user marked the walkthrough done.** This was the last round: act on what is below, then stop.", "");
  }
  if (feedback.length === 0) {
    out.push("**No comments on the screens.** The user went through the walkthrough and pinned nothing.");
  } else {
    out.push(
      `**${plural(feedback.length, "comment")} on ${plural(new Set(feedback.map((item) => item.screenId)).size, "screen")}.** Answer every question and act on every piece of feedback below. Positions are measured on the screenshot you supplied for that screen.`,
    );
  }
  if (submission.summary.trim()) out.push("", "## Overall", "", submission.summary.trim());

  for (const screen of screens) {
    const step = round.screens.indexOf(screen) + 1;
    const notes = screen.annotations ?? [];
    out.push("", `## Step ${step}: ${screen.title} (\`${screen.id}\`)`);
    if (imagePaths[screen.id]) {
      out.push(
        "",
        `Annotated screenshot: \`${imagePaths[screen.id]}\`. Read it: the numbered red marks are the comments below.`,
      );
    }
    feedback
      .filter((item) => item.screenId === screen.id)
      .forEach((item, index) => {
        const body = (item.kind === "question" ? "**Question:** " : "") + item.body.trim();
        out.push("", `### ${step}.${index + 1} ${heading(item, notes, submission.sizes[screen.id])} · \`${item.id}\``, "", body);
      });
    const asked = questions.filter((question) => question.screenId === screen.id);
    if (asked.length > 0) {
      out.push("", "### Questions and answers");
      asked.forEach((question, index) => {
        out.push("", `**Q${index + 1}** · ${heading(question, notes, question.size)}${question.image ? ` · \`${question.image}\`` : ""}`);
        out.push(...question.messages.map(quote));
        if (waiting(question)) out.push("- *Not answered yet: answer it in this round's changes or summary.*");
      });
    }
  }
  return out.join("\n") + "\n";
}

/** The index of the first of the user's messages the agent has not been given. */
function firstNew(question: Question) {
  let users = 0;
  const index = question.messages.findIndex((message) => message.from === "user" && users++ === question.delivered);
  return index < 0 ? question.messages.length : index;
}

/**
 * Renders the questions the user just asked, for the agent to answer right away.
 * @param questions the questions with messages the agent has not been given yet
 */
export function formatQuestions(round: Round, questions: Question[]): string {
  const out = [
    `# Questions from the walkthrough: ${round.title}`,
    "",
    `The user asked ${plural(questions.length, "question")} on round ${round.number} and is waiting in the browser for the answer.`,
  ];
  for (const question of questions) {
    const step = round.screens.findIndex((screen) => screen.id === question.screenId) + 1;
    const screen = round.screens[step - 1];
    const notes = screen?.annotations ?? [];
    out.push("", `## Step ${step}: ${screen?.title ?? question.screenId} (\`${question.screenId}\`), question \`${question.id}\``);
    out.push("", `${heading(question, notes, question.size)}.`);
    if (question.image) out.push(`Annotated screenshot: \`${question.image}\`. Read it first: the red mark is where the question is.`);
    const start = firstNew(question);
    const earlier = question.messages.slice(0, start);
    const asked = question.messages.slice(start).filter((message) => message.from === "user");
    if (earlier.length > 0) out.push("", "Earlier in this thread:", ...earlier.map(quote));
    out.push("", `**${earlier.length > 0 ? "Follow-up" : "Question"}:** ${asked.map((m) => m.body.trim()).join("\n\n")}`);
  }
  return out.join("\n") + "\n";
}
