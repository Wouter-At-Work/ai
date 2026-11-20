import { useEffect, useMemo, useRef, useState } from "react";
import { waiting, type Feedback, type Mark, type Response, type SessionInfo } from "../shared/walkthrough";
import type { Kind } from "./components/Composer";
import { DotIcon } from "./components/DotIcon";
import { FlowCanvas } from "./components/FlowCanvas";
import { ScreenView } from "./components/ScreenView";
import { SendDialog } from "./components/SendDialog";
import { StepList } from "./components/StepList";
import type { EarlierRound } from "./components/Thread";
import { askQuestion, followUp, getSession, imageUrl, saveState, submitSession, type View } from "./lib/api";
import { ICONS } from "./lib/dot-icons";
import type { Size } from "./lib/layout";
import { renderAnnotated } from "./lib/render";
import { navigate, useRoute, type Route } from "./lib/route";

const POLL_MS = 3000;

/**
 * Loads the session, and polls it while the user waits on the agent: for answers to questions,
 * or for the next round after sending one.
 */
function useSession(id: string) {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const latest = session?.rounds.at(-1);
  const polling =
    session?.status === "submitted" || (session?.status === "open" && Boolean(latest?.questions.some(waiting)));

  const load = () =>
    getSession(id)
      .then(setSession)
      .catch((failure) => setError(failure instanceof Error ? failure : new Error(String(failure))));

  useEffect(() => {
    void load();
  }, [id]);

  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void getSession(id).then(setSession, () => {}), POLL_MS);
    return () => clearInterval(timer);
  }, [id, polling]);

  return { session, error, reload: load };
}

/** The natural size of every screenshot in a round, which the canvas layout needs. */
function useSizes(view: View | undefined) {
  const [sizes, setSizes] = useState<{ key: string; sizes: Record<string, Size> } | null>(null);
  const key = view ? `${view.number}:${view.uploadedAt}` : "";

  useEffect(() => {
    if (!view) return;
    let stale = false;
    Promise.all(
      view.screens.map(
        (screen, index) =>
          new Promise<[string, Size]>((resolve) => {
            const image = new Image();
            image.onload = () => resolve([screen.id, { w: image.naturalWidth, h: image.naturalHeight }]);
            image.onerror = () => resolve([screen.id, { w: 1200, h: 800 }]);
            image.src = imageUrl(view, index);
          }),
      ),
    ).then((entries) => !stale && setSizes({ key, sizes: Object.fromEntries(entries) }));
    return () => {
      stale = true;
    };
  }, [key]);

  return sizes?.key === key ? sizes.sizes : null;
}

/**
 * The user's comments and viewed steps on the latest round. They live on the server, so another
 * browser picks them up; every change is saved shortly after it is made.
 */
function useRoundState(session: SessionInfo | null) {
  const latest = session?.rounds.at(-1);
  const [state, setState] = useState<{ round: number; feedback: Feedback[]; viewed: string[] } | null>(null);
  const saved = useRef("");

  // Taken from the server when the page loads and when a new round arrives, not on every poll.
  useEffect(() => {
    if (!latest) return;
    const next = { round: latest.number, feedback: latest.feedback, viewed: latest.viewed };
    saved.current = JSON.stringify(next);
    setState(next);
  }, [session?.id, latest?.number, latest?.uploadedAt]);

  useEffect(() => {
    if (!session || !state || session.status !== "open" || JSON.stringify(state) === saved.current) return;
    const timer = setTimeout(() => {
      saved.current = JSON.stringify(state);
      void saveState(session.id, { feedback: state.feedback, viewed: state.viewed }).catch(() => {});
    }, 400);
    return () => clearTimeout(timer);
  }, [state, session?.status]);

  const update = (change: (current: { feedback: Feedback[]; viewed: string[] }) => Partial<{ feedback: Feedback[]; viewed: string[] }>) =>
    setState((current) => current && { ...current, ...change(current) });

  return {
    feedback: state?.feedback ?? [],
    viewed: state?.viewed ?? [],
    setFeedback: (change: (items: Feedback[]) => Feedback[]) => update((current) => ({ feedback: change(current.feedback) })),
    setViewed: (change: (ids: string[]) => string[]) => update((current) => ({ viewed: change(current.viewed) })),
  };
}

function Walkthrough({ route, sessionId }: { route: Route; sessionId: string }) {
  const { session, error, reload } = useSession(sessionId);
  const mine = useRoundState(session);
  /** The round on screen; null follows the latest. */
  const [roundNumber, setRoundNumber] = useState<number | null>(null);

  const rounds = session?.rounds ?? [];
  const latest = rounds.at(-1);
  const round = (roundNumber !== null ? rounds[roundNumber - 1] : undefined) ?? latest;
  const view = useMemo<View | undefined>(() => round && { ...round, id: sessionId }, [round, sessionId]);
  const sizes = useSizes(view);
  const isLatest = round === latest;
  const open = session?.status === "open" && isLatest;

  const screens = view?.screens ?? [];
  const index = Math.max(0, screens.findIndex((screen) => screen.id === route.screenId));
  const current = screens[index];
  const feedback = isLatest ? mine.feedback : (round?.feedback ?? []);
  const viewed = useMemo(() => new Set(isLatest ? mine.viewed : (round?.viewed ?? [])), [isLatest, mine.viewed, round]);
  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const item of feedback) result[item.screenId] = (result[item.screenId] ?? 0) + 1;
    return result;
  }, [feedback]);
  const asked = useMemo(() => {
    const result: Record<string, { waiting: number; answered: number }> = {};
    for (const question of round?.questions ?? []) {
      const entry = (result[question.screenId] ??= { waiting: 0, answered: 0 });
      if (waiting(question)) entry.waiting++;
      else entry.answered++;
    }
    return result;
  }, [round]);
  // The agent's latest response to each piece of feedback, from any later round.
  const responses = useMemo(() => {
    const result = new Map<string, Response>();
    for (const later of rounds) for (const response of later.responses) result.set(response.feedbackId, response);
    return result;
  }, [rounds]);
  const earlier = useMemo<EarlierRound[]>(
    () =>
      rounds
        .filter((other) => round && other.number < round.number)
        .map((other) => ({
          round: other.number,
          feedback: other.feedback.filter((item) => item.screenId === current?.id),
          questions: other.questions.filter((question) => question.screenId === current?.id),
        })),
    [rounds, round, current?.id],
  );

  // A new round from the agent replaces the one on screen.
  useEffect(() => setRoundNumber(null), [latest?.number]);

  // A screen counts as viewed once it has been opened.
  useEffect(() => {
    if (route.mode !== "screen" || !current || !open) return;
    mine.setViewed((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
  }, [route.mode, current?.id, open]);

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
  if (!session || !view || !sizes || !current) return <main className="page muted">Loading walkthrough…</main>;

  const add = (screenId: string, input: { body: string; kind: Kind; mark?: Mark; note?: number }) => {
    const { kind, ...rest } = input;
    const item: Feedback = { id: crypto.randomUUID().slice(0, 8), screenId, ...rest, ...(kind === "question" ? { kind } : {}) };
    mine.setFeedback((items) => [...items, item]);
  };

  async function ask(input: { body: string; mark?: Mark; note?: number }) {
    if (!view || !sizes || !current) return;
    const image = input.mark ? await renderAnnotated(imageUrl(view, index), [{ mark: input.mark }], () => "Q") : undefined;
    await askQuestion(sessionId, { screenId: current.id, ...input, size: sizes[current.id] ?? { w: 1200, h: 800 }, image });
    await reload();
  }

  async function send(summary: string, final: boolean, dismissed = false) {
    if (!view || !sizes) return;
    const images: Record<string, string> = {};
    if (!dismissed) {
      for (const [screenIndex, screen] of view.screens.entries()) {
        const items = feedback.filter((item) => item.screenId === screen.id);
        if (items.some((item) => item.mark)) images[screen.id] = await renderAnnotated(imageUrl(view, screenIndex), items);
      }
    }
    await submitSession(sessionId, { dismissed, final, summary, feedback: dismissed ? [] : feedback, sizes, images });
    await reload();
  }

  const status =
    session.status === "done"
      ? "Done. This walkthrough is closed."
      : !isLatest
        ? "Read only"
        : session.status === "submitted"
          ? `Round ${view.number} sent. The agent's next round appears here.`
          : null;

  return (
    <div className="walk-layout">
      <header className="review-header">
        <div className="review-title">
          <h1>{session.title}</h1>
          <span className="label">
            {rounds.length > 1 && `Round ${view.number} of ${rounds.length} · `}
            {screens.length} screen{screens.length === 1 ? "" : "s"} · {view.links.length} link
            {view.links.length === 1 ? "" : "s"}
            {status && ` · ${status}`}
          </span>
        </div>
        {rounds.length > 1 && (
          <div className="segmented small" role="group" aria-label="Round">
            {rounds.map((other) => (
              <button
                key={other.number}
                type="button"
                aria-pressed={other.number === view.number}
                onClick={() => setRoundNumber(other === latest ? null : other.number)}
                title={`Round ${other.number}`}
              >
                Round {other.number}
              </button>
            ))}
          </div>
        )}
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
          session={view}
          status={session.status}
          feedback={feedback}
          disabled={!open}
          onSend={(summary, final) => send(summary, final)}
          onDismiss={() => send("", true, true)}
        />
      </header>

      <StepList
        session={view}
        currentId={current.id}
        viewed={viewed}
        counts={counts}
        asked={asked}
        onSelect={(screenId) => navigate(sessionId, route.mode, screenId)}
      />

      <main className="walk-main">
        {route.mode === "flow" ? (
          <FlowCanvas
            key={`${view.number}:${view.uploadedAt}`}
            session={view}
            sizes={sizes}
            currentId={current.id}
            viewed={viewed}
            counts={counts}
            onOpen={(screenId) => navigate(sessionId, "screen", screenId)}
          />
        ) : (
          <ScreenView
            session={view}
            index={index}
            size={sizes[current.id] ?? { w: 1200, h: 800 }}
            feedback={feedback.filter((item) => item.screenId === current.id)}
            questions={view.questions.filter((question) => question.screenId === current.id)}
            earlier={earlier}
            responses={responses}
            open={open}
            onAdd={(input) => add(current.id, input)}
            onAsk={ask}
            onFollowUp={async (questionId, body) => {
              await followUp(sessionId, questionId, body);
              await reload();
            }}
            onEdit={(id, body) => mine.setFeedback((items) => items.map((item) => (item.id === id ? { ...item, body } : item)))}
            onRemove={(id) => mine.setFeedback((items) => items.filter((item) => item.id !== id))}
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
