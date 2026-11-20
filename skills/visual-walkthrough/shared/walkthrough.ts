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
  /** Where the live prototype of this screen can be opened. */
  url?: string;
  annotations?: AgentNote[];
}

export interface Link {
  from: string;
  to: string;
  label?: string;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  status: "open" | "submitted";
  title: string;
  description?: string;
  screens: Screen[];
  links: Link[];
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
  mark?: Mark;
  note?: number;
}

export interface Submission {
  dismissed?: boolean;
  summary: string;
  feedback: Feedback[];
  /** Natural pixel size of each screenshot, by screen id. */
  sizes: Record<string, { w: number; h: number }>;
  /** Screenshots with the user's marks drawn on them, as PNG data URLs, by screen id. */
  images: Record<string, string>;
}

export interface SessionResult {
  markdown: string;
  submittedAt: string;
}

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

/**
 * Renders the user's feedback as the Markdown the agent receives.
 * @param imagePaths where the annotated screenshots were written, by screen id
 * @example formatFeedback(session, { summary: "Nice", feedback: [], sizes: {}, images: {} }, {}) // → "# Visual walkthrough: …"
 */
export function formatFeedback(
  session: SessionInfo,
  submission: Submission,
  imagePaths: Record<string, string>,
): string {
  const out = [`# Visual walkthrough: ${session.title}`, ""];
  if (submission.dismissed) {
    out.push("**Dismissed.** The user closed the walkthrough without feedback. Make no changes.");
    return out.join("\n") + "\n";
  }
  const { feedback } = submission;
  const screens = session.screens.filter((screen) => feedback.some((item) => item.screenId === screen.id));
  if (feedback.length === 0) {
    out.push("**No comments on the screens.** The user went through the walkthrough and pinned nothing.");
  } else {
    out.push(
      `**${feedback.length} comment${feedback.length === 1 ? "" : "s"} on ${screens.length} screen${screens.length === 1 ? "" : "s"}.** Answer every question and act on every piece of feedback below. Positions are measured on the screenshot you supplied for that screen.`,
    );
  }
  if (submission.summary.trim()) out.push("", "## Overall", "", submission.summary.trim());

  for (const screen of screens) {
    const step = session.screens.indexOf(screen) + 1;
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
        let heading = "Whole screen";
        if (item.mark) {
          const on = noteAt(item.mark, notes);
          heading = where(item.mark, submission.sizes[screen.id]) + (on >= 0 ? `, on your annotation ${noteName(notes, on)}` : "");
        } else if (item.note !== undefined) {
          heading = `On your annotation ${noteName(notes, item.note)}`;
        }
        out.push("", `### ${step}.${index + 1} ${heading}`, "", item.body.trim());
      });
  }
  return out.join("\n") + "\n";
}
