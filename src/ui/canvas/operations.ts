import type { AgentSpec, WorkflowSpec } from "../../contracts";
import type { Draft, Frame, Link, Point } from "./types";

function checkCount(count: number) {
  if (count > 8) throw Error("A workflow can have at most 8 agents.");
}

// Always prefer the earliest created ready agent. Sorting is only for review,
// execution and tidy. Ordinary edits retain creation order and coordinates.
function sorted(agents: AgentSpec[]) {
  checkCount(agents.length);
  const ids = new Set(agents.map((a) => a.id));
  if (ids.has("") || ids.size !== agents.length)
    throw Error("Each agent needs a unique ID.");
  for (const a of agents) {
    if (a.depends.includes(a.id))
      throw Error("An agent cannot connect to itself.");
    if (new Set(a.depends).size !== a.depends.length)
      throw Error("This connection already exists.");
    if (a.depends.some((id) => !ids.has(id)))
      throw Error("The source agent is missing.");
  }
  const done = new Set<string>();
  const result: AgentSpec[] = [];
  while (done.size < agents.length) {
    const next = agents.find(
      (a) => !done.has(a.id) && a.depends.every((id) => done.has(id)),
    );
    if (!next) throw Error("This connection would create a cycle.");
    done.add(next.id);
    result.push(next);
  }
  return result;
}

export function serialize(d: Draft): WorkflowSpec {
  return structuredClone({ ...d.spec, agents: sorted(d.spec.agents) });
}

export function links(d: Draft): Link[] {
  return d.spec.agents.flatMap((a) =>
    a.depends.map((source) => ({ source, target: a.id })),
  );
}

export function projectLinks(d: Draft) {
  const hidden = new Map<string, string>();
  for (const f of d.frames)
    if (f.collapsed) for (const id of f.members) hidden.set(id, f.id);
  const bundles = new Map<string, Link & { links: Link[] }>();
  for (const edge of links(d)) {
    const source = hidden.get(edge.source) ?? edge.source;
    const target = hidden.get(edge.target) ?? edge.target;
    if (source === target) continue;
    const key = JSON.stringify([source, target]);
    const bundle = bundles.get(key);
    if (bundle) bundle.links.push(edge);
    else bundles.set(key, { source, target, links: [edge] });
  }
  return [...bundles.values()];
}

function replaceAgents(d: Draft, agents: AgentSpec[]): Draft {
  sorted(agents);
  return { ...d, spec: { ...d.spec, agents } };
}

function indexOfCable(d: Draft, { source, target }: Link) {
  const index =
    d.spec.agents.find((a) => a.id === target)?.depends.indexOf(source) ?? -1;
  if (index < 0) throw Error("This connection no longer exists.");
  return index;
}

export function disconnect(d: Draft, edge: Link) {
  indexOfCable(d, edge);
  return replaceAgents(
    d,
    d.spec.agents.map((a) =>
      a.id === edge.target
        ? { ...a, depends: a.depends.filter((id) => id !== edge.source) }
        : a,
    ),
  );
}

export function connect(d: Draft, { source, target }: Link, old?: Link) {
  if (!d.spec.agents.some((a) => a.id === target))
    throw Error("The target agent is missing.");
  // Retargeting a source preserves the order of the other handoffs.
  const index = old?.target === target ? indexOfCable(d, old) : undefined;
  const base = old ? disconnect(d, old) : d;
  return replaceAgents(
    base,
    base.spec.agents.map((a) => {
      if (a.id !== target) return a;
      const depends = [...a.depends];
      depends.splice(index ?? depends.length, 0, source);
      return { ...a, depends };
    }),
  );
}

function checkNewId(d: Draft, id: string) {
  if (
    !id ||
    d.frames.some((f) => f.id === id) ||
    d.spec.agents.some((a) => a.id === id)
  )
    throw Error("Each item needs a unique ID.");
}

export function add(d: Draft, a: AgentSpec, p: Point, insert?: Link): Draft {
  checkNewId(d, a.id);
  const next = replaceAgents(d, [
    ...d.spec.agents,
    { ...a, files: [], depends: insert ? [insert.source] : [] },
  ]);
  next.positions = { ...d.positions, [a.id]: { ...p } };
  return insert
    ? connect(next, { source: a.id, target: insert.target }, insert)
    : next;
}

function selection(d: Draft, ids: string[], includeMembers = false) {
  const available = new Set([...d.spec.agents, ...d.frames].map((x) => x.id));
  if (!ids.length || ids.some((id) => !available.has(id)))
    throw Error("Choose existing canvas items.");
  const selected = new Set(ids);
  if (includeMembers)
    for (const f of d.frames)
      if (selected.has(f.id)) for (const id of f.members) selected.add(id);
  return selected;
}

export function remove(d: Draft, ids: string[]): Draft {
  const selected = selection(d, ids);
  const keep = (id: string) => !selected.has(id);
  return {
    ...replaceAgents(
      d,
      d.spec.agents
        .filter((a) => keep(a.id))
        .map((a) => ({ ...a, depends: a.depends.filter(keep) })),
    ),
    positions: Object.fromEntries(
      Object.entries(d.positions).filter(([id]) => keep(id)),
    ),
    frames: d.frames
      .filter((f) => keep(f.id))
      .map((f) => withMembers(f, f.members.filter(keep), d.positions)),
  };
}

function shift<T extends Point>(p: T, delta: Point): T {
  return { ...p, x: p.x + delta.x, y: p.y + delta.y };
}

function shiftFrame(f: Frame, delta: Point): Frame {
  const next = shift(f, delta);
  if (f.manualBounds) next.manualBounds = shift(f.manualBounds, delta);
  return next;
}

export function move(d: Draft, delta: Point, ids: string[]): Draft {
  const selected = selection(d, ids, true);
  const positions = { ...d.positions };
  for (const a of d.spec.agents)
    if (selected.has(a.id)) positions[a.id] = shift(positions[a.id], delta);
  return {
    ...d,
    positions,
    frames: d.frames.map((f) =>
      selected.has(f.id) ? shiftFrame(f, delta) : f,
    ),
  };
}

export function duplicate(
  d: Draft,
  ids: string[],
  makeId: () => string,
): Draft {
  const selected = selection(d, ids, true);
  const agents = d.spec.agents.filter((a) => selected.has(a.id));
  checkCount(d.spec.agents.length + agents.length);
  const frames = d.frames.filter((f) => selected.has(f.id));
  const copies = new Map<string, string>();
  const used = new Set<string>();
  for (const item of [...agents, ...frames]) {
    const id = makeId();
    checkNewId(d, id);
    if (used.has(id)) throw Error("Each copy needs a unique ID.");
    used.add(id);
    copies.set(item.id, id);
  }
  const remap = (id: string) => copies.get(id)!;
  const positions = { ...d.positions };
  const delta = {
    x: 40,
    y: Math.max(152, ...frames.map((f) => f.height + 40)),
  };
  const newAgents = agents.map((a) => {
    const id = remap(a.id);
    positions[id] = shift(d.positions[a.id], delta);
    return {
      ...a,
      id,
      name: a.name ? a.name.slice(0, 115) + " copy" : "",
      files: [],
      depends: a.depends.filter((dep) => selected.has(dep)).map(remap),
    };
  });
  return {
    ...replaceAgents(d, [...d.spec.agents, ...newAgents]),
    positions,
    frames: [
      ...d.frames,
      ...frames.map((f) => ({
        ...shiftFrame(f, delta),
        id: remap(f.id),
        name: f.name + " copy",
        members: f.members.map(remap),
      })),
    ],
  };
}

function bounds(points: Point[]) {
  const x = Math.min(...points.map((p) => p.x)) - 32;
  const y = Math.min(...points.map((p) => p.y)) - 56;
  return {
    x,
    y,
    width: Math.max(...points.map((p) => p.x)) + 208 + 32 - x,
    height: Math.max(...points.map((p) => p.y)) + 112 + 28 - y,
  };
}

export const minFrameSize = { width: 156, height: 80 };

export function resizeFrame(
  d: Draft,
  f: Frame,
  width: number,
  height: number,
): Draft {
  if (!Number.isFinite(width) || !Number.isFinite(height)) return d;
  width = Math.max(minFrameSize.width, width);
  height = Math.max(minFrameSize.height, height);
  if (width === f.width && height === f.height) return d;
  return {
    ...d,
    frames: d.frames.map((row) =>
      row.id === f.id
        ? { ...row, width, height, manualBounds: undefined }
        : row,
    ),
  };
}

export function fitMembers(d: Draft, f: Frame): Frame {
  if (!f.members.length) return f;
  return {
    ...f,
    ...bounds(f.members.map((id) => d.positions[id])),
    manualBounds: undefined,
  };
}

// Remember the rectangle the user drew. Checkbox expansion is reversible,
// including after moving, copying or reloading the frame.
export function withMembers(
  f: Frame,
  members: string[],
  positions: Draft["positions"],
): Frame {
  if (
    members.length === f.members.length &&
    members.every((id, i) => id === f.members[i])
  )
    return f;
  const adding = members.length > f.members.length;
  if (!adding && !f.manualBounds) return { ...f, members };
  const { x, y, width, height } = f;
  const base = f.manualBounds ?? { x, y, width, height };
  if (!members.length)
    return { ...f, ...base, members, manualBounds: undefined };
  const area = bounds(members.map((id) => positions[id]));
  const left = Math.min(base.x, area.x),
    top = Math.min(base.y, area.y);
  const right = Math.max(base.x + base.width, area.x + area.width);
  const bottom = Math.max(base.y + base.height, area.y + area.height);
  if (
    left === base.x &&
    top === base.y &&
    right === base.x + base.width &&
    bottom === base.y + base.height
  )
    return { ...f, ...base, members, manualBounds: undefined };
  return {
    ...f,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    members,
    manualBounds: base,
  };
}

export function group(d: Draft, ids: string[], id: string): Draft {
  checkNewId(d, id);
  const selected = selection(d, ids);
  if (d.frames.some((f) => selected.has(f.id)))
    throw Error("Select agents to frame. Nested frames are unavailable.");
  const members = [...selected];
  const frame = {
    ...bounds(members.map((i) => d.positions[i])),
    id,
    name: "Frame",
    collapsed: false,
    members,
  };
  return {
    ...d,
    frames: [
      ...d.frames.map((f) =>
        withMembers(
          f,
          f.members.filter((m) => !selected.has(m)),
          d.positions,
        ),
      ),
      frame,
    ],
  };
}

export function ungroup(d: Draft, id: string): Draft {
  if (!d.frames.some((f) => f.id === id))
    throw Error("Choose a frame to ungroup.");
  return { ...d, frames: d.frames.filter((f) => f.id !== id) };
}

export function fromSpec(spec: WorkflowSpec): Draft {
  return tidy({
    title: "Untitled",
    spec: structuredClone(spec),
    frames: [],
    positions: {},
  });
}

export function tidy(d: Draft): Draft {
  const layers = new Map<string, number>();
  for (const a of sorted(d.spec.agents))
    layers.set(
      a.id,
      Math.max(0, ...a.depends.map((id) => layers.get(id)! + 1)),
    );
  const positions: Record<string, Point> = {};
  let top = 80;
  // Pack each frame as its own band. Even when disconnected or interleaved
  // in the execution order, its members remain inside the frame after tidy.
  function place(ids: string[]) {
    const columns = new Map<number, string[]>();
    for (const id of ids) {
      const layer = layers.get(id)!;
      columns.set(layer, [...(columns.get(layer) ?? []), id]);
    }
    const rows = Math.max(
      1,
      ...[...columns.values()].map((column) => column.length),
    );
    for (const [layer, column] of columns)
      column.forEach((id, i) => {
        positions[id] = {
          x: 80 + layer * 320,
          y: top + (i + (rows - column.length) / 2) * 176,
        };
      });
    top += rows * 176 + 64;
  }
  const members = new Set(d.frames.flatMap((f) => f.members));
  const frames = d.frames.map((f): Frame => {
    if (!f.members.length) {
      const y = top;
      top += f.height + 80;
      return { ...f, x: 48, y, manualBounds: undefined };
    }
    place(f.members);
    return {
      ...f,
      ...bounds(f.members.map((id) => positions[id])),
      manualBounds: undefined,
    };
  });
  place(d.spec.agents.map((a) => a.id).filter((id) => !members.has(id)));
  return { ...d, frames, positions };
}
