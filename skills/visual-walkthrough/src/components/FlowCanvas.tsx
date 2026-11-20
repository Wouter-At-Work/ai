import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";
import type { Screen, SessionInfo } from "../../shared/walkthrough";
import { imageUrl } from "../lib/api";
import { ICONS } from "../lib/dot-icons";
import { cardSize, ghostSize, layoutFlow, type Size } from "../lib/layout";
import { DotIcon } from "./DotIcon";

interface CardData extends Record<string, unknown> {
  screen: Screen;
  step: number;
  src: string;
  thumb: number;
  current: boolean;
  viewed: boolean;
  count: number;
}

type CardNode = Node<CardData, "screen">;

interface GhostData extends Record<string, unknown> {
  screen: Screen;
  step: number;
  src: string;
  thumb: number;
  current: boolean;
}

type GhostNode = Node<GhostData, "ghost">;
type FlowNode = CardNode | GhostNode;

function ScreenCard({ data }: NodeProps<CardNode>) {
  const { screen } = data;
  return (
    <div className={`flow-card${data.current ? " current" : ""}${data.viewed ? " viewed" : ""}`}>
      <Handle id="in" type="target" position={Position.Left} isConnectable={false} />
      <img src={data.src} alt="" draggable={false} style={{ height: data.thumb }} />
      <div className="flow-card-caption">
        <span className="step-number">{data.step}</span>
        <span className="flow-card-name">{screen.title}</span>
        {screen.state && <span className="tag">{screen.state}</span>}
        <span className="spacer" />
        {data.viewed && <DotIcon icon={ICONS.check} color="var(--accent-green)" label="Viewed" />}
        {data.count > 0 && (
          <span className="comment-count mine">
            <DotIcon icon={ICONS.comment} />
            {data.count}
          </span>
        )}
      </div>
      <Handle id="out" type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

/** Where a looping link ends: a faded stand-in for a screen that sits earlier in the flow. */
function GhostCard({ data }: NodeProps<GhostNode>) {
  return (
    <div className={`flow-card ghost${data.current ? " current" : ""}`} title={`Back to step ${data.step}: ${data.screen.title}`}>
      <Handle id="in" type="target" position={Position.Left} isConnectable={false} />
      <img src={data.src} alt="" draggable={false} style={{ height: data.thumb }} />
      <div className="flow-card-caption">
        <DotIcon icon={ICONS.loop} />
        <span className="step-number">{data.step}</span>
        <span className="flow-card-name">{data.screen.title}</span>
      </div>
    </div>
  );
}

const nodeTypes = { screen: ScreenCard, ghost: GhostCard };

interface FlowCanvasProps {
  session: SessionInfo;
  sizes: Record<string, Size>;
  currentId: string;
  viewed: Set<string>;
  counts: Record<string, number>;
  onOpen(screenId: string): void;
}

function Flow({ session, sizes, currentId, viewed, counts, onOpen }: FlowCanvasProps) {
  const flow = useReactFlow();
  const { positions, ghosts } = useMemo(
    () => layoutFlow(session.screens, session.links, sizes),
    [session, sizes],
  );
  const ghostOf = useMemo(() => new Map(ghosts.map((ghost) => [ghost.link, ghost])), [ghosts]);

  const cardData = (screen: Screen, index: number): CardData => ({
    screen,
    step: index + 1,
    src: imageUrl(session.id, index),
    thumb: cardSize(sizes[screen.id]).thumb,
    current: screen.id === currentId,
    viewed: viewed.has(screen.id),
    count: counts[screen.id] ?? 0,
  });

  const ghostData = (screenId: string): GhostData | null => {
    const index = session.screens.findIndex((screen) => screen.id === screenId);
    const screen = session.screens[index];
    return screen
      ? {
          screen,
          step: index + 1,
          src: imageUrl(session.id, index),
          thumb: ghostSize(sizes[screenId]).thumb,
          current: screenId === currentId,
        }
      : null;
  };

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([
    ...session.screens.map(
      (screen, index): CardNode => ({
        id: screen.id,
        type: "screen",
        position: positions[screen.id] ?? { x: 0, y: 0 },
        width: cardSize(sizes[screen.id]).w,
        height: cardSize(sizes[screen.id]).h,
        data: cardData(screen, index),
      }),
    ),
    ...ghosts.flatMap((ghost): GhostNode[] => {
      const data = ghostData(ghost.to);
      return data
        ? [
            {
              id: ghost.id,
              type: "ghost",
              position: positions[ghost.id] ?? { x: 0, y: 0 },
              width: ghostSize(sizes[ghost.to]).w,
              height: ghostSize(sizes[ghost.to]).h,
              data,
            },
          ]
        : [];
    }),
  ]);

  // Cards keep the position the user dragged them to; only what they show is refreshed.
  useEffect(() => {
    setNodes((current) =>
      current.map((node): FlowNode => {
        if (node.type === "ghost") {
          const data = ghostData(node.data.screen.id);
          return data ? { ...node, data } : node;
        }
        const index = session.screens.findIndex((screen) => screen.id === node.id);
        const screen = session.screens[index];
        return screen ? { ...node, data: cardData(screen, index) } : node;
      }),
    );
  }, [currentId, viewed, counts]);

  const edges = useMemo<Edge[]>(
    () =>
      session.links.map((link, index) => {
        const active = link.from === currentId || link.to === currentId;
        return {
          id: `${index}:${link.from}:${link.to}`,
          source: link.from,
          // A looping link ends in the ghost of its target, so every arrow runs left to right.
          target: ghostOf.get(index)?.id ?? link.to,
          sourceHandle: "out",
          targetHandle: "in",
          label: link.label,
          className: active ? "active" : undefined,
          zIndex: active ? 1 : 0,
          markerEnd: {
            type: MarkerType.Arrow,
            width: 14,
            height: 14,
            strokeWidth: 1,
            color: active ? "var(--text-secondary)" : "var(--text-tertiary)",
          },
          labelBgPadding: [7, 4],
          labelBgBorderRadius: 4,
        };
      }),
    [session.links, currentId, ghostOf],
  );

  // Stepping with the keyboard brings the current card into view; the first render shows the whole flow.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const node = flow.getNode(currentId);
    if (!node) return;
    const card = cardSize(sizes[currentId]);
    void flow.setCenter(node.position.x + card.w / 2, node.position.y + card.h / 2, {
      zoom: Math.max(flow.getZoom(), 0.85),
      duration: 380,
    });
  }, [currentId]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => onOpen(node.data.screen.id)}
      colorMode="system"
      fitView
      fitViewOptions={{ padding: 0.12, maxZoom: 1 }}
      minZoom={0.1}
      maxZoom={2.5}
      nodesConnectable={false}
      elementsSelectable={false}
      deleteKeyCode={null}
      disableKeyboardA11y
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="var(--dot)" />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  );
}

/**
 * The whole flow on an infinite canvas: one card per screen, one arrow per link, always in on the
 * left and out on the right. Click a card, or the ghost of one, to open that screen.
 */
export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <div className="flow-frame">
      <ReactFlowProvider>
        <Flow {...props} />
      </ReactFlowProvider>
    </div>
  );
}
