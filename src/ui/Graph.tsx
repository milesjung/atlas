"use client";
import { useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { Workflow, Activity } from "../contracts";
import "./graph.css";

export function projectWorkflow(
  run: Workflow,
  cursor: number | null,
  filter: string,
  collapsed: ReadonlySet<string>,
) {
  const events = run.events.slice(0, cursor ?? run.events.length);
  const labels = new Map<string, string>();
  const hidden = new Set<string>();
  // A join stays reachable while any expanded upstream path reaches it.
  function visible(id: string): boolean {
    if (hidden.has(id)) return false;
    const deps = run.spec.agents.find((a) => a.id === id)?.depends;
    if (
      !deps?.length ||
      deps.some((dep) => !collapsed.has(dep) && visible(dep))
    )
      return true;
    hidden.add(id);
    return false;
  }
  const nodes: Node[] = [],
    edges: Edge[] = [];
  const records = new Map<string, Activity[]>();
  const depths = new Map<string, number>(),
    rows = new Map<number, number>();
  function add(
    id: string,
    label: string,
    depth: number,
    activity: Activity[],
    meta: string,
  ) {
    const n = rows.get(depth) || 0;
    rows.set(depth, n + 1);
    records.set(id, activity);
    labels.set(id, label);
    nodes.push({
      id,
      ariaLabel: label + ", " + meta,
      position: { x: n * 215, y: depth * 128 },
      data: {
        label: (
          <>
            <b>{label}</b>
            <div style={{ color: "var(--muted)", fontSize: 11 }}>{meta}</div>
          </>
        ),
      },
      style: {
        background: "var(--bg)",
        color: "var(--text)",
        border: "1px solid var(--line)",
        borderRadius: 10,
        width: 184,
        overflowWrap: "anywhere",
      },
    });
  }
  function connect(source: string, target: string, label: string) {
    const id = source + "→" + target;
    if (edges.some((e) => e.id === id)) return;
    edges.push({
      source,
      target,
      id,
      label,
      markerEnd: { type: MarkerType.ArrowClosed },
      labelStyle: { fill: "var(--muted)" },
      labelBgStyle: { fill: "var(--bg)" },
      type: "smoothstep",
    });
  }
  add(
    "root",
    "Objective",
    0,
    events.filter((e) => !e.agent),
    events.filter((e) => !e.agent).at(-1)?.kind || "Created",
  );
  function depth(id: string): number {
    if (depths.has(id)) return depths.get(id)!;
    depths.set(id, 1);
    const a = run.spec.agents.find((row) => row.id === id);
    const d = 1 + Math.max(0, ...(a?.depends || []).map(depth));
    depths.set(id, d);
    return d;
  }
  for (const a of run.spec.agents) {
    if (!visible(a.id)) continue;
    const items = events.filter((e) => e.agent === a.id);
    const id = "a:" + a.id,
      d = depth(a.id);
    const folded = collapsed.has(a.id);
    add(
      id,
      a.name,
      d,
      items,
      (items.at(-1)?.kind || "Pending") + (folded ? " · Collapsed" : ""),
    );
    if (!a.depends.length) connect("root", id, "assign");
    for (const dep of a.depends) {
      if (!visible(dep) || collapsed.has(dep)) continue;
      connect(
        "a:" + dep,
        id,
        items.some((e) => e.kind === "handoff" && e.data.from === dep)
          ? "handoff"
          : "depends on",
      );
    }
    if (!folded && filter !== "agents")
      for (const item of items) {
        if (item.kind === "access" && filter !== "outputs") {
          const ref = "f:" + item.data.id + ":" + item.data.version;
          if (!records.has(ref))
            add(
              ref,
              String(item.data.name).slice(0, 42),
              0,
              events.filter(
                (e) =>
                  e.kind === "access" &&
                  e.data.id === item.data.id &&
                  e.data.version === item.data.version,
              ),
              "Source · v" + item.data.version,
            );
          connect(ref, id, "read");
        }
        if (item.kind === "output" && filter !== "sources") {
          const key = "result:" + item.seq;
          if (records.has(key)) continue;
          add(key, a.name + " result", d + 1, [item], "Output");
          connect(id, key, "produced");
        }
      }
  }
  return { nodes, edges, records, labels, events };
}

export default function Graph({ run }: { run: Workflow }) {
  const [cursor, setCursor] = useState<number | null>(null),
    [selected, setFocus] = useState("root"),
    [filter, setFilter] = useState("all"),
    [collapsed, setCollapsed] = useState(new Set<string>());
  const { nodes, edges, records, labels, events } = projectWorkflow(
    run,
    cursor,
    filter,
    collapsed,
  );
  const focus = records.has(selected) ? selected : "root";
  const agent = run.spec.agents.find((a) => "a:" + a.id === focus);
  const details = records.get(focus) ?? [];
  const folded = agent && collapsed.has(agent.id);
  function toggle(id: string) {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
  }
  function seek(n: number) {
    setCursor(n === run.events.length ? null : n);
  }
  return (
    <div className="flow">
      <div className="row">
        <strong>Workflow</strong>
        <span className="grow" />
        <select
          aria-label="Show workflow nodes"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setFocus("root");
          }}
        >
          <option value="all">All nodes</option>
          <option value="agents">Agents only</option>
          <option value="sources">With sources</option>
          <option value="outputs">With outputs</option>
        </select>
      </div>
      <div className="row">
        <label htmlFor="inspect-workflow">Inspect</label>
        <select
          id="inspect-workflow"
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
        >
          {nodes.map(({ id }) => (
            <option value={id} key={id}>
              {labels.get(id)}
            </option>
          ))}
        </select>
        {agent && (
          <button aria-expanded={!folded} onClick={() => toggle(agent.id)}>
            {folded ? "Expand" : "Collapse"} group
          </button>
        )}
        {collapsed.size > 0 && (
          <button onClick={() => setCollapsed(new Set())}>Expand all</button>
        )}
      </div>
      <div className="graph-frame">
        <ReactFlow
          key={filter + nodes.length}
          nodes={nodes.map((node) => ({
            ...node,
            className: node.id === focus ? "inspected" : undefined,
          }))}
          edges={edges}
          onNodesChange={(changes) => {
            for (const change of changes) {
              if (change.type === "select" && change.selected)
                setFocus(change.id);
            }
          }}
          fitView
          minZoom={0.12}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
          deleteKeyCode={null}
          onNodeClick={(_, node) => setFocus(node.id)}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="row">
        <button onClick={() => seek(0)}>Start</button>
        <input
          className="grow"
          aria-label="Replay events"
          aria-valuetext={
            events.length + " of " + run.events.length + " events"
          }
          type="range"
          min={0}
          max={run.events.length}
          value={events.length}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <span>
          {events.length} / {run.events.length}
        </span>
        <button onClick={() => setCursor(null)}>Latest</button>
      </div>
      <div className="ag-events">
        <h3 aria-live="polite">
          {labels.get(focus)} ·{" "}
          {details.at(-1)?.kind || (agent ? "Pending" : "Created")}
        </h3>
        {focus === "root" && <p>{run.spec.objective}</p>}
        {agent && (
          <>
            <p>
              {agent.role} · {agent.model} · {agent.budget.toLocaleString()}{" "}
              token budget
            </p>
            <p>{agent.objective}</p>
            <p>{agent.instructions}</p>
          </>
        )}
        {details.length > 1 && (
          <p>
            Recorded span{" "}
            {((details.at(-1)!.time - details[0].time) / 1000).toFixed(1)} s
          </p>
        )}
        {details.map((e) => (
          <details key={e.seq} open={e.kind === "output"}>
            <summary>
              {new Date(e.time).toLocaleTimeString()} · {e.kind}
            </summary>
            <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {e.kind === "output"
                ? String(e.data.text)
                : JSON.stringify(e.data, null, 2)}
            </pre>
          </details>
        ))}
      </div>
    </div>
  );
}
