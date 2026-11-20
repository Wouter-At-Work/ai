import { useEffect, useRef, useState } from "react";

export type Kind = "feedback" | "question";

interface ComposerProps {
  initial?: string;
  placeholder?: string;
  autoFocus?: boolean;
  saveLabel?: string;
  onSave(body: string, kind: Kind): void;
  /** Offers the feedback / question switch; a question can then be asked right away. */
  onAsk?(body: string): Promise<void>;
  onCancel?(): void;
  /** Told whether anything is typed, so a half-written comment is not thrown away by a stray click. */
  onDirty?(dirty: boolean): void;
}

export function Composer({
  initial = "",
  placeholder = "A question or feedback…",
  autoFocus = true,
  saveLabel = "Add",
  onSave,
  onAsk,
  onCancel,
  onDirty,
}: ComposerProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(initial);
  const [kind, setKind] = useState<Kind>("feedback");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empty = body.trim() === "";
  const question = onAsk && kind === "question";

  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  function save() {
    if (empty) return;
    onSave(body.trim(), onAsk ? kind : "feedback");
    setBody("");
    onDirty?.(false);
  }

  async function ask() {
    if (empty || !onAsk) return;
    setAsking(true);
    setError(null);
    try {
      await onAsk(body.trim());
      setBody("");
      onDirty?.(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="composer">
      <textarea
        ref={textarea}
        value={body}
        placeholder={placeholder}
        rows={3}
        onChange={(event) => {
          setBody(event.target.value);
          onDirty?.(event.target.value.trim() !== "");
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (question) void ask();
            else save();
          }
          if (event.key === "Escape" && onCancel) onCancel();
        }}
      />
      {error && <p className="error-text">{error}</p>}
      <div className="composer-actions">
        {onAsk && (
          <div className="segmented small" role="group" aria-label="Kind of comment">
            <button type="button" aria-pressed={kind === "feedback"} onClick={() => setKind("feedback")}>
              Feedback
            </button>
            <button type="button" aria-pressed={kind === "question"} onClick={() => setKind("question")}>
              Question
            </button>
          </div>
        )}
        <span className="spacer" />
        {onCancel && (
          <button type="button" className="button ghost small" onClick={onCancel}>
            Cancel
          </button>
        )}
        {question ? (
          <>
            <button type="button" className="button small" disabled={empty} onClick={save} title="Keep it for the end of the round">
              Add to round
            </button>
            <button type="button" className="button primary small" disabled={empty || asking} onClick={ask} title="Send it to the agent now (Ctrl/⌘ + Enter)">
              {asking ? "Asking…" : "Ask now"}
            </button>
          </>
        ) : (
          <button type="button" className="button primary small" disabled={empty} onClick={save} title="Ctrl/⌘ + Enter">
            {saveLabel}
          </button>
        )}
      </div>
    </div>
  );
}
