import { useEffect, useRef, useState } from "react";

interface ComposerProps {
  initial?: string;
  placeholder?: string;
  autoFocus?: boolean;
  saveLabel?: string;
  onSave(body: string): void;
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
  onCancel,
  onDirty,
}: ComposerProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(initial);
  const empty = body.trim() === "";

  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [autoFocus]);

  function save() {
    if (empty) return;
    onSave(body.trim());
    setBody("");
    onDirty?.(false);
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
            save();
          }
          if (event.key === "Escape" && onCancel) onCancel();
        }}
      />
      <div className="composer-actions">
        {onCancel && (
          <button type="button" className="button ghost small" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="button primary small" disabled={empty} onClick={save} title="Ctrl/⌘ + Enter">
          {saveLabel}
        </button>
      </div>
    </div>
  );
}
