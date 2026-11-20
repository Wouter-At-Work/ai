import { useState } from "react";
import { letter, waiting, type Feedback, type Mark, type Question, type Response } from "../../shared/walkthrough";
import { Markdown } from "../lib/markdown";
import { Composer } from "./Composer";

export function markLabel(item: { mark?: Mark; note?: number }) {
  if (item.mark?.kind === "pin") return "pin";
  if (item.mark?.kind === "box") return "region";
  if (item.mark?.kind === "draw") return "drawing";
  return item.note !== undefined ? `on note ${letter(item.note)}` : "whole screen";
}

const STATUS: Record<Response["status"], string> = { done: "Done", wontfix: "Won't fix", question: "Question back" };

/** A question asked right away: the user's messages, the agent's answers, and room for a follow-up. */
export function QuestionThread({ question, open, onFollowUp }: { question: Question; open: boolean; onFollowUp?(body: string): Promise<void> }) {
  const [replying, setReplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <ol className="thread">
        {question.messages.map((message, index) => (
          <li key={index} className={message.from}>
            {message.from === "agent" ? (
              <>
                <span className="label">Agent</span>
                <Markdown text={message.body} />
              </>
            ) : (
              <p className="draft-body">{message.body}</p>
            )}
          </li>
        ))}
      </ol>
      <span className="note-actions">
        <span className="label">
          {markLabel(question)} · {waiting(question) ? "waiting for the agent…" : "answered"}
        </span>
        {open && onFollowUp && !replying && (
          <button type="button" className="link-button" onClick={() => setReplying(true)}>
            Follow-up
          </button>
        )}
      </span>
      {replying && onFollowUp && (
        <Composer
          placeholder="A follow-up question…"
          saveLabel="Ask now"
          onCancel={() => setReplying(false)}
          onSave={(body) =>
            void onFollowUp(body).then(
              () => setReplying(false),
              (failure) => setError(`Not sent: ${failure instanceof Error ? failure.message : String(failure)}`),
            )
          }
        />
      )}
      {error && <p className="error-text">{error}</p>}
    </>
  );
}

export interface EarlierRound {
  round: number;
  feedback: Feedback[];
  questions: Question[];
}

/** What was said about this screen in earlier rounds, with the agent's responses. Collapsed by default. */
export function EarlierRounds({ rounds, responses }: { rounds: EarlierRound[]; responses: Map<string, Response> }) {
  const count = rounds.reduce((sum, round) => sum + round.feedback.length + round.questions.length, 0);
  if (count === 0) return null;
  return (
    <details className="earlier">
      <summary className="section-title">Earlier rounds ({count})</summary>
      {rounds.map(({ round, feedback, questions }) => (
        <ul key={round} className="note-list">
          {feedback.map((item) => {
            const response = responses.get(item.id);
            return (
              <li key={item.id} className="note mine">
                <div className="note-main">
                  <span className="label">
                    Round {round} · {item.kind === "question" ? "question" : "feedback"} · {markLabel(item)}
                  </span>
                  <p className="draft-body">{item.body}</p>
                  {response ? (
                    <div className="thread-answer">
                      <span className={`tag${response.status === "done" ? " ok" : ""}`}>{STATUS[response.status]}</span>
                      <Markdown text={response.body} />
                    </div>
                  ) : (
                    <span className="label">No response from the agent</span>
                  )}
                </div>
              </li>
            );
          })}
          {questions.map((question) => (
            <li key={question.id} className="note mine">
              <div className="note-main">
                <span className="label">Round {round} · asked right away</span>
                <QuestionThread question={question} open={false} />
              </div>
            </li>
          ))}
        </ul>
      ))}
    </details>
  );
}
