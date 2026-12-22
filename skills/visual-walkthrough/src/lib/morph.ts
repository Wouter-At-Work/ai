import { flushSync } from "react-dom";

const cardImage = (id: string) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"] .flow-card > img`);
const stageImage = () => document.querySelector<HTMLImageElement>(".stage > img");

/**
 * Changes between the canvas and one screen, with the screenshot growing out of its card or
 * shrinking back into it. Without view transitions, or with reduced motion, it just changes.
 * @param apply changes the route; it must render before it returns
 */
export function morph(screenId: string, to: "screen" | "flow", apply: () => void) {
  if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  const name = (element: HTMLElement | null, value: string) => {
    if (element) element.style.viewTransitionName = value;
  };
  const from = to === "screen" ? cardImage(screenId) : stageImage();
  name(from, "screenshot");
  const transition = document.startViewTransition(async () => {
    flushSync(apply);
    name(from, "");
    // The larger copy of the screenshot is cached, but still has to be decoded to be in the picture.
    if (to === "screen") await stageImage()?.decode().catch(() => {});
    name(to === "screen" ? stageImage() : cardImage(screenId), "screenshot");
  });
  void transition.finished.finally(() => {
    name(stageImage(), "");
    name(cardImage(screenId), "");
  });
}
