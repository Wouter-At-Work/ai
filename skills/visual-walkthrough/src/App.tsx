import { useEffect, useMemo, useState } from "react";
import type { Feedback, Mark, SessionInfo } from "../shared/walkthrough";
import { DotIcon } from "./components/DotIcon";
import { FlowCanvas } from "./components/FlowCanvas";
import { ScreenView } from "./components/ScreenView";
import { SendDialog } from "./components/SendDialog";
import { StepList } from "./components/StepList";
import { getSession, imageUrl, submitSession } from "./lib/api";
import { ICONS } from "./lib/dot-icons";
import type { Size } from "./lib/layout";
import { renderAnnotated } from "./lib/render";
import { navigate, useRoute, type Route } from "./lib/route";
import { useStoredState } from "./lib/storage";

const NONE: never[] = [];

/** Loads the session and the natural size of every screenshot, which the canvas layout needs. */
function useSession(id: string) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sizes, setSizes] = useState<Record<string, Size> | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let stale = false;
    getSession(id)
      .then(async (loaded) => {
        const entries = await Promise.all(
          loaded.screens.map(
            (screen, index) =>
              new Promise<[string, Size]>((resolve) => {
                const image = new Image();
                image.onload = () => resolve([screen.id, { w: image.naturalWidth, h: image.naturalHeight }]);
                image.onerror = () => resolve([screen.id, { w: 1200, h: 800 }]);
                image.src = imageUrl(id, index);
              }),
          ),
        );
        if (stale) return;
        setSession(loaded);
        setSizes(Object.fromEntries(entries));
      })
      .catch((failure) => !stale && setError(failure instanceof Error ? failure : new Error(String(failure))));
    return () => {
      stale = true;
    };
  }, [id]);

  return { session, sizes, error, markSent: () => setSession((current) => current && { ...current, status: "submitted" }) };
}

function Walkthrough({ route, sessionId }: { route: Route; sessionId: string }) {
  const { session, sizes, error, markSent } = useSession(sessionId);
  const [feedback, setFeedback] = useStoredState<Feedback[]>(`walkthrough:${sessionId}:feedback`, NONE);
  const [viewedIds, setViewedIds] = useStoredState<string[]>(`walkthrough:${sessionId}:viewed`, NONE);
  const [notice, setNotice] = useState<string | null>(null);

  const screens = session?.screens ?? [];
  const index = Math.max(0, screens.findIndex((screen) => screen.id === route.screenId));
  const current = screens[index];
  const open = session?.status === "open";
  const viewed = useMemo(() => new Set(viewedIds), [viewedIds]);
  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const item of feedback) result[item.screenId] = (result[item.screenId] ?? 0) + 1;
    return result;
  }, [feedback]);

  // A screen counts as viewed once it has been opened.
  useEffect(() => {
    if (route.mode !== "screen" || !current) return;
    setViewedIds((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
  }, [route.mode, current?.id]);

  useEffect(() => {
    if (session) document.title = `${session.title} · Walkthrough`;
  }, [session?.title]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || !current) return;
      if ((event.target as HTMLElement).closest("input, textarea, dialog")) return;
      const step = (delta: number) => {
        const target = screens[index + delta];
        if (target) navigate(sessionId, route.mode, target.id);
      };
      if (event.key === "ArrowRight" || event.key === "j") step(1);
      else if (event.key === "ArrowLeft" || event.key === "k") step(-1);
      else if (event.key === "Enter" && route.mode === "flow") navigate(sessionId, "screen", current.id);
      else if (event.key === "Escape" && route.mode === "screen") navigate(sessionId, "flow", current.id);
      else if (event.key === "f") navigate(sessionId, route.mode === "flow" ? "screen" : "flow", current.id);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [screens, index, route.mode, sessionId]);

  if (error) {
    return (
      <main className="page">
        <div className="error-box">
          <strong>This walkthrough is gone</strong>
          <p>{error.message}. Ask the agent to run /visual-walkthrough again to start a new one.</p>
        </div>
      </main>
    );
  }
  if (!session || !sizes || !current) return <main className="page muted">Loading walkthrough…</main>;

  const add = (screenId: string, input: { body: string; mark?: Mark; note?: number }) =>
    setFeedback((items) => [...items, { id: crypto.randomUUID(), screenId, ...input }]);

  async function send(summary: string, dismissed = false) {
    if (!session || !sizes) return;
    const images: Record<string, string> = {};
    if (!dismissed) {
      for (const [screenIndex, screen] of session.screens.entries()) {
        const items = feedback.filter((item) => item.screenId === screen.id);
        if (items.some((item) => item.mark)) images[screen.id] = await renderAnnotated(imageUrl(session.id, screenIndex), items);
      }
    }
    await submitSession(session.id, { dismissed, summary, feedback: dismissed ? [] : feedback, sizes, images });
    markSent();
    setNotice(
      dismissed
        ? "Walkthrough dismissed. The agent was told to make no changes."
        : "Feedback sent to the agent. You can close this tab.",
    );
  }

  return (
    <div className="walk-layout">
      <header className="review-header">
        <div className="review-title">
          <h1>{session.title}</h1>
          <span className="label">
            {screens.length} screen{screens.length === 1 ? "" : "s"} · {session.links.length} link
            {session.links.length === 1 ? "" : "s"}
            {(notice || !open) && ` · ${notice ?? "This walkthrough was already sent to the agent."}`}
          </span>
        </div>
        <div className="segmented" role="group" aria-label="View">
          <button type="button" aria-pressed={route.mode === "flow"} onClick={() => navigate(sessionId, "flow", current.id)}>
            <DotIcon icon={ICONS.flow} />
            Flow
          </button>
          <button type="button" aria-pressed={route.mode === "screen"} onClick={() => navigate(sessionId, "screen", current.id)}>
            <DotIcon icon={ICONS.screen} />
            Screen
          </button>
        </div>
        <span className="chip-label">
          {index + 1} / {screens.length}
        </span>
        <SendDialog
          session={session}
          feedback={feedback}
          disabled={!open}
          onSend={(summary) => send(summary)}
          onDismiss={() => send("", true)}
        />
      </header>

      <StepList
        session={session}
        currentId={current.id}
        viewed={viewed}
        counts={counts}
        onSelect={(screenId) => navigate(sessionId, route.mode, screenId)}
      />

      <main className="walk-main">
        {route.mode === "flow" ? (
          <FlowCanvas
            session={session}
            sizes={sizes}
            currentId={current.id}
            viewed={viewed}
            counts={counts}
            onOpen={(screenId) => navigate(sessionId, "screen", screenId)}
          />
        ) : (
          <ScreenView
            session={session}
            index={index}
            size={sizes[current.id] ?? { w: 1200, h: 800 }}
            feedback={feedback.filter((item) => item.screenId === current.id)}
            open={open}
            onAdd={(input) => add(current.id, input)}
            onEdit={(id, body) => setFeedback((items) => items.map((item) => (item.id === id ? { ...item, body } : item)))}
            onRemove={(id) => setFeedback((items) => items.filter((item) => item.id !== id))}
            onGo={(screenId) => navigate(sessionId, "screen", screenId)}
          />
        )}
      </main>
    </div>
  );
}

export function App() {
  const route = useRoute();
  if (!route.sessionId) {
    return (
      <main className="page">
        <h1 className="wordmark">Walkthrough</h1>
        <p className="muted">
          Nothing is open. Ask your agent to walk you through a design with <code>/visual-walkthrough</code>.
        </p>
      </main>
    );
  }
  return <Walkthrough key={route.sessionId} route={route} sessionId={route.sessionId} />;
}
