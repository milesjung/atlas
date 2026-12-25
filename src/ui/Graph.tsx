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

export default function Graph({ run }: { run: Workflow }) {
  const [cursor, setCursor] = useState<number | null>(null),
    [focus, setFocus] = useState("root"),
    [filter, setFilter] = useState("all");
  const events = run.events.slice(0, cursor ?? run.events.length);
  const nodes: Node[] = [],
    edges: Edge[] = [];
  const records = new Map<string, Activity[]>();
  const depths = new Map<string, number>(),
    rows = new Map<number, number>();
  const agent = run.spec.agents.find(
    (a) => a.id === focus.slice(2) && focus.startsWith("a:"),
  );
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
    nodes.push({
      id,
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
        border: "1px solid " + (id === focus ? "var(--accent)" : "var(--line)"),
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
    const items = events.filter((e) => e.agent === a.id);
    const id = "a:" + a.id,
      d = depth(a.id);
    add(id, a.name, d, items, items.at(-1)?.kind || "Pending");
    if (!a.depends.length) connect("root", id, "assign");
    for (const dep of a.depends)
      connect(
        "a:" + dep,
        id,
        items.some((e) => e.kind === "handoff" && e.data.from === dep)
          ? "handoff"
          : "depends on",
      );
    if (filter !== "agents")
      for (const item of items) {
        if (item.kind === "access" && filter !== "outputs") {
          const ref = "f:" + item.data.id + ":" + item.data.version;
          if (!records.has(ref))
            add(
              ref,
              String(item.data.name).slice(0, 42),
              0,
              events.filter(
                (e) => e.kind === "access" && e.data.id === item.data.id,
              ),
              "Source · v" + item.data.version,
            );
          connect(ref, id, "read");
        }
        if (item.kind === "output" && filter !== "sources") {
          const key = "result:" + item.seq;
          add(key, a.name + " result", d + 1, [item], "Output");
          connect(id, key, "produced");
        }
      }
  }
  const details = records.get(focus) ?? [];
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
      <div
        style={{
          height: 370,
          background: "var(--panel)",
          border: "1px solid var(--line)",
          borderRadius: 12,
        }}
      >
        <ReactFlow
          key={filter + nodes.length}
          nodes={nodes}
          edges={edges}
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
        <h3>{agent?.name || "Inspector"}</h3>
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
