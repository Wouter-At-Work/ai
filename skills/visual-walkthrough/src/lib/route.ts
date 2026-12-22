import { useSyncExternalStore } from "react";
import { morph } from "./morph";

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

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

/** Goes to a screen, on the canvas or opened. Between the two, the screenshot grows or shrinks into place. */
export function navigate(sessionId: string, mode: Route["mode"], screenId: string) {
  const apply = () => {
    window.history.pushState(null, "", `#/${sessionId}/${mode}/${screenId}`);
    notify();
  };
  if (parseRoute(window.location.hash).mode === mode) apply();
  else morph(screenId, mode, apply);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  window.addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
    window.removeEventListener("hashchange", listener);
  };
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
