import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Decision, Link, Screen } from "../../shared/walkthrough";
import { imageUrl, type View } from "../lib/api";
import { ICONS } from "../lib/dot-icons";
import { CAPTION, cardSize, ghostSize, layoutFlow, roundedPath, type Box, type Point, type Route, type Size } from "../lib/layout";
import { Markdown } from "../lib/markdown";
import { DotIcon } from "./DotIcon";

interface CardData extends Record<string, unknown> {
  screen: Screen;
  step: number;
  src: string;
  thumb: number;
  phone: boolean;
  current: boolean;
  viewed: boolean;
  count: number;
  /** The side states folded under this screen, and how many comments they have. */
  states: { total: number; comments: number; unfolded: boolean } | null;
  /** Where a side state leads outside its tray. */
  exits: { label?: string; title: string; error: boolean }[];
  onFold(): void;
}

interface GhostData extends Record<string, unknown> {
  title: string;
  /** Null when the link returns to a decision, which has no screenshot. */
  screen: { id: string; step: number; src: string; thumb: number; current: boolean } | null;
}

type CardNode = Node<CardData, "screen">;
type GhostNode = Node<GhostData, "ghost">;
type DecisionNode = Node<{ decision: Decision }, "decision">;
type TrayNode = Node<{ title: string; onFold(): void }, "tray">;
type IntroNode = Node<{ text: string }, "intro">;
type FlowNode = CardNode | GhostNode | DecisionNode | TrayNode | IntroNode;
type RouteEdge = Edge<{ route: Route; moved: boolean; error: boolean; active: boolean; faded: boolean; inTray: boolean }, "route">;

/** The invisible points links attach to, at the middle of the screenshot. */
function Ends({ top }: { top?: number }) {
  return (
    <>
      <Handle id="in" type="target" position={Position.Left} isConnectable={false} style={{ top }} />
      <Handle id="out" type="source" position={Position.Right} isConnectable={false} style={{ top }} />
    </>
  );
}

function ScreenCard({ data }: NodeProps<CardNode>) {
  const { screen, states } = data;
  return (
    <div className={`flow-card${data.current ? " current" : ""}${data.viewed ? " viewed" : ""}`}>
      <Ends top={CAPTION + data.thumb / 2} />
      <div className="flow-card-caption">
        <span className="flow-card-text">
          <span className="flow-card-name" title={screen.title}>
            {screen.title}
          </span>
          <span className="flow-card-state">
            {data.step}
            {screen.state && ` · ${screen.state}`}
          </span>
        </span>
        {data.viewed && <DotIcon icon={ICONS.check} color="var(--accent-green)" label="Viewed" />}
        {data.count > 0 && (
          <span className="comment-count mine">
            <DotIcon icon={ICONS.comment} />
            {data.count}
          </span>
        )}
      </div>
      <img src={data.src} alt="" draggable={false} className={data.phone ? "phone" : undefined} style={{ height: data.thumb }} />
      {states && (
        <button
          type="button"
          className="flow-states nodrag"
          aria-expanded={states.unfolded}
          onClick={(event) => {
            event.stopPropagation();
            data.onFold();
          }}
        >
          <span aria-hidden="true">{states.unfolded ? "−" : "+"}</span>
          {states.total} state{states.total === 1 ? "" : "s"}
          {states.comments > 0 && (
            <span className="comment-count mine">
              <DotIcon icon={ICONS.comment} />
              {states.comments}
            </span>
          )}
        </button>
      )}
      {data.exits.map((exit, index) => (
        <span key={index} className={`flow-exit${exit.error ? " error" : ""}`} title={`${exit.label ?? "Goes"} → ${exit.title}`}>
          {exit.label && `${exit.label} `}→ {exit.title}
        </span>
      ))}
    </div>
  );
}

/** Where a looping link ends: a faded stand-in for a screen or decision that sits earlier in the flow. */
function GhostCard({ data }: NodeProps<GhostNode>) {
  const { screen, title } = data;
  return (
    <div className={`flow-ghost${screen?.current ? " current" : ""}`} title={`Back to ${screen ? `step ${screen.step}: ` : ""}${title}`}>
      <Ends />
      {screen && <img src={screen.src} alt="" draggable={false} style={{ height: screen.thumb }} />}
      <div className="flow-ghost-caption">
        <DotIcon icon={ICONS.loop} />
        {screen && <span className="step-number">{screen.step}</span>}
        <span className="flow-card-name">{title}</span>
      </div>
    </div>
  );
}

function DecisionCard({ data }: NodeProps<DecisionNode>) {
  return (
    <div className="flow-decision">
      <Ends />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M9,1 L91,1 L99,50 L91,99 L9,99 L1,50 Z" vectorEffect="non-scaling-stroke" />
      </svg>
      <span>{data.decision.title}</span>
    </div>
  );
}

function TrayCard({ data }: NodeProps<TrayNode>) {
  return (
    <div className="flow-tray">
      <button type="button" className="link-button nodrag" onClick={data.onFold} aria-label={`Fold the states of ${data.title}`}>
        Fold
      </button>
    </div>
  );
}

/** What this walkthrough is, in the agent's words, before the first screen. */
function IntroCard({ data }: NodeProps<IntroNode>) {
  return (
    <div className="flow-intro">
      <Markdown text={data.text} />
    </div>
  );
}

function ZoomControls() {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  return (
    <div className="flow-zoom">
      <button type="button" onClick={() => void flow.zoomOut({ duration: 160 })} aria-label="Zoom out" title="Zoom out (-)">
        −
      </button>
      <button type="button" className="flow-zoom-value" onClick={() => void flow.zoomTo(1, { duration: duration() })} title="Zoom to 100% (1)">
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" onClick={() => void flow.zoomIn({ duration: 160 })} aria-label="Zoom in" title="Zoom in (+)">
        +
      </button>
      <button type="button" onClick={() => void flow.fitView({ padding: 0.08, maxZoom: 1, duration: duration() })} title="Show the whole flow (0)">
        Fit
      </button>
    </div>
  );
}

function RoutedEdge({ id, sourceX, sourceY, targetX, targetY, markerEnd, label, data }: EdgeProps<RouteEdge>) {
  if (!data) return null;
  // The layout routes around the cards. Once either end is dragged, the link runs straight between them.
  const points: Point[] = data.moved ? [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }] : data.route.points;
  const at = data.moved ? { x: (sourceX + targetX) / 2, y: (sourceY + targetY) / 2 } : data.route.label;
  return (
    <>
      <BaseEdge id={id} path={roundedPath(points)} markerEnd={markerEnd} />
      {label && (
        <EdgeLabelRenderer>
          <span
            className={`flow-label${data.active ? " active" : ""}${data.error ? " error" : ""}${data.inTray ? " in-tray" : ""}${data.faded ? " faded" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
          >
            {label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const nodeTypes = { screen: ScreenCard, ghost: GhostCard, decision: DecisionCard, tray: TrayCard, intro: IntroCard };
const edgeTypes = { route: RoutedEdge };

const duration = () => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 380);

/** Below this zoom the screenshots say nothing, so a larger flow opens on its first screens instead. */
const READABLE = 0.6;
const INTRO = { width: 240, gap: 72, height: 360 };

interface FlowCanvasProps {
  session: View;
  sizes: Record<string, Size>;
  currentId: string;
  /** False until the user picked a screen: nothing is marked as current. */
  focused: boolean;
  /** False while a screen is open over the canvas. */
  active: boolean;
  viewed: Set<string>;
  counts: Record<string, number>;
  onOpen(screenId: string): void;
}

function Flow({ session, sizes, currentId, focused, active, viewed, counts, onOpen }: FlowCanvasProps) {
  const flow = useReactFlow<FlowNode, RouteEdge>();
  const frame = useRef<HTMLDivElement>(null);
  const parentOf = (id: string) => session.screens.find((screen) => screen.id === id)?.parent;
  const [unfolded, setUnfolded] = useState(new Set<string>());
  const [moved, setMoved] = useState<Record<string, Point>>({});
  /** The card under the pointer; its links stand out and the rest fade. */
  const [hovered, setHovered] = useState<string | null>(null);

  const layout = useMemo(() => layoutFlow(session, sizes, unfolded), [session, sizes, unfolded]);

  /** What the camera should show once the layout has it: a screen, or a screen with its states. */
  const target = useRef<{ id: string; tray?: boolean } | null>(null);

  const fold = useCallback((id: string) => {
    target.current = { id, tray: true };
    setUnfolded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const place = (id: string): Box => {
    const box = layout.boxes[id] ?? { x: 0, y: 0, w: 0, h: 0 };
    const by = moved[id];
    return by ? { ...box, x: box.x + by.x, y: box.y + by.y } : box;
  };

  const placed = (id: string) => {
    const { x, y, w, h } = place(id);
    return { id, position: { x, y }, width: w, height: h };
  };

  const titleOf = (id: string) =>
    session.screens.find((screen) => screen.id === id)?.title ??
    session.decisions?.find((decision) => decision.id === id)?.title ??
    id;

  const wanted = useMemo<FlowNode[]>(() => {
    const trays = layout.trays.map(
      (tray): TrayNode => ({
        id: `tray:${tray.parent}`,
        type: "tray",
        position: { x: tray.x, y: tray.y },
        width: tray.w,
        height: tray.h,
        zIndex: -1,
        draggable: false,
        data: { title: titleOf(tray.parent), onFold: () => fold(tray.parent) },
      }),
    );
    const cards = session.screens.flatMap((screen, index): CardNode[] => {
      if (!layout.boxes[screen.id]) return [];
      const states = session.screens.filter((other) => other.parent === screen.id);
      return [
        {
          ...placed(screen.id),
          type: "screen",
          draggable: !screen.parent,
          data: {
            screen,
            step: index + 1,
            src: imageUrl(session, index),
            thumb: cardSize(sizes[screen.id]).thumb,
            phone: cardSize(sizes[screen.id]).w === 200,
            current: focused && screen.id === currentId,
            viewed: viewed.has(screen.id),
            count: counts[screen.id] ?? 0,
            states:
              states.length > 0
                ? {
                    total: states.length,
                    comments: states.reduce((sum, state) => sum + (counts[state.id] ?? 0), 0),
                    unfolded: unfolded.has(screen.id),
                  }
                : null,
            exits: (layout.exits.get(screen.id) ?? []).map((link) => ({
              label: link.label,
              title: titleOf(link.to),
              error: link.tone === "error",
            })),
            onFold: () => fold(screen.id),
          },
        },
      ];
    });
    const decisions = (session.decisions ?? []).map(
      (decision): DecisionNode => ({ ...placed(decision.id), type: "decision", data: { decision } }),
    );
    const ghosts = layout.ghosts.map((ghost): GhostNode => {
      const index = session.screens.findIndex((screen) => screen.id === ghost.to);
      const screen = session.screens[index];
      return {
        ...placed(ghost.id),
        type: "ghost",
        data: {
          title: titleOf(ghost.to),
          screen: screen
            ? {
                id: screen.id,
                step: index + 1,
                src: imageUrl(session, index),
                thumb: ghostSize(sizes[screen.id]).thumb,
                current: focused && screen.id === currentId,
              }
            : null,
        },
      };
    });
    const first = layout.boxes[session.screens[0]?.id ?? ""];
    const intro: IntroNode[] =
      session.description && first
        ? [
            {
              id: "intro:text",
              type: "intro",
              position: { x: first.x - INTRO.width - INTRO.gap, y: first.y + CAPTION + (first.h - CAPTION - INTRO.height) / 2 },
              width: INTRO.width,
              height: INTRO.height,
              draggable: false,
              data: { text: session.description },
            },
          ]
        : [];
    return [...trays, ...intro, ...cards, ...decisions, ...ghosts];
  }, [layout, session, sizes, moved, currentId, focused, viewed, counts, fold]);

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(wanted);
  useEffect(() => setNodes(wanted), [wanted]);

  const edges = useMemo<RouteEdge[]>(() => {
    const ghostOf = new Map(layout.ghosts.map((ghost) => [ghost.link, ghost.id]));
    return session.links.flatMap((link: Link, index): RouteEdge[] => {
      const route = layout.routes.get(index);
      if (!route) return [];
      const end = ghostOf.get(index) ?? link.to;
      const lit = hovered ?? (focused ? currentId : null);
      const active = lit !== null && (link.from === lit || link.to === lit);
      const faded = hovered !== null && !active;
      const error = link.tone === "error";
      return [
        {
          id: `${index}:${link.from}:${link.to}`,
          type: "route",
          source: link.from,
          target: end,
          sourceHandle: "out",
          targetHandle: "in",
          label: link.label,
          className: [active && "active", error && "error", faded && "faded"].filter(Boolean).join(" "),
          data: { route, moved: Boolean(moved[link.from] || moved[end]), error, active, faded, inTray: Boolean(parentOf(link.to)) },
          markerEnd: {
            type: MarkerType.Arrow,
            width: 14,
            height: 14,
            strokeWidth: 1,
            color: error ? "var(--accent-red)" : active ? "var(--text-secondary)" : "var(--text-tertiary)",
          },
        },
      ];
    });
  }, [session.links, layout, currentId, focused, hovered, moved]);

  /** Opens a small flow whole, and a large one readable on its first screens. */
  function start() {
    const rect = frame.current?.getBoundingClientRect();
    const all = Object.values(layout.boxes);
    const first = place(currentId);
    if (!rect || all.length === 0) return;
    const intro = session.description ? INTRO.width + INTRO.gap : 0;
    const left = Math.min(...all.map((box) => box.x)) - intro;
    const top = Math.min(...all.map((box) => box.y));
    const width = Math.max(...all.map((box) => box.x + box.w)) - left;
    const height = Math.max(...all.map((box) => box.y + box.h)) - top;
    if (Math.min(rect.width / (width * 1.15), rect.height / (height * 1.15)) >= READABLE) {
      return void flow.fitView({ padding: 0.08, maxZoom: 1 });
    }
    const zoom = Math.min(1, Math.max(READABLE, (rect.height * 0.66) / first.h));
    // Without an introduction before it, the first card starts clear of the minimap.
    const x = intro ? 40 - (first.x - intro) * zoom : 210 - first.x * zoom;
    void flow.setViewport({ x, y: rect.height / 2 - (first.y + first.h / 2) * zoom, zoom });
  }

  // Stepping with the keyboard brings the current card into view, unfolding its tray if needed.
  // Opening a card leaves the camera alone, so closing it again changes nothing.
  const last = useRef(currentId);
  useEffect(() => {
    if (last.current === currentId) return;
    last.current = currentId;
    target.current = { id: currentId };
    const parent = parentOf(currentId);
    if (parent && !unfolded.has(parent)) setUnfolded((current) => new Set(current).add(parent));
  }, [currentId]);

  useEffect(() => {
    const goal = target.current;
    if (!goal || !layout.boxes[goal.id]) return;
    target.current = null;
    const card = place(goal.id);
    const tray = goal.tray ? layout.trays.find((other) => other.parent === goal.id) : undefined;
    if (tray) {
      const x = Math.min(card.x, tray.x);
      const right = Math.max(card.x + card.w, tray.x + tray.w);
      void flow.fitBounds({ x, y: card.y, width: right - x, height: tray.y + tray.h - card.y }, { padding: 0.06, duration: duration() });
      return;
    }
    void flow.setCenter(card.x + card.w / 2, card.y + card.h / 2, {
      zoom: Math.min(1, Math.max(flow.getZoom(), 0.85)),
      duration: duration(),
    });
  }, [currentId, layout]);

  useEffect(() => {
    if (!active) return;
    function key(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement).closest("input, textarea, dialog")) return;
      if (event.key === "0") void flow.fitView({ padding: 0.08, maxZoom: 1, duration: duration() });
      else if (event.key === "1") void flow.zoomTo(1, { duration: duration() });
      else if (event.key === "+" || event.key === "=") void flow.zoomIn({ duration: duration() / 2 });
      else if (event.key === "-") void flow.zoomOut({ duration: duration() / 2 });
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [flow, active]);

  const open = (id: string) => {
    last.current = id;
    onOpen(id);
  };

  return (
    <div className="flow-frame" ref={frame}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => {
          if (node.type === "screen") open(node.id);
          if (node.type === "ghost" && node.data.screen) onOpen(node.data.screen.id);
        }}
        onNodeDragStop={(_, node) => {
          const box = layout.boxes[node.id];
          if (box) setMoved((current) => ({ ...current, [node.id]: { x: node.position.x - box.x, y: node.position.y - box.y } }));
        }}
        onInit={start}
        onNodeMouseEnter={(_, node) => (node.type === "screen" || node.type === "decision") && setHovered(node.id)}
        onNodeMouseLeave={() => setHovered(null)}
        colorMode="system"
        minZoom={0.1}
        maxZoom={2.5}
        panOnScroll
        nodeDragThreshold={4}
        nodesConnectable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        disableKeyboardA11y
      >
        {session.screens.length > 5 && (
          <MiniMap
            position="bottom-left"
            style={{ width: 150, height: 92 }}
            pannable
            zoomable
            nodeBorderRadius={24}
            nodeColor={(node) =>
              node.type === "tray" || node.type === "intro" ? "transparent" : focused && node.id === currentId ? "var(--focus)" : "var(--border-default)"
            }
          />
        )}
        <ZoomControls />
      </ReactFlow>
    </div>
  );
}

/**
 * The whole flow on an infinite canvas: the main path left to right, with a card per screen, the
 * decisions between them, and each screen's side states folded under it. Click a card, or the
 * ghost of one, to open that screen.
 */
export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <Flow {...props} />
    </ReactFlowProvider>
  );
}
