import { useEffect, useRef } from "react";
import type { SessionInfo } from "../../shared/walkthrough";
import { ICONS } from "../lib/dot-icons";
import { Markdown } from "../lib/markdown";
import { DotIcon } from "./DotIcon";

interface StepListProps {
  session: SessionInfo;
  currentId: string;
  viewed: Set<string>;
  counts: Record<string, number>;
  onSelect(screenId: string): void;
}

/** The walkthrough in order: every screen as a step, with what you have seen and commented on. */
export function StepList({ session, currentId, viewed, counts, onSelect }: StepListProps) {
  const list = useRef<HTMLUListElement>(null);
  const seen = session.screens.filter((screen) => viewed.has(screen.id)).length;

  useEffect(() => {
    list.current?.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [currentId]);

  return (
    <nav className="step-list">
      {session.description && <Markdown text={session.description} className="step-intro" />}
      <div className="step-list-header">
        <span>
          Steps<span className="count">{seen} / {session.screens.length} viewed</span>
        </span>
      </div>
      <progress value={seen} max={session.screens.length} />
      <ul ref={list}>
        {session.screens.map((screen, index) => (
          <li key={screen.id}>
            <button
              type="button"
              className={`step-item${screen.id === currentId ? " active" : ""}${viewed.has(screen.id) ? " viewed" : ""}`}
              onClick={() => onSelect(screen.id)}
            >
              <span className="step-number">{index + 1}</span>
              <span className="step-name">
                <span className="step-title">{screen.title}</span>
                {screen.state && <span className="step-state">{screen.state}</span>}
              </span>
              {(counts[screen.id] ?? 0) > 0 && (
                <span className="comment-count mine">
                  <DotIcon icon={ICONS.comment} />
                  {counts[screen.id]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <p className="shortcuts">
        <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Enter</kbd> open · <kbd>f</kbd> flow · <kbd>c</kbd> <kbd>d</kbd> tools
      </p>
    </nav>
  );
}
