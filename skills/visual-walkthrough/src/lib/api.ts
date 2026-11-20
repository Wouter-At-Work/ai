import type { Feedback, Mark, Question, Round, SessionInfo, Submission } from "../../shared/walkthrough";

const base = "/__visual-walkthrough/sessions";

/** One round of a session, as the components show it. */
export type View = Round & { id: string };

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The walkthrough server answered ${response.status}`);
  return body;
}

const post = (url: string, input: unknown, method = "POST") =>
  fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });

export const getSession = async (id: string) => json<SessionInfo>(await fetch(`${base}/${id}`));

export const imageUrl = (view: View, index: number) =>
  `${base}/${view.id}/screens/${view.number}/${index}?v=${encodeURIComponent(view.uploadedAt)}`;

export const saveState = async (id: string, state: { feedback: Feedback[]; viewed: string[] }) =>
  json<{ ok: true }>(await post(`${base}/${id}/state`, state, "PUT"));

export const askQuestion = async (
  id: string,
  input: { screenId: string; body: string; mark?: Mark; note?: number; size: { w: number; h: number }; image?: string },
) => json<Question>(await post(`${base}/${id}/questions`, input));

export const followUp = async (id: string, questionId: string, body: string) =>
  json<Question>(await post(`${base}/${id}/questions/${questionId}/follow-up`, { body }));

export const submitSession = async (id: string, submission: Submission) =>
  json<{ ok: true }>(await post(`${base}/${id}/submit`, submission));
