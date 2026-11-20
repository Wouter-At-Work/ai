import dagre from "@dagrejs/dagre";
import type { Link, Screen } from "../../shared/walkthrough";

export interface Size {
  w: number;
  h: number;
}

const CAPTION = 42;

/**
 * The size of a screen's card on the canvas: wide for landscape screenshots, narrow for portrait
 * ones, and cropped from the top when the screenshot is very tall.
 * @example cardSize({ w: 1440, h: 900 }) // → { w: 280, thumb: 175, h: 217 }
 */
export function cardSize(size: Size | undefined) {
  const ratio = size ? size.h / size.w : 0.66;
  const w = ratio > 1.2 ? 170 : 280;
  const thumb = Math.round(Math.min(Math.max(w * ratio, 100), 340));
  return { w, thumb, h: thumb + CAPTION };
}

/** The smaller card that stands in for a screen a link loops back to. */
export function ghostSize(size: Size | undefined) {
  const ratio = size ? size.h / size.w : 0.66;
  const w = ratio > 1.2 ? 110 : 170;
  const thumb = Math.round(Math.min(Math.max(w * ratio, 64), 210));
  return { w, thumb, h: thumb + 36 };
}

export interface Ghost {
  /** Node id on the canvas. */
  id: string;
  /** Index of the link this ghost ends. */
  link: number;
  /** The screen the link really goes to. */
  to: string;
}

/**
 * The links that loop: they lead back to a screen the flow already came through (or to the same
 * screen). Found by walking the links depth-first from the screens in walkthrough order.
 * @example loopingLinks([a, b], [{ from: "a", to: "b" }, { from: "b", to: "a" }]) // → Set { 1 }
 */
export function loopingLinks(screens: Screen[], links: Link[]): Set<number> {
  const loops = new Set<number>();
  const state = new Map<string, "open" | "done">();
  const visit = (id: string) => {
    state.set(id, "open");
    links.forEach((link, index) => {
      if (link.from !== id) return;
      if (state.get(link.to) === "open") loops.add(index);
      else if (!state.has(link.to)) visit(link.to);
    });
    state.set(id, "done");
  };
  for (const screen of screens) if (!state.has(screen.id)) visit(screen.id);
  return loops;
}

/**
 * Lays the screens out left to right along their links, so every arrow enters a card on the left
 * and leaves on the right. A link that loops back does not run backwards: it ends in a ghost of
 * its target, placed to the right of where it starts.
 * @returns the top-left corner of each card and ghost by node id, and the ghosts
 */
export function layoutFlow(screens: Screen[], links: Link[], sizes: Record<string, Size>) {
  const loops = loopingLinks(screens, links);
  const ghosts: Ghost[] = [...loops].map((link) => ({ id: `ghost:${link}`, link, to: links[link]?.to ?? "" }));
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 64, ranksep: 180, marginx: 40, marginy: 40 });
  graph.setDefaultEdgeLabel(() => ({}));
  const boxes: Record<string, { w: number; h: number }> = {};
  for (const screen of screens) boxes[screen.id] = cardSize(sizes[screen.id]);
  for (const ghost of ghosts) boxes[ghost.id] = ghostSize(sizes[ghost.to]);
  for (const [id, box] of Object.entries(boxes)) graph.setNode(id, { width: box.w, height: box.h });
  links.forEach((link, index) => graph.setEdge(link.from, loops.has(index) ? `ghost:${index}` : link.to));
  dagre.layout(graph);
  const positions: Record<string, { x: number; y: number }> = {};
  for (const [id, box] of Object.entries(boxes)) {
    const node = graph.node(id);
    positions[id] = { x: node.x - box.w / 2, y: node.y - box.h / 2 };
  }
  return { positions, ghosts };
}
