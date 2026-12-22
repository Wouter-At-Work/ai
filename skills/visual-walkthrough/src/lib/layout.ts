import dagre from "@dagrejs/dagre";
import type { Decision, Link, Round } from "../../shared/walkthrough";

export interface Size {
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  w: number;
  h: number;
}

/** The title above a screenshot. The same space is kept free below it, for the states button. */
export const CAPTION = 48;

/**
 * The size of a screen's card on the canvas: wide for landscape screenshots, narrow for portrait
 * ones, and cropped from the top when the screenshot is very tall.
 * @example cardSize({ w: 1440, h: 900 }) // → { w: 320, thumb: 200, h: 248 }
 */
export function cardSize(size: Size | undefined) {
  const ratio = size ? size.h / size.w : 0.66;
  const w = ratio > 1.2 ? 200 : 320;
  const thumb = Math.round(Math.min(Math.max(w * ratio, 110), 440));
  return { w, thumb, h: thumb + CAPTION };
}

/** The smaller card that stands in for a screen a link loops back to. */
export function ghostSize(size: Size | undefined) {
  const ratio = size ? size.h / size.w : 0.66;
  const w = ratio > 1.2 ? 110 : 170;
  const thumb = Math.round(Math.min(Math.max(w * ratio, 64), 210));
  return { w, thumb, h: thumb + 36 };
}

/** The size of a decision, by how its title wraps. */
const decisionSize = (decision: Decision) => ({ w: 180, h: 44 + 20 * Math.ceil(decision.title.length / 18) });

/** The room a link's label needs, by how it wraps. */
const labelSize = (label: string | undefined) =>
  label ? { width: Math.min(150, label.length * 7 + 14), height: 18 * Math.ceil((label.length * 7) / 136) + 6 } : { width: 0, height: 0 };

export interface Ghost {
  /** Node id on the canvas. */
  id: string;
  /** Index of the link this ghost ends. */
  link: number;
  /** The screen or decision the link really goes to. */
  to: string;
}

/**
 * The links that loop: they lead back to a node the flow already came through (or to the same
 * one). Found by walking the links depth-first from the nodes in walkthrough order.
 * @example loopingLinks(["a", "b"], [{ from: "a", to: "b" }, { from: "b", to: "a" }]) // → Set { 1 }
 */
export function loopingLinks(ids: string[], links: Link[]): Set<number> {
  const known = new Set(ids);
  const loops = new Set<number>();
  const state = new Map<string, "open" | "done">();
  const visit = (id: string) => {
    state.set(id, "open");
    links.forEach((link, index) => {
      if (link.from !== id || !known.has(link.to)) return;
      if (state.get(link.to) === "open") loops.add(index);
      else if (!state.has(link.to)) visit(link.to);
    });
    state.set(id, "done");
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  return loops;
}

/**
 * The links that leave or enter a screen, with decisions skipped: each goes on to the screens behind
 * them. The label is what leads into the last screen, with the question it answers.
 * @example throughDecisions(round, "welcome", "from") // → [{ from: "welcome", to: "email", label: "Sign-in method? Email" }]
 */
export function throughDecisions(round: Pick<Round, "links" | "decisions">, id: string, end: "from" | "to"): Link[] {
  const other = end === "from" ? "to" : "from";
  const titles = new Map((round.decisions ?? []).map((decision) => [decision.id, decision.title]));
  const follow = (at: string, seen: string[], answer?: string): Link[] =>
    round.links
      .filter((link) => link[end] === at)
      .flatMap((link) => {
        const label = answer ?? [titles.get(link.from), link.label].filter(Boolean).join(" ");
        if (!titles.has(link[other])) return [{ ...link, [end]: id, label }];
        if (seen.includes(link[other])) return [];
        return follow(link[other], [...seen, link[other]], end === "to" ? label : undefined);
      });
  const found = new Map(follow(id, []).map((link) => [`${link.from} ${link.to} ${link.label}`, link]));
  return [...found.values()];
}

/** The side states of one screen, unfolded: a tray below its card with a card per state. */
export interface Tray extends Box {
  parent: string;
}

/** How a link is drawn: a line through these points, and the middle of its label. */
export interface Route {
  points: Point[];
  label: Point;
}

export interface FlowLayout {
  /** The box of every card, decision and ghost on the canvas, by node id. */
  boxes: Record<string, Box>;
  ghosts: Ghost[];
  trays: Tray[];
  /** By link index. A link without a route is not drawn. */
  routes: Map<number, Route>;
  /** Links from a side state to elsewhere, which its card names instead of drawing, by state id. */
  exits: Map<string, Link[]>;
}

const PAD = 28;
const GAP = 36;
const EXIT_LINE = 22;

/** The middle of a card's screenshot, where links arrive and leave. */
const middle = (box: Box, caption: number) => box.y + caption + (box.h - caption) / 2;

/**
 * Lays out the main path left to right along its links, so every arrow enters a card on the left
 * and leaves on the right, and routes the links around the cards. A link that loops back does not
 * run backwards: it ends in a ghost of its target. Side states only take part when their screen is
 * in `unfolded`: they get a tray below it, and nothing on the main path moves.
 */
export function layoutFlow(
  { screens, links, decisions = [] }: Pick<Round, "screens" | "links" | "decisions">,
  sizes: Record<string, Size>,
  unfolded: Set<string>,
): FlowLayout {
  const main = screens.filter((screen) => !screen.parent);
  const parentOf = new Map(screens.flatMap((screen) => (screen.parent ? [[screen.id, screen.parent] as const] : [])));
  const isMain = (link: Link) => !parentOf.has(link.from) && !parentOf.has(link.to);
  const mainLinks = links.map((link) => (isMain(link) ? link : { ...link, from: "", to: "" }));
  const loops = loopingLinks([...main, ...decisions].map((node) => node.id), mainLinks);
  const ghosts: Ghost[] = [...loops].map((link) => ({ id: `ghost:${link}`, link, to: links[link]?.to ?? "" }));

  // The step order is the main path: links along it weigh more, which keeps it a straight line.
  const order = new Map(main.map((screen, index) => [screen.id, index]));
  const onPath = (link: Link): boolean => {
    const from = order.get(link.from);
    const to = order.get(link.to);
    if (from !== undefined && to !== undefined) return to === from + 1;
    if (from !== undefined) return mainLinks.some((next) => next.from === link.to && order.get(next.to) === from + 1);
    if (to !== undefined) return mainLinks.some((last) => last.to === link.from && order.get(last.from) === to - 1);
    return false;
  };

  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: "LR", nodesep: 40, ranksep: 90, edgesep: 28, marginx: 40, marginy: 40 });
  const captions: Record<string, number> = {};
  for (const screen of main) {
    const card = cardSize(sizes[screen.id]);
    captions[screen.id] = CAPTION;
    // As much room below the screenshot as above it, so its middle is the middle of the node.
    graph.setNode(screen.id, { width: card.w, height: card.h + CAPTION });
  }
  for (const decision of decisions) {
    const size = decisionSize(decision);
    graph.setNode(decision.id, { width: size.w, height: size.h });
  }
  for (const ghost of ghosts) {
    const size = order.has(ghost.to) ? ghostSize(sizes[ghost.to]) : { w: 150, h: 36 };
    graph.setNode(ghost.id, { width: size.w, height: size.h });
  }
  links.forEach((link, index) => {
    if (!isMain(link)) return;
    const to = loops.has(index) ? `ghost:${index}` : link.to;
    graph.setEdge(link.from, to, { ...labelSize(link.label), labelpos: "c", weight: onPath(link) ? 20 : 1 }, String(index));
  });
  dagre.layout(graph);

  const boxes: Record<string, Box> = {};
  for (const id of graph.nodes()) {
    const node = graph.node(id);
    const h = node.height - (captions[id] ?? 0);
    boxes[id] = { x: node.x - node.width / 2, y: node.y - node.height / 2, w: node.width, h };
  }
  const routes = new Map<number, Route>();
  for (const edge of graph.edges()) {
    const { points, x, y } = graph.edge(edge) as { points: Point[]; x?: number; y?: number };
    const from = boxes[edge.v] as Box;
    const to = boxes[edge.w] as Box;
    const start = { x: from.x + from.w, y: middle(from, captions[edge.v] ?? 0) };
    const end = { x: to.x, y: middle(to, captions[edge.w] ?? 0) };
    const inner = points.slice(1, -1);
    const half = inner[Math.floor(inner.length / 2)] ?? start;
    routes.set(Number(edge.name), { points: [start, ...inner, end], label: { x: x ?? half.x, y: y ?? half.y } });
  }

  const trays: Tray[] = [];
  const exits = new Map<string, Link[]>();
  // From right to left, so the lines down to a tray pass beside the trays that are already there.
  const byColumn = [...main].sort((a, b) => (boxes[b.id] as Box).x - (boxes[a.id] as Box).x);
  for (const parent of byColumn) {
    if (!unfolded.has(parent.id)) continue;
    const states = screens.filter((screen) => screen.parent === parent.id);
    if (states.length === 0) continue;
    const inTray = new Set(states.map((state) => state.id));
    const leaves = (link: Link) => parentOf.has(link.from) && !inTray.has(link.to);
    for (const state of states) exits.set(state.id, links.filter((link) => link.from === state.id && leaves(link)));

    const cards = states.map((state) => cardSize(sizes[state.id]));
    const arriving = (id: string) => links.filter((link) => link.to === id && !parentOf.has(link.from));
    const labelRoom = Math.max(1, ...states.map((state) => arriving(state.id).length)) * 24 + 16;
    const exitRoom = Math.max(...states.map((state) => (exits.get(state.id) ?? []).length)) * EXIT_LINE;
    const w = cards.reduce((sum, card) => sum + card.w, 0) + GAP * (cards.length - 1) + PAD * 2;
    const h = labelRoom + Math.max(...cards.map((card) => card.h)) + exitRoom + PAD;
    const from = boxes[parent.id] as Box;
    const x = from.x - PAD;

    // The tray goes in the first free space below its screen: under every card, link and tray in the way.
    const taken = [
      ...trays,
      ...Object.entries(boxes).map(([id, box]) => ({ ...box, h: box.h + (captions[id] ? CAPTION : 0) })),
      ...[...routes.values()].flatMap((route) =>
        route.points.slice(1).map((point, index) => {
          const last = route.points[index] as Point;
          const top = Math.min(last.y, point.y);
          return { x: Math.min(last.x, point.x), y: top, w: Math.abs(point.x - last.x), h: Math.max(last.y, point.y) - top };
        }),
      ),
    ];
    let y = from.y + from.h + CAPTION + 32;
    for (let settled = false; !settled; ) {
      settled = true;
      for (const box of taken) {
        const bottom = box.y + box.h + 48;
        if (box.y < y + h && bottom > y && box.x < x + w && box.x + box.w > x) {
          y = bottom;
          settled = false;
        }
      }
    }
    trays.push({ parent: parent.id, x, y, w, h });

    let left = x + PAD;
    states.forEach((state, index) => {
      const card = cards[index] as (typeof cards)[number];
      boxes[state.id] = { x: left, y: y + labelRoom, w: card.w, h: card.h };
      captions[state.id] = CAPTION;
      left += card.w + GAP;
    });
  }

  // Links into a side state drop from the screen they start on, run above the tray, and drop in.
  for (const tray of trays) {
    for (const state of screens.filter((screen) => screen.parent === tray.parent)) {
      const box = boxes[state.id] as Box;
      let row = 0;
      links.forEach((link, index) => {
        if (link.to !== state.id) return;
        const from = boxes[link.from];
        if (!from) return;
        if (!parentOf.has(link.from)) {
          const down = { x: from.x + from.w / 2, y: from.y + from.h };
          const x = box.x + box.w / 2;
          const bus = tray.y - 16;
          routes.set(index, {
            points: [down, { x: down.x, y: bus }, { x, y: bus }, { x, y: box.y }],
            label: { x, y: tray.y + 20 + 24 * row++ },
          });
        } else if (parentOf.get(link.from) === tray.parent && link.from !== state.id) {
          const start = { x: from.x + from.w, y: middle(from, CAPTION) };
          const end = { x: box.x, y: middle(box, CAPTION) };
          routes.set(index, { points: [start, end], label: { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - 14 } });
        }
      });
    }
  }
  return { boxes, ghosts, trays, routes, exits };
}

/**
 * An SVG path along the points with rounded corners; a slanted stretch becomes level, upright, level.
 * @example roundedPath([{ x: 0, y: 0 }, { x: 40, y: 0 }]) // → "M0,0L40,0"
 */
export function roundedPath(points: Point[], radius = 12): string {
  const square: Point[] = [];
  points.forEach((point, index) => {
    const last = points[index - 1];
    if (last && Math.abs(last.x - point.x) > 1 && Math.abs(last.y - point.y) > 1) {
      const x = (last.x + point.x) / 2;
      square.push({ x, y: last.y }, { x, y: point.y });
    }
    square.push(point);
  });
  const corners = square.filter((point, index) => {
    const a = square[index - 1];
    const b = square[index + 1];
    return !a || !b || !((Math.abs(a.x - point.x) <= 1 && Math.abs(b.x - point.x) <= 1) || (Math.abs(a.y - point.y) <= 1 && Math.abs(b.y - point.y) <= 1));
  });
  return corners
    .map((point, index) => {
      const a = corners[index - 1];
      const b = corners[index + 1];
      if (!a) return `M${point.x},${point.y}`;
      if (!b) return `L${point.x},${point.y}`;
      const before = Math.hypot(point.x - a.x, point.y - a.y);
      const after = Math.hypot(b.x - point.x, b.y - point.y);
      const r = Math.min(radius, before / 2, after / 2);
      const towards = (to: Point, length: number) => `${point.x + ((to.x - point.x) * r) / length},${point.y + ((to.y - point.y) * r) / length}`;
      return `L${towards(a, before)}Q${point.x},${point.y} ${towards(b, after)}`;
    })
    .join("");
}
