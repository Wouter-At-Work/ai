import { useEffect, useRef, useState } from "react";
import { letter, type Feedback, type Mark, type Question, type Response } from "../../shared/walkthrough";
import { imageUrl, type View } from "../lib/api";
import { ICONS } from "../lib/dot-icons";
import { throughDecisions, type Size } from "../lib/layout";
import { Markdown } from "../lib/markdown";
import { Composer, type Kind } from "./Composer";
import { DotIcon } from "./DotIcon";
import { Stage, type Hot, type Tool } from "./Stage";
import { EarlierRounds, markLabel, QuestionThread, type EarlierRound } from "./Thread";

type Spot = { mark?: Mark; note?: number };

interface ScreenViewProps {
  session: View;
  index: number;
  size: Size;
  /** The comments on this screen, in order. */
  feedback: Feedback[];
  /** The questions asked right away on this screen, in order. */
  questions: Question[];
  /** This screen in earlier rounds, and the agent's responses to that feedback. */
  earlier: EarlierRound[];
  responses: Map<string, Response>;
  open: boolean;
  onAdd(input: Spot & { body: string; kind: Kind }): void;
  onAsk(input: Spot & { body: string }): Promise<void>;
  onFollowUp(questionId: string, body: string): Promise<void>;
  onEdit(id: string, body: string): void;
  onRemove(id: string): void;
  onGo(screenId: string): void;
  onClose(): void;
}

/** One screen: the screenshot to comment on, and beside it the agent's description, notes and your feedback. */
export function ScreenView({
  session,
  index,
  size,
  feedback,
  questions,
  earlier,
  responses,
  open,
  onAdd,
  onAsk,
  onFollowUp,
  onEdit,
  onRemove,
  onGo,
  onClose,
}: ScreenViewProps) {
  const screen = session.screens[index];
  const [tool, setTool] = useState<Tool>("comment");
  const [fit, setFit] = useState(size.h / size.w < 2.2);
  const [showNotes, setShowNotes] = useState(true);
  const [hot, setHot] = useState<Hot>(null);
  const [replying, setReplying] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    setFit(size.h / size.w < 2.2);
    setHot(null);
    setReplying(null);
    setEditing(null);
    panel.current?.scrollTo({ top: 0 });
  }, [screen?.id]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, dialog")) return;
      if (event.key === "c") setTool("comment");
      if (event.key === "d") setTool("draw");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // Hovering a marker on the screenshot brings its card into view in the panel.
  useEffect(() => {
    if (!hot) return;
    const key = hot.kind === "note" ? `note-${hot.index}` : `${hot.kind}-${hot.id}`;
    panel.current?.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [hot]);

  // Clicking a card in the panel brings its mark into view, for screenshots taller than the frame.
  const reveal = (key: string) =>
    document.querySelector(`[data-marker="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });

  if (!screen) return null;
  const notes = screen.annotations ?? [];
  const title = (id: string) => session.screens.find((other) => other.id === id)?.title ?? id;
  const outgoing = throughDecisions(session, screen.id, "from");
  const incoming = throughDecisions(session, screen.id, "to");
  const previous = session.screens[index - 1];
  const next = session.screens[index + 1];

  return (
    <div className="screen-view">
      <section className="stage-frame">
        <div
          className="stage-scroll"
          onClick={(event) => {
            // A click beside the screenshot goes back to the flow, unless something typed would be lost.
            const typed = [...document.querySelectorAll<HTMLTextAreaElement>(".walk-detail textarea")].some((area) => area.value.trim());
            if (event.target === event.currentTarget && !typed) onClose();
          }}
        >
          <Stage
            src={imageUrl(session, index)}
            size={size}
            fit={fit}
            tool={tool}
            open={open}
            notes={notes}
            showNotes={showNotes}
            feedback={feedback}
            questions={questions}
            hot={hot}
            onHot={setHot}
            onAdd={(mark, body, kind) => onAdd({ mark, body, kind })}
            onAsk={(mark, body) => onAsk({ mark, body })}
          />
        </div>
        <div className="stage-bar">
          <button type="button" className="quiet" disabled={!previous} onClick={() => previous && onGo(previous.id)} title="Previous step (←)">
            <DotIcon icon={ICONS.arrowLeft} />
            Prev
          </button>
          <div className="stage-tools">
            {open && (
              <>
                <button type="button" className="quiet" aria-pressed={tool === "comment"} onClick={() => setTool("comment")} title="Click for a pin, drag for an area (c)">
                  <DotIcon icon={ICONS.target} />
                  Point or area
                </button>
                <button type="button" className="quiet" aria-pressed={tool === "draw"} onClick={() => setTool("draw")} title="Draw around something (d)">
                  <DotIcon icon={ICONS.pencil} />
                  Draw
                </button>
              </>
            )}
            {notes.length > 0 && (
              <button type="button" className="quiet" aria-pressed={showNotes} onClick={() => setShowNotes(!showNotes)} title="Show or hide the agent's notes on the screenshot">
                Notes
              </button>
            )}
            <button type="button" className="quiet" onClick={() => setFit(!fit)} title="Fit the whole screen, or use the full width">
              {fit ? "Full width" : "Fit screen"}
            </button>
          </div>
          <button type="button" className="quiet" disabled={!next} onClick={() => next && onGo(next.id)} title="Next step (→)">
            Next
            <DotIcon icon={ICONS.arrowRight} />
          </button>
        </div>
      </section>

      <aside className="screen-panel" ref={panel}>
        <h1>
          {screen.title}
          {screen.state && <span className="tag">{screen.state}</span>}
        </h1>
        {screen.description && <Markdown text={screen.description} className="screen-description" />}
        {screen.url && (
          <a className="button small open-live" href={screen.url} target="_blank" rel="noreferrer">
            Open the live screen
            <DotIcon icon={ICONS.arrowUpRight} />
          </a>
        )}

        {notes.length > 0 && (
          <>
            <h2 className="section-title">Agent notes ({notes.length})</h2>
            <ul className="note-list">
              {notes.map((note, noteIndex) => (
                <li
                  key={noteIndex}
                  data-key={`note-${noteIndex}`}
                  className={`note${hot?.kind === "note" && hot.index === noteIndex ? " hot" : ""}`}
                  onPointerEnter={() => setHot({ kind: "note", index: noteIndex })}
                  onPointerLeave={() => setHot(null)}
                  onClick={() => reveal(`note-${noteIndex}`)}
                >
                  <span className="chip agent">{letter(noteIndex)}</span>
                  <div className="note-main">
                    {note.title && <strong>{note.title}</strong>}
                    <Markdown text={note.body} />
                    {replying === noteIndex ? (
                      <Composer
                        placeholder={`Your question or feedback on note ${letter(noteIndex)}…`}
                        onCancel={() => setReplying(null)}
                        onSave={(body, kind) => {
                          onAdd({ body, kind, note: noteIndex });
                          setReplying(null);
                        }}
                        onAsk={async (body) => {
                          await onAsk({ body, note: noteIndex });
                          setReplying(null);
                        }}
                      />
                    ) : (
                      open && (
                        <button type="button" className="link-button" onClick={() => setReplying(noteIndex)}>
                          Comment on this
                        </button>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {(outgoing.length > 0 || incoming.length > 0) && (
          <>
            <h2 className="section-title">In the flow</h2>
            <ul className="link-list">
              {outgoing.map((link, linkIndex) => (
                <li key={`out-${linkIndex}`}>
                  <button type="button" className="flow-link" onClick={() => onGo(link.to)}>
                    <DotIcon icon={ICONS.arrowRight} />
                    <span>
                      {title(link.to)}
                      {link.label && <span className="flow-link-label">{link.label}</span>}
                    </span>
                  </button>
                </li>
              ))}
              {incoming.map((link, linkIndex) => (
                <li key={`in-${linkIndex}`}>
                  <button type="button" className="flow-link from" onClick={() => onGo(link.from)}>
                    <DotIcon icon={ICONS.arrowLeft} />
                    <span>
                      from {title(link.from)}
                      {link.label && <span className="flow-link-label">{link.label}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <h2 className="section-title">Your feedback{feedback.length > 0 && ` (${feedback.length})`}</h2>
        <ul className="note-list">
          {feedback.map((item, itemIndex) => (
            <li
              key={item.id}
              data-key={`mine-${item.id}`}
              className={`note mine${hot?.kind === "mine" && hot.id === item.id ? " hot" : ""}`}
              onPointerEnter={() => setHot({ kind: "mine", id: item.id })}
              onPointerLeave={() => setHot(null)}
              onClick={() => reveal(`mine-${item.id}`)}
            >
              <span className="chip mine">{itemIndex + 1}</span>
              <div className="note-main">
                {editing === item.id ? (
                  <Composer
                    initial={item.body}
                    saveLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSave={(body) => {
                      onEdit(item.id, body);
                      setEditing(null);
                    }}
                  />
                ) : (
                  <>
                    <p className="draft-body">{item.body}</p>
                    <span className="note-actions">
                      <span className="label">
                        {item.kind === "question" && "question · "}
                        {markLabel(item)}
                      </span>
                      {open && (
                        <>
                          <button type="button" className="link-button" onClick={() => setEditing(item.id)}>
                            Edit
                          </button>
                          <button type="button" className="link-button danger" onClick={() => onRemove(item.id)}>
                            Delete
                          </button>
                        </>
                      )}
                    </span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
        {!open && feedback.length === 0 && <p className="muted small">No comments on this screen.</p>}
        {open && (
          <Composer
            key={screen.id}
            autoFocus={false}
            placeholder="A question or feedback on the whole screen…"
            onSave={(body, kind) => onAdd({ body, kind })}
            onAsk={(body) => onAsk({ body })}
          />
        )}

        {questions.length > 0 && (
          <>
            <h2 className="section-title">Questions ({questions.length})</h2>
            <ul className="note-list">
              {questions.map((question, questionIndex) => (
                <li
                  key={question.id}
                  data-key={`question-${question.id}`}
                  className={`note mine${hot?.kind === "question" && hot.id === question.id ? " hot" : ""}`}
                  onPointerEnter={() => setHot({ kind: "question", id: question.id })}
                  onPointerLeave={() => setHot(null)}
                  onClick={() => reveal(`question-${question.id}`)}
                >
                  <span className="chip question">Q{questionIndex + 1}</span>
                  <div className="note-main">
                    <QuestionThread question={question} open={open} onFollowUp={(body) => onFollowUp(question.id, body)} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        <EarlierRounds rounds={earlier} responses={responses} />

        {!next && open && (
          <p className="muted small panel-end">Last step. Send your feedback with the button at the top right.</p>
        )}
      </aside>
    </div>
  );
}
