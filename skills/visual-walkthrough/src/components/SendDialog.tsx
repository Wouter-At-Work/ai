import { useRef, useState } from "react";
import type { Feedback, Status } from "../../shared/walkthrough";
import type { View } from "../lib/api";

interface SendDialogProps {
  session: View;
  status: Status;
  feedback: Feedback[];
  disabled: boolean;
  /** Sends the round; with `final`, the walkthrough is done. */
  onSend(summary: string, final: boolean): Promise<void>;
  onDismiss(): Promise<void>;
}

/** The end of a round: everything you commented, per screen, with room for an overall comment. */
export function SendDialog({ session, status, feedback, disabled, onSend, onDismiss }: SendDialogProps) {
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
        {status === "done" ? "Done" : disabled ? "Sent" : `Send round ${session.number}`}
        {feedback.length > 0 && <span className="badge">{feedback.length}</span>}
      </button>
      <dialog ref={dialog} className="submit-dialog" onKeyDown={(event) => event.stopPropagation()}>
        <h2>Send round {session.number} to the agent</h2>
        <p>
          {feedback.length === 0
            ? "No comments on the screens."
            : `${feedback.length} comment${feedback.length === 1 ? "" : "s"} on ${groups.length} screen${groups.length === 1 ? "" : "s"}, with the marked-up screenshots.`}{" "}
          The agent answers with a next round here. Done ends the walkthrough.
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
          <button type="button" className="button" disabled={sending} onClick={() => run(() => onSend(summary, true))} title="Send this round as the last one and close the walkthrough">
            Send and finish
          </button>
          <button type="button" className="button primary" disabled={sending} onClick={() => run(() => onSend(summary, false))}>
            {sending ? "Sending…" : feedback.length === 0 && summary.trim() === "" ? "Send: no feedback" : `Send round ${session.number}`}
          </button>
        </div>
      </dialog>
    </>
  );
}
