import { useRef, useState } from "react";
import type { Feedback, SessionInfo } from "../../shared/walkthrough";

interface SendDialogProps {
  session: SessionInfo;
  feedback: Feedback[];
  disabled: boolean;
  onSend(summary: string): Promise<void>;
  onDismiss(): Promise<void>;
}

/** The last step: everything you commented, per screen, with room for an overall comment. */
export function SendDialog({ session, feedback, disabled, onSend, onDismiss }: SendDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [summary, setSummary] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setSending(true);
    setError(null);
    try {
      await action();
      setSummary("");
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSending(false);
    }
  }

  const groups = session.screens
    .map((screen, index) => ({ screen, step: index + 1, items: feedback.filter((item) => item.screenId === screen.id) }))
    .filter((group) => group.items.length > 0);

  return (
    <>
      <button type="button" className="button primary" disabled={disabled} onClick={() => dialog.current?.showModal()}>
        {disabled ? "Sent" : "Send to agent"}
        {feedback.length > 0 && <span className="badge">{feedback.length}</span>}
      </button>
      <dialog ref={dialog} className="submit-dialog" onKeyDown={(event) => event.stopPropagation()}>
        <h2>Send your feedback to the agent</h2>
        <p>
          {feedback.length === 0
            ? "No comments on the screens."
            : `${feedback.length} comment${feedback.length === 1 ? "" : "s"} on ${groups.length} screen${groups.length === 1 ? "" : "s"}, with the marked-up screenshots.`}
        </p>
        {groups.length > 0 && (
          <div className="send-summary">
            {groups.map(({ screen, step, items }) => (
              <section key={screen.id}>
                <h3>
                  <span className="step-number">{step}</span>
                  {screen.title}
                </h3>
                <ol>
                  {items.map((item) => (
                    <li key={item.id}>{item.body}</li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
        <textarea
          rows={4}
          placeholder="Overall comment (optional)"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
        />
        {error && <p className="error-text">{error}</p>}
        <div className="composer-actions">
          <button type="button" className="button ghost dismiss" disabled={sending} onClick={() => run(onDismiss)}>
            Dismiss without feedback
          </button>
          <span className="spacer" />
          <button type="button" className="button ghost" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="button" className="button primary" disabled={sending} onClick={() => run(() => onSend(summary))}>
            {sending ? "Sending…" : feedback.length === 0 && summary.trim() === "" ? "Send: no feedback" : "Send to agent"}
          </button>
        </div>
      </dialog>
    </>
  );
}
