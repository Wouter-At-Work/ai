import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { bounds, letter, type AgentNote, type Feedback, type Mark, type Question } from "../../shared/walkthrough";
import type { Size } from "../lib/layout";
import { Composer, type Kind } from "./Composer";

export type Tool = "comment" | "draw";

/** Which marker is highlighted: one of the agent's notes, one of the user's comments or questions. */
export type Hot = { kind: "note"; index: number } | { kind: "mine" | "question"; id: string } | null;

interface StageProps {
  src: string;
  size: Size;
  fit: boolean;
  tool: Tool;
  /** False once the walkthrough is sent: nothing can be added. */
  open: boolean;
  notes: AgentNote[];
  showNotes: boolean;
  /** Every comment on this screen, in order; a comment's number is its place in this list. */
  feedback: Feedback[];
  /** The questions asked right away on this screen, shown Q1, Q2… */
  questions: Question[];
  hot: Hot;
  onHot(hot: Hot): void;
  onAdd(mark: Mark, body: string, kind: Kind): void;
  onAsk(mark: Mark, body: string): Promise<void>;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const percent = (value: number) => `${value * 100}%`;

const boxStyle = (box: { x: number; y: number; w: number; h: number }): CSSProperties => ({
  left: percent(box.x),
  top: percent(box.y),
  width: percent(box.w),
  height: percent(box.h),
});

/** Where a mark's numbered chip sits: on the pin, the region's top-left corner, or the start of the stroke. */
function chipAt(mark: Mark): { x: number; y: number } {
  if (mark.kind === "draw") {
    const [x, y] = mark.points[0] ?? [0, 0];
    return { x, y };
  }
  return { x: mark.x, y: mark.y };
}

const path = (points: [number, number][], size: Size) =>
  points.map(([x, y], index) => `${index ? "L" : "M"}${(x * size.w).toFixed(1)} ${(y * size.h).toFixed(1)}`).join("");

/**
 * A screenshot you can comment on. With the comment tool, click for a pin or drag for a region;
 * with the draw tool, draw around something. A comment box opens on the new mark.
 */
export function Stage({ src, size, fit, tool, open, notes, showNotes, feedback, questions, hot, onHot, onAdd, onAsk }: StageProps) {
  const overlay = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: [number, number]; to: [number, number] } | null>(null);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const [pending, setPending] = useState<Mark | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    setPending(null);
    dirty.current = false;
  }, [src]);

  function point(event: PointerEvent): [number, number] {
    const rect = overlay.current?.getBoundingClientRect();
    if (!rect) return [0, 0];
    return [clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height)];
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (!open || event.button !== 0 || event.target !== event.currentTarget) return;
    // A click elsewhere moves an empty comment box, but never discards typed text.
    if (pending && dirty.current) return;
    setPending(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = point(event);
    if (tool === "draw") setStroke([at]);
    else setDrag({ from: at, to: at });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const at = point(event);
    if (drag) setDrag({ from: drag.from, to: at });
    if (stroke) {
      const last = stroke[stroke.length - 1];
      if (!last || Math.hypot((at[0] - last[0]) * size.w, (at[1] - last[1]) * size.h) > 3) setStroke([...stroke, at]);
    }
  }

  function up() {
    const width = overlay.current?.getBoundingClientRect().width ?? 1;
    if (drag) {
      const [x1, y1] = drag.from;
      const [x2, y2] = drag.to;
      // Under 6 screen pixels of movement is a click, not a drag.
      const moved = Math.hypot((x2 - x1) * width, (y2 - y1) * width * (size.h / size.w)) > 6;
      setPending(
        moved
          ? { kind: "box", x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
          : { kind: "pin", x: x1, y: y1 },
      );
      setDrag(null);
    }
    if (stroke) {
      if (stroke.length > 3) setPending({ kind: "draw", points: stroke });
      setStroke(null);
    }
  }

  const dragBox = drag && {
    x: Math.min(drag.from[0], drag.to[0]),
    y: Math.min(drag.from[1], drag.to[1]),
    w: Math.abs(drag.to[0] - drag.from[0]),
    h: Math.abs(drag.to[1] - drag.from[1]),
  };

  const pendingBox = pending && bounds(pending);
  const below = pendingBox ? pendingBox.y + pendingBox.h < 0.7 : true;
  const left = pendingBox ? pendingBox.x < 0.55 : true;
  const marked = [
    ...feedback.map((item, index) => ({ item, kind: "mine" as const, label: String(index + 1) })),
    ...questions.map((item, index) => ({ item, kind: "question" as const, label: `Q${index + 1}` })),
  ];
  const strokes = [
    ...marked.flatMap(({ item, kind }) => (item.mark?.kind === "draw" ? [{ id: item.id, kind, points: item.mark.points }] : [])),
    ...(pending?.kind === "draw" ? [{ id: "pending", kind: "mine" as const, points: pending.points }] : []),
    ...(stroke ? [{ id: "live", kind: "mine" as const, points: stroke }] : []),
  ];

  return (
    <div
      className={`stage${fit ? " fit" : ""}`}
      style={{ "--w": size.w, "--h": size.h } as CSSProperties}
    >
      <img src={src} alt="" draggable={false} />
      <div
        ref={overlay}
        className={`stage-overlay${open ? ` tool-${tool}` : ""}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {showNotes &&
          notes.map((note, index) => {
            const isHot = hot?.kind === "note" && hot.index === index;
            return (
              <div key={index}>
                {note.w !== undefined && note.h !== undefined && (
                  <div
                    className={`region agent${isHot ? " hot" : ""}`}
                    style={boxStyle({ x: note.x, y: note.y, w: note.w, h: note.h })}
                  />
                )}
                <button
                  type="button"
                  data-marker={`note-${index}`}
                  className={`marker agent${isHot ? " hot" : ""}`}
                  style={{ left: percent(note.x), top: percent(note.y) }}
                  title={note.title ?? note.body}
                  onPointerEnter={() => onHot({ kind: "note", index })}
                  onPointerLeave={() => onHot(null)}
                  onClick={() => onHot({ kind: "note", index })}
                >
                  {letter(index)}
                </button>
              </div>
            );
          })}

        {strokes.length > 0 && (
          <svg className="strokes" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none">
            {strokes.map(({ id, kind, points }) => (
              <path key={id} d={path(points, size)} className={`${kind}${hot && hot.kind !== "note" && hot.kind === kind && hot.id === id ? " hot" : ""}`} />
            ))}
          </svg>
        )}

        {marked.map(({ item, kind, label }) => {
          if (!item.mark) return null;
          const isHot = hot?.kind === kind && hot.id === item.id;
          const chip = chipAt(item.mark);
          return (
            <div key={item.id}>
              {item.mark.kind === "box" && (
                <div className={`region ${kind}${isHot ? " hot" : ""}`} style={boxStyle(item.mark)} />
              )}
              <button
                type="button"
                data-marker={`${kind}-${item.id}`}
                className={`marker ${kind}${isHot ? " hot" : ""}`}
                style={{ left: percent(chip.x), top: percent(chip.y) }}
                title={"body" in item ? item.body : item.messages[0]?.body}
                onPointerEnter={() => onHot({ kind, id: item.id })}
                onPointerLeave={() => onHot(null)}
                onClick={() => onHot({ kind, id: item.id })}
              >
                {label}
              </button>
            </div>
          );
        })}

        {dragBox && <div className="region mine" style={boxStyle(dragBox)} />}

        {pending && pendingBox && (
          <>
            {pending.kind === "box" && <div className="region mine hot" style={boxStyle(pendingBox)} />}
            <span
              className="marker mine pending"
              style={{ left: percent(chipAt(pending).x), top: percent(chipAt(pending).y) }}
            >
              {feedback.length + 1}
            </span>
            <div
              className={`stage-popover${below ? "" : " above"}${left ? "" : " right"}`}
              style={{
                left: percent(left ? pendingBox.x : pendingBox.x + pendingBox.w),
                top: percent(below ? pendingBox.y + pendingBox.h : pendingBox.y),
              }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <Composer
                placeholder="Ask a question or give feedback on this spot…"
                onDirty={(value) => (dirty.current = value)}
                onCancel={() => {
                  setPending(null);
                  dirty.current = false;
                }}
                onSave={(body, kind) => {
                  onAdd(pending, body, kind);
                  setPending(null);
                }}
                onAsk={async (body) => {
                  await onAsk(pending, body);
                  setPending(null);
                  dirty.current = false;
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
