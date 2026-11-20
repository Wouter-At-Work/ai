import { useSyncExternalStore } from "react";

export interface Route {
  sessionId: string | null;
  mode: "flow" | "screen";
  screenId: string | null;
}

/**
 * The hash is `#/<session>/<flow|screen>/<screen id>`.
 * @example parseRoute("#/abc/screen/cart") // → { sessionId: "abc", mode: "screen", screenId: "cart" }
 */
export function parseRoute(hash: string): Route {
  const [sessionId, mode, screenId] = hash.replace(/^#\/?/, "").split("/");
  return { sessionId: sessionId || null, mode: mode === "screen" ? "screen" : "flow", screenId: screenId || null };
}

export function navigate(sessionId: string, mode: Route["mode"], screenId: string) {
  window.location.hash = `#/${sessionId}/${mode}/${screenId}`;
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
