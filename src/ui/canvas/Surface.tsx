import { validAgent } from "./history";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ReactFlow,
  Background,
  BaseEdge,
  Handle,
  Position,
  MarkerType,
  getBezierPath,
  useReactFlow,
  useViewport,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from "@xyflow/react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Maximize,
  Minus,
  Plus,
} from "lucide-react";
import "@xyflow/react/dist/style.css";
import "./surface.css";
import { minFrameSize, move, projectLinks, resizeFrame } from "./operations";
import type { Point, Frame, SurfaceProps, Link, Draft } from "./types";
import type { AgentSpec } from "../../contracts";

// React Flow 13 interprets numeric padding in CSS pixels. Leave the
// lower edge clear of the floating toolbar and zoom controls.
export const canvasFit = {
  padding: { x: 36, top: 30, bottom: 112 },
  maxZoom: 1.22,
};

type Tile = Node<{
  agent?: AgentSpec;
  index: number;
  frame?: Frame;
  count?: string;
  menu: SurfaceProps["menu"];
  toggle: () => void;
  resize: (e: PointerEvent, frame: Frame) => void;
}>;
// Controlled drag updates replace the node objects. Supply the ports on
// each update so React Flow never has to hide edges pending DOM measurement.
function connectedTile(width: number, height: number, inset = 0) {
  // Matches the 14px handles in surface.css. Folded ports sit inside the frame.
  const radius = 7;
  const port = {
    width: radius * 2,
    height: radius * 2,
    y: height / 2 - radius,
  };
  const handles: Tile["handles"] = [
    { ...port, type: "target", position: Position.Left, x: inset - radius },
    {
      ...port,
      type: "source",
      position: Position.Right,
      x: width - inset - radius,
    },
  ];
  return { width, height, measured: { width, height }, handles };
}
const agentTile = connectedTile(208, 112);
const foldedTile = connectedTile(224, 80, 7);

type Wire = Edge<{
  links: Link[];
  insert: SurfaceProps["insert"];
  inspect: SurfaceProps["inspect"];
}>;
const client = (event: { clientX: number; clientY: number }) => ({
  x: event.clientX,
  y: event.clientY,
});
function TileView({
  id,
  data: { agent, index, frame, count, menu, toggle, resize },
}: NodeProps<Tile>) {
  const name = agent?.name || frame?.name || (frame ? "Frame" : "Untitled");
  const more = (
    <button
      className="nodrag ac-more"
      aria-label={"Commands for " + name}
      onClick={(e) => {
        e.stopPropagation();
        const box = e.currentTarget
          .closest(".react-flow__node")
          ?.getBoundingClientRect();
        menu(
          box
            ? {
                x: box.right - 300,
                y:
                  box.bottom + 300 < innerHeight
                    ? box.bottom + 12
                    : box.top - 296,
              }
            : client(e),
          [id],
        );
      }}
    >
      <Ellipsis />
    </button>
  );
  if (frame)
    return (
      <div className={"ac-frame" + (frame.collapsed ? " ac-folded" : "")}>
        <div className="ac-grab">
          <button
            className="nodrag"
            aria-label={(frame.collapsed ? "Expand " : "Collapse ") + name}
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
          >
            {frame.collapsed ? <ChevronRight /> : <ChevronDown />}
          </button>
          <strong>
            {name}
            {frame.collapsed ? " (" + frame.members.length + ")" : ""}
          </strong>
          {more}
        </div>
        {frame.collapsed ? (
          <>
            <small>{count}</small>
            <Handle
              type="target"
              position={Position.Left}
              isConnectable={false}
            />
            <Handle
              type="source"
              position={Position.Right}
              isConnectable={false}
            />
          </>
        ) : (
          <div
            className="nodrag nopan ac-resize"
            onPointerDown={(e) => resize(e, frame)}
          />
        )}
      </div>
    );
  if (!agent) return null;
  return (
    <div className="ac-card">
      <Handle
        type="target"
        position={Position.Left}
        title={"Input to " + name}
      />
      <div>
        <span className={"ac-robot tint-" + (index % 4)}>
          <Bot />
        </span>
        <strong>{name}</strong>
        {more}
      </div>
      <small className="ac-caption">
        <span>{agent.objective || agent.role || "Add objective"}</span>
        {" · "}
        {agent.budget < 0
          ? "—"
          : agent.budget >= 1000 && agent.budget % 100 === 0
            ? agent.budget / 1000 + "k"
            : agent.budget.toLocaleString()}{" "}
        tokens
      </small>
      <Handle
        type="source"
        position={Position.Right}
        title={"Output from " + name}
      />
    </div>
  );
}
function Cable({ data, selected, markerEnd, ...params }: EdgeProps<Wire>) {
  const [path, x, y] = getBezierPath(params);
  if (!data) return null;
  const { links, insert, inspect } = data;
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={28}
        style={{
          stroke: selected ? "var(--ac-green)" : "var(--ac-wire)",
          strokeWidth: selected ? 2.6 : 1.9,
        }}
      />
      {links.length === 1 ? (
        <g
          transform={`translate(${x} ${y})`}
          className={"ac-insert" + (selected ? " active" : "")}
          onClick={(e) => {
            e.stopPropagation();
            insert(links[0]);
          }}
        >
          <g className="ac-insert-tip" pointerEvents="none">
            <rect
              x="-85"
              y="-100"
              width="170"
              height="35"
              rx="7"
              fill="var(--ac-bg)"
              stroke="var(--ac-line)"
            />
            <text textAnchor="middle" y="-78">
              Insert agent on cable
            </text>
          </g>
          <circle r={14} />
          <path d="M-5 0H5M0 -5V5" />
        </g>
      ) : (
        <g
          transform={`translate(${x} ${y})`}
          className="ac-bundle"
          onClick={(e) => {
            e.stopPropagation();
            inspect(links[0]);
          }}
        >
          <title>{links.length} handoffs</title>
          <circle r={13} />
          <text textAnchor="middle" dy="0.35em">
            {links.length}
          </text>
        </g>
      )}
    </>
  );
}
const nodeTypes = { tile: TileView },
  edgeTypes = { wire: Cable };
function Zoom() {
  const { zoom } = useViewport();
  const flow = useReactFlow();
  return (
    <div className="ac-zoom">
      <button aria-label="Zoom out" onClick={() => flow.zoomOut()}>
        <Minus />
      </button>
      <button
        aria-label={Math.round(zoom * 100) + "% · Reset zoom"}
        onClick={() => flow.zoomTo(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button aria-label="Zoom in" onClick={() => flow.zoomIn()}>
        <Plus />
      </button>
      <button aria-label="Fit view" onClick={() => flow.fitView(canvasFit)}>
        <Maximize />
      </button>
    </div>
  );
}
function foldCount(id: string, wires: ReturnType<typeof projectLinks>) {
  const count = (side: keyof Link) =>
    wires.reduce((sum, w) => sum + (w[side] === id ? w.links.length : 0), 0);
  const incoming = count("target"),
    outgoing = count("source");
  return (
    [incoming && incoming + " incoming", outgoing && outgoing + " outgoing"]
      .filter(Boolean)
      .join(" · ") +
    (incoming + outgoing === 1
      ? " handoff"
      : incoming + outgoing
        ? " handoffs"
        : "No external handoffs")
  );
}
type Rect = Point & { width: number; height: number };
function rectangle(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export default function Surface(props: SurfaceProps) {
  const {
    d,
    selected,
    cable,
    tool,
    setTool,
    select,
    inspect,
    menu,
    add,
    commit,
    connect,
    insert,
    viewport,
    onViewport,
    panel,
  } = props;
  const flow = useReactFlow<Tile, Wire>();
  const surface = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Draft | null>(null);
  const [offer, setOffer] = useState<{
    source: string;
    point: Point;
    anchor: Point;
  } | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const cancelled = useRef(false);
  const draft = preview ?? d;
  const wires = projectLinks(draft);
  const from =
    tool === "connect" && selected.length === 1 && d.positions[selected[0]]
      ? selected[0]
      : null;
  const focused = selected.length === 1 ? selected[0] : null;
  const focusedFrame = d.frames.find((f) => f.id === focused && !f.collapsed);

  useEffect(() => {
    function cancel(e: KeyboardEvent) {
      if (e.key === "Escape") {
        cancelled.current = true;
        surface.current?.classList.add("ac-cancelled");
        setOffer(null);
        setRect(null);
        setPreview(null);
      }
    }
    document.addEventListener("keydown", cancel, true);
    return () => document.removeEventListener("keydown", cancel, true);
  }, []);
  useEffect(() => {
    const root = surface.current;
    if (!root) return;
    let width = root.clientWidth,
      height = root.clientHeight;
    const resize = new ResizeObserver(() => {
      if (width === root.clientWidth && height === root.clientHeight) return;
      width = root.clientWidth;
      height = root.clientHeight;
      if (flow.getNodes().length) void flow.fitView(canvasFit);
    });
    resize.observe(root);
    return () => resize.disconnect();
  }, [flow]);
  useEffect(() => {
    if (!focused || !panel) return;
    const handle = requestAnimationFrame(() => {
      const node = flow.getNode(focused),
        root = surface.current;
      if (!node || !root) return;
      const { x, y, zoom } = flow.getViewport();
      const left = x + node.position.x * zoom,
        top = y + node.position.y * zoom;
      const width = (node.width ?? 208) * zoom,
        height = (node.height ?? 112) * zoom;
      if (focusedFrame) {
        // Membership can expand the selected frame after its inspector opens.
        // Fit committed geometry only, never the in-progress resize preview.
        if (
          left < 12 ||
          top < 12 ||
          left + width > root.clientWidth - 12 ||
          top + height > root.clientHeight - canvasFit.padding.bottom
        )
          void flow.fitView({
            ...canvasFit,
            nodes: [{ id: focused }],
            maxZoom: zoom,
          });
        return;
      }
      if (
        left < 12 ||
        top < 12 ||
        left + width > root.clientWidth - 12 ||
        top + height > root.clientHeight - 68
      )
        void flow.setCenter(
          node.position.x + width / (2 * zoom),
          node.position.y + height / (2 * zoom),
          { zoom },
        );
    });
    return () => cancelAnimationFrame(handle);
  }, [flow, focused, panel, focusedFrame]);

  function resize(e: PointerEvent, f: Frame) {
    if (!e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    const start = client(e),
      zoom = flow.getZoom(),
      el = e.currentTarget;
    let aborted = false;
    function cancelResize(e: KeyboardEvent) {
      if (e.key === "Escape") aborted = true;
    }
    window.addEventListener("keydown", cancelResize);
    el.setPointerCapture(e.pointerId);
    function changed(evt: globalThis.PointerEvent) {
      return resizeFrame(
        d,
        f,
        f.width + (evt.clientX - start.x) / zoom,
        f.height + (evt.clientY - start.y) / zoom,
      );
    }
    function drag(evt: globalThis.PointerEvent) {
      if (!aborted && evt.pointerId === e.pointerId) setPreview(changed(evt));
    }
    function end(evt: globalThis.PointerEvent) {
      if (evt.pointerId !== e.pointerId) return;
      window.removeEventListener("pointermove", drag);
      window.removeEventListener("keydown", cancelResize);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setPreview(null);
      if (!aborted && evt.type === "pointerup") commit(changed(evt));
    }
    window.addEventListener("pointermove", drag);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  const nodes: Tile[] = [];
  const hidden = new Set<string>();
  for (const frame of draft.frames) {
    const { collapsed, id, x, y, width, height, members } = frame;
    if (collapsed) members.forEach((key) => hidden.add(key));
    nodes.push({
      id,
      type: "tile",
      className: "nokey",
      ariaLabel: frame.name + " frame",
      selected: selected.includes(id),
      position: collapsed
        ? { x: x + width / 2 - 112, y: y + height / 2 - 26 }
        : { x, y },
      ...(collapsed ? foldedTile : { width, height }),
      connectable: false,
      dragHandle: collapsed ? undefined : ".ac-grab",
      zIndex: collapsed ? 1 : -1,
      data: {
        frame,
        index: 0,
        count: foldCount(id, wires),
        menu,
        resize,
        toggle: () => {
          select([], false);
          commit({
            ...d,
            frames: d.frames.map((f) =>
              f.id === id ? { ...f, collapsed: !collapsed } : f,
            ),
          });
        },
      },
    });
  }
  draft.spec.agents.forEach((agent, index) => {
    const { id } = agent;
    if (hidden.has(id)) return;
    nodes.push({
      id,
      type: "tile",
      className: "nokey",
      position: draft.positions[id],
      ...agentTile,
      selected: selected.includes(id),
      ariaLabel: agent.name || "Untitled agent",
      data: { agent, index, menu, resize, toggle: () => {} },
    });
  });
  const edges: Wire[] = wires.map(({ source, target, links }) => {
    const active = links.some(
      (l) => l.source === cable?.source && l.target === cable.target,
    );
    return {
      source,
      target,
      id: source + "→" + target,
      type: "wire",
      selected: active,
      ariaLabel: links
        .map((l) =>
          [l.source, l.target]
            .map(
              (id) =>
                draft.spec.agents.find((a) => a.id === id)?.name || "Untitled",
            )
            .join(" to "),
        )
        .join(", "),
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: active ? "var(--ac-green)" : "var(--ac-wire)",
        width: 10,
        height: 10,
      },
      data: { links, insert, inspect },
    };
  });
  function choose(id: string, shift: boolean) {
    if (tool === "connect") {
      if (!d.positions[id]) return;
      if (!from) select([id], false);
      else {
        setTool("select");
        connect({ source: from, target: id });
      }
    } else if (!shift) select([id], true);
  }
  const start = useRef<Point | null>(null);
  const local = (e: PointerEvent) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
  };

  return (
    <div
      className="ac-surface"
      ref={surface}
      onPointerDownCapture={(e) => {
        cancelled.current = false;
        surface.current?.classList.remove("ac-cancelled");
        if (!(e.target as Element).closest(".ac-offer")) setOffer(null);
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).matches(".react-flow__pane"))
          add(undefined, flow.screenToFlowPosition(client(e)));
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/atlas-agent"))
          e.preventDefault();
      }}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData("application/atlas-agent");
        if (!raw) return;
        e.preventDefault();
        try {
          const agent = JSON.parse(raw);
          if (raw !== "{}" && !validAgent(agent)) throw Error();
          if (
            Object.keys(agent).length &&
            (!["name", "role", "instructions", "objective", "model"].every(
              (key) => typeof agent[key] === "string",
            ) ||
              !Number.isFinite(agent.budget))
          )
            throw Error("Invalid preset");
          add(
            agent.name ? agent : undefined,
            flow.screenToFlowPosition(client(e)),
          );
        } catch {
          props.report("Could not place this agent.");
        }
      }}
      onKeyDownCapture={(e) => {
        if (
          (e.key !== "Enter" && e.key !== " ") ||
          !(e.target instanceof Element)
        )
          return;
        if (e.target.matches(".react-flow__node,.react-flow__edge")) {
          e.preventDefault();
          e.stopPropagation();
          const id = e.target.getAttribute("data-id");
          const link = edges.find((w) => w.id === id)?.data?.links[0];
          if (link) inspect(link);
          else if (id && e.shiftKey)
            select(
              selected.includes(id)
                ? selected.filter((i) => i !== id)
                : [...selected, id],
              false,
            );
          else if (id) choose(id, false);
        }
      }}
    >
      <ReactFlow<Tile, Wire>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={viewport}
        fitView={!viewport && !!nodes.length}
        fitViewOptions={canvasFit}
        onMoveEnd={(_, v) => onViewport(v)}
        minZoom={0.12}
        maxZoom={2.5}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        multiSelectionKeyCode="Shift"
        selectionKeyCode="Shift"
        elevateNodesOnSelect={false}
        nodeDragThreshold={4}
        connectOnClick={false}
        proOptions={{ hideAttribution: true }}
        onPaneClick={() => {
          select([], false);
          setTool("select");
        }}
        onNodeClick={(e, n) => choose(n.id, e.shiftKey)}
        onEdgeClick={(_, edge) => {
          if (edge.data) inspect(edge.data.links[0]);
        }}
        onNodesChange={(changes) => {
          const chosen = changes.getByType("select");
          if (chosen.length && tool === "select") {
            const next = new Set(selected);
            chosen.forEach((c) => {
              if (c.selected) next.add(c.id);
              else next.delete(c.id);
            });
            select([...next], false);
          }
          const positions = changes.getByType("position");
          const first = positions[0];
          if (
            !first?.position ||
            (first.dragging !== undefined && cancelled.current)
          )
            return;
          const frame = d.frames.find((f) => f.id === first.id);
          const base = frame?.collapsed
            ? {
                x: frame.x + frame.width / 2 - 112,
                y: frame.y + frame.height / 2 - 26,
              }
            : (frame ?? d.positions[first.id]);
          if (!base) return;
          const next = move(
            d,
            { x: first.position.x - base.x, y: first.position.y - base.y },
            positions.map((c) => c.id),
          );
          if (first.dragging) setPreview(next);
          else {
            setPreview(null);
            commit(next);
          }
        }}
        onConnectStart={() => {
          cancelled.current = false;
        }}
        onConnect={(link) => {
          if (!cancelled.current)
            connect({ source: link.source, target: link.target });
        }}
        onConnectEnd={(e, state) => {
          if (
            !cancelled.current &&
            state.fromNode &&
            state.toNode?.id === state.fromNode.id
          )
            return props.report("An agent cannot connect to itself.");
          if (
            cancelled.current ||
            state.toHandle ||
            state.fromHandle?.type !== "source" ||
            !state.fromNode ||
            !(e.target instanceof Element) ||
            !e.target.matches(".react-flow__pane")
          )
            return;
          const point = flow.screenToFlowPosition(
            client("changedTouches" in e ? e.changedTouches[0] : e),
          );
          const bounds = surface.current!.getBoundingClientRect();
          const screen = flow.flowToScreenPosition(point);
          setOffer({
            point,
            source: state.fromNode.id,
            anchor: {
              x: Math.max(
                6,
                Math.min(screen.x - bounds.left, bounds.width - 200),
              ),
              y: Math.max(
                6,
                Math.min(screen.y - bounds.top, bounds.height - 110),
              ),
            },
          });
        }}
      >
        <Background gap={21} size={1.55} color="var(--ac-dot)" />
      </ReactFlow>
      {!nodes.length && tool === "select" && (
        <div className="ac-empty">
          Double-click anywhere to add an agent
          <small>
            or press <kbd>/</kbd> for commands
          </small>
        </div>
      )}
      {tool === "connect" && (
        <div className="ac-guidance">
          {from ? "Choose a destination agent" : "Choose a source agent"}
        </div>
      )}
      {tool === "frame" && (
        <div
          className="ac-draw"
          onPointerDown={(e) => {
            cancelled.current = false;
            start.current = local(e);
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (start.current && !cancelled.current)
              setRect(rectangle(start.current, local(e)));
          }}
          onPointerUp={(e) => {
            if (!start.current || cancelled.current) return;
            const bounds = e.currentTarget.getBoundingClientRect();
            const first = flow.screenToFlowPosition({
              x: bounds.left + start.current.x,
              y: bounds.top + start.current.y,
            });
            const last = flow.screenToFlowPosition(client(e));
            const area = rectangle(first, last);
            start.current = null;
            setRect(null);
            setTool("select");
            props.frame({
              ...area,
              width: Math.max(minFrameSize.width, area.width),
              height: Math.max(minFrameSize.height, area.height),
            });
          }}
        >
          {rect && (
            <div
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.width,
                height: rect.height,
              }}
            />
          )}
        </div>
      )}
      {offer && (
        <button
          autoFocus
          className="ac-offer"
          style={{
            left: offer.anchor.x,
            top: offer.anchor.y,
          }}
          onClick={() => {
            setOffer(null);
            add(undefined, offer.point, offer.source);
          }}
        >
          <Plus />
          Add connected agent
        </button>
      )}
      <Zoom />
    </div>
  );
}
