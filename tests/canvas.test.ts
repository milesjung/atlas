import { expect, it } from "vitest";
import type { AgentSpec, WorkflowSpec } from "../src/contracts";
import {
  add,
  connect,
  disconnect,
  duplicate,
  fromSpec,
  group,
  withMembers,
  resizeFrame,
  fitMembers,
  links,
  move,
  projectLinks,
  remove,
  serialize,
  tidy,
  ungroup,
} from "../src/ui/canvas/operations";

const agent = (id: string, depends: string[] = []): AgentSpec => ({
  id,
  name: id,
  role: id,
  objective: id,
  instructions: "",
  budget: 3000,
  files: ["private"],
  model: "Local mock",
  depends,
});
const spec: WorkflowSpec = {
  projectId: "project",
  route: "mock",
  agents: [
    agent("editor", ["writer"]),
    agent("writer", ["scout", "analyst"]),
    agent("scout"),
    agent("analyst"),
  ],
  objective: "Draft",
  budget: 20000,
  timeout: 120,
  retries: 0,
  concurrency: 2,
};
const draft = fromSpec(spec);
const writer = { source: "writer", target: "editor" };
const research = { source: "scout", target: "writer" };

it("loads a legacy spec once without sharing history, serializes in stable dependency order and omits editor state", () => {
  const copy = fromSpec(spec);
  expect(copy.positions.scout.x).toBeLessThan(copy.positions.writer.x);
  expect(copy.positions.scout.y).not.toBe(copy.positions.analyst.y);
  expect(copy.positions.writer.x).toBeLessThan(copy.positions.editor.x);
  const ordered = serialize(copy);
  expect(ordered.agents.map((a) => a.id)).toEqual([
    "scout",
    "analyst",
    "writer",
    "editor",
  ]);
  expect(serialize(fromSpec(ordered))).toEqual(ordered);
  expect(Object.keys(ordered).sort()).toEqual(Object.keys(spec).sort());
  copy.spec.agents[0].depends.length = 0;
  expect(ordered.agents.at(-1)?.depends).toEqual(["writer"]);
  expect(spec.agents[0].depends).toEqual(["writer"]);
});

it("starts empty and isolates newly placed presets", () => {
  const empty = fromSpec({ ...spec, agents: [] });
  expect([empty.spec.agents, empty.frames, links(empty)]).toEqual([[], [], []]);
  const a = agent("new", ["absent"]);
  const next = add(empty, a, { x: 10, y: 10 });
  a.name = "changed";
  expect(next.spec.agents[0]).toMatchObject({
    name: "new",
    files: [],
    depends: [],
  });
  expect(empty.spec.agents).toHaveLength(0);
});

it("rejects duplicate, missing, self and cyclic links, leaving failed rewires unchanged", () => {
  const original = structuredClone(draft);
  expect(() => connect(draft, writer)).toThrow(/already/);
  expect(() => connect(draft, { source: "absent", target: "writer" })).toThrow(
    /missing/,
  );
  expect(() => connect(draft, { source: "writer", target: "absent" })).toThrow(
    /missing/,
  );
  expect(() => connect(draft, { source: "editor", target: "editor" })).toThrow(
    /itself/,
  );
  expect(() => connect(draft, { source: "editor", target: "analyst" })).toThrow(
    /cycle/,
  );
  expect(() =>
    connect(draft, { source: "editor", target: "writer" }, research),
  ).toThrow(/cycle/);
  expect(() =>
    connect(draft, { source: "analyst", target: "writer" }, research),
  ).toThrow(/already/);
  expect(() =>
    disconnect(draft, { source: "analyst", target: "editor" }),
  ).toThrow(/no longer/);
  expect(draft).toEqual(original);
});

it("atomically inserts on a cable, preserves sibling order, reverses and retargets either endpoint", () => {
  const inserted = add(draft, agent("middle"), { x: 5, y: 5 }, research);
  expect(links(inserted)).toEqual([
    writer,
    { source: "middle", target: "writer" },
    { source: "analyst", target: "writer" },
    { source: "scout", target: "middle" },
  ]);
  const reversed = connect(
    draft,
    { source: "editor", target: "writer" },
    writer,
  );
  expect(links(reversed)).toContainEqual({
    source: "editor",
    target: "writer",
  });
  const changed = connect(draft, { source: "scout", target: "editor" }, writer);
  expect(links(changed)).not.toContainEqual(writer);
  expect(
    links(connect(changed, { source: "scout", target: "analyst" }, research)),
  ).toContainEqual({ source: "scout", target: "analyst" });
  expect(connect(disconnect(draft, writer), writer)).toEqual(draft);
});

it("bundles projected edges, hides internal links and moves each member exactly once", () => {
  const framed = group(
    group(draft, ["scout", "analyst"], "sources"),
    ["writer", "editor"],
    "delivery",
  );
  const collapsed = {
    ...framed,
    frames: framed.frames.map((f) => ({ ...f, collapsed: true })),
  };
  expect(projectLinks(collapsed)).toEqual([
    {
      source: "sources",
      target: "delivery",
      links: [research, { source: "analyst", target: "writer" }],
    },
  ]);
  const moved = move(collapsed, { x: 10, y: 5 }, ["sources", "scout"]);
  expect(moved.positions.scout.x).toBe(draft.positions.scout.x + 10);
  expect(moved.positions.analyst.y).toBe(draft.positions.analyst.y + 5);
  expect(moved.positions.writer).toEqual(draft.positions.writer);
  expect(moved.frames[0].x).toBe(collapsed.frames[0].x + 10);
  expect(serialize(ungroup(tidy(moved), "delivery"))).toEqual(serialize(draft));
  expect(links(remove(collapsed, ["sources"]))).toEqual(links(draft));
});

it("deletes incident links, coordinates and membership without mutating the original", () => {
  const framed = group(draft, ["writer", "editor"], "team");
  const next = remove(framed, ["writer"]);
  expect(links(next)).toEqual([]);
  expect(next.frames[0].members).toEqual(["editor"]);
  expect(next.positions.writer).toBeUndefined();
  expect(framed.frames[0].members).toEqual(["writer", "editor"]);
});

it("copies only internal handoffs with fresh ids, no file grants, and enforces limits atomically", () => {
  const framed = group(draft, ["writer", "scout"], "team");
  let n = 0;
  const fresh = () => String(++n);
  const copied = duplicate(framed, ["team"], fresh);
  expect(copied.frames[1]).toMatchObject({ id: "3", members: ["1", "2"] });
  expect(copied.spec.agents.slice(4).map((a) => a.files)).toEqual([[], []]);
  expect(links(copied)).toEqual([
    ...links(draft),
    { source: "2", target: "1" },
  ]);
  expect(() => duplicate(framed, ["team"], () => "1")).toThrow(/unique/);
  const full = duplicate(copied, ["team"], fresh);
  expect(() => duplicate(full, ["team"], fresh)).toThrow(/8 agents/);
  expect(() => add(full, agent("extra"), { x: 0, y: 0 })).toThrow(/8 agents/);
  expect(full.spec.agents).toHaveLength(8);
});

import {
  configuration,
  empty,
  history,
  restore,
  step,
} from "../src/ui/canvas/history";
it("reverses a move with one step and drops redo when a branch changes", () => {
  const d = fromSpec(spec),
    id = spec.agents[0].id;
  const moved = move(d, { x: 11, y: -7 }, [id]);
  const past = step(step(history(d), moved), "undo");
  expect(past.present).toEqual(d);
  expect(step(past, "redo").present).toEqual(moved);
  expect(step(past, { ...d, title: "Different" }).future).toEqual([]);
});
it("keeps drafts scoped and presets free of files and dependencies", () => {
  const draft = empty("one", "mock");
  expect(draft.spec.agents).toEqual([]);
  const preset = configuration(agent("abc", ["source"]), "new", "Local mock");
  const raw = JSON.stringify({ version: 1, draft, presets: [preset] });
  expect(restore(raw, "one", "mock").presets[0]).toMatchObject({
    files: [],
    depends: [],
    id: "new",
  });
  expect(() => restore(raw, "two", "mock")).toThrow();
  expect(() => restore(raw, "one", "chatgpt")).toThrow();
});

it("restores manual frame dimensions after toggling members, including across reload and movement", () => {
  const original = {
    id: "frame",
    name: "Example",
    x: 390,
    y: 270,
    width: 234,
    height: 132,
    members: [],
    collapsed: false,
  };
  const start = { ...draft, frames: [original] };
  const larger = withMembers(original, ["scout"], draft.positions);
  expect(larger.x).toBeLessThan(original.x);
  expect(larger.width).toBeGreaterThan(original.width);
  const both = withMembers(larger, ["scout", "editor"], draft.positions);
  expect(withMembers(both, ["scout"], draft.positions)).toEqual(larger);
  const moved = move({ ...draft, frames: [both] }, { x: 3, y: 9 }, ["frame"]);
  const raw = JSON.stringify({ version: 1, draft: moved, presets: [] });
  const restored = restore(raw, spec.projectId, spec.route).draft;
  const unchecked = withMembers(restored.frames[0], [], restored.positions);
  expect(unchecked).toEqual({ ...original, x: 393, y: 279 });
  const next = resizeFrame(
    { ...restored, frames: [unchecked] },
    unchecked,
    170,
    95,
  );
  expect(next.frames[0]).toMatchObject({ width: 170, height: 95, members: [] });
  expect(next.positions).toEqual(moved.positions);
  expect(serialize(next)).toEqual(serialize(start));
  expect(step(step(history(start), next), "undo").present).toEqual(start);
});
it("keeps explicit frame resizing independent from membership, copies, and tidy", () => {
  const base = group(draft, ["scout"], "frame").frames[0];
  const larger = withMembers(base, ["scout", "editor"], draft.positions);
  const current = { ...draft, frames: [larger] };
  const movedMember = move(current, { x: 250, y: 300 }, ["editor"]);
  expect(remove(movedMember, ["analyst"]).frames[0]).toEqual(larger);
  const small = resizeFrame(current, larger, 20, 75);
  expect(small.frames[0]).toMatchObject({
    width: 156,
    height: 80,
    members: ["scout", "editor"],
  });
  expect(withMembers(small.frames[0], [], draft.positions)).toMatchObject({
    width: 156,
    height: 80,
  });
  expect(fitMembers(small, small.frames[0])).toMatchObject({
    width: larger.width,
    height: larger.height,
  });
  expect(tidy(current).frames[0].manualBounds).toBeUndefined();
  let index = 0;
  const copy = duplicate(current, ["frame"], () => String(index++));
  const shifted = withMembers(copy.frames[1], [], copy.positions);
  expect(shifted.x - base.x).toBe(copy.frames[1].x - larger.x);
  expect(shifted.y - base.y).toBe(copy.frames[1].y - larger.y);
  expect(remove(current, ["editor"]).frames[0]).toEqual(base);
});
