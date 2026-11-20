import type { SessionInfo, Submission } from "../../shared/walkthrough";

const base = "/__visual-walkthrough/sessions";

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? `The walkthrough server answered ${response.status}`);
  return body;
}

export const getSession = async (id: string) => json<SessionInfo>(await fetch(`${base}/${id}`));

export const imageUrl = (id: string, index: number) => `${base}/${id}/screens/${index}`;

export const submitSession = async (id: string, submission: Submission) =>
  json<{ ok: true }>(
    await fetch(`${base}/${id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(submission),
    }),
  );
