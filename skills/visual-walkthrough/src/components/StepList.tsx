import { useEffect, useRef } from "react";
import type { View } from "../lib/api";
import { ICONS } from "../lib/dot-icons";
import { DotIcon } from "./DotIcon";

interface StepListProps {
  session: View;
  currentId: string;
  viewed: Set<string>;
  counts: Record<string, number>;
  /** Questions asked right away, per screen: how many still wait for the agent, how many are answered. */
  asked: Record<string, { waiting: number; answered: number }>;
  onSelect(screenId: string): void;
}

/** The outline beside an opened screen: every step in order, with side states indented and what you commented on. */
export function StepList({ session, currentId, viewed, counts, asked, onSelect }: StepListProps) {
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    list.current?.querySelector(".active")?.scrollIntoView({ block: "center" });
  }, [currentId]);

  return (
    <nav className="step-list" aria-label="Steps">
      <ul ref={list}>
        {session.screens.map((screen) => (
          <li key={screen.id} className={screen.parent ? "step-side" : undefined}>
            <button
              type="button"
              className={`step-item${screen.id === currentId ? " active" : ""}${viewed.has(screen.id) ? " viewed" : ""}`}
              aria-current={screen.id === currentId ? "step" : undefined}
              onClick={() => onSelect(screen.id)}
            >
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
              {asked[screen.id] && (
                <span
                  className={`comment-count question${asked[screen.id]?.waiting ? " waiting" : ""}`}
                  title={`${asked[screen.id]?.waiting} waiting for the agent, ${asked[screen.id]?.answered} answered`}
                >
                  Q{asked[screen.id]?.waiting || asked[screen.id]?.answered}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
