import { expect, test } from "vitest";
import type { Workflow } from "../src/contracts";
import { projectWorkflow } from "../src/ui/Graph";

function agent(id: string, depends: string[] = []) {
  return {
    id,
    name: id,
    role: id,
    depends,
    files: [],
    budget: 1000,
    model: "mock",
    instructions: "",
    objective: id,
  };
}
const run: Workflow = {
  id: "run",
  created: 1,
  status: "completed",
  spec: {
    projectId: "demo",
    objective: "compare",
    route: "mock",
    concurrency: 2,
    budget: 4000,
    timeout: 30,
    retries: 0,
    agents: [
      agent("joint", ["left", "right"]),
      agent("only", ["left"]),
      agent("left"),
      agent("right"),
    ],
  },
  events: [
    {
      seq: 1,
      time: 1,
      agent: "left",
      kind: "access",
      data: { id: "doc", name: "Report", version: 1 },
    },
    {
      seq: 2,
      time: 2,
      agent: "right",
      kind: "access",
      data: { id: "doc", name: "Report", version: 1 },
    },
    { seq: 3, time: 3, agent: "left", kind: "output", data: { text: "done" } },
    {
      seq: 4,
      time: 4,
      agent: "joint",
      kind: "handoff",
      data: { from: "left" },
    },
    {
      seq: 5,
      time: 5,
      agent: "joint",
      kind: "access",
      data: { id: "doc", name: "Report", version: 2 },
    },
  ],
};
test("folding one path preserves shared descendants, sources and recorded events", () => {
  const graph = projectWorkflow(run, null, "all", new Set(["left"]));
  expect([...graph.records.keys()].sort()).toEqual([
    "a:joint",
    "a:left",
    "a:right",
    "f:doc:1",
    "f:doc:2",
    "root",
  ]);
  expect(graph.records.get("a:left")).toEqual([run.events[0], run.events[2]]);
  expect(graph.records.get("f:doc:1")).toHaveLength(2);
  expect(graph.edges.some((e) => e.source === "a:left")).toBe(false);
  expect(
    graph.edges.some((e) => e.source === "a:right" && e.target === "a:joint"),
  ).toBe(true);
  const both = projectWorkflow(run, null, "all", new Set(["left", "right"]));
  expect([...both.records.keys()]).toEqual(["root", "a:left", "a:right"]);
  expect(
    projectWorkflow(run, null, "all", new Set()).records.has("result:3"),
  ).toBe(true);
});
test("seeking and filtering never expose future activity or lose dependency edges", () => {
  const start = projectWorkflow(run, 0, "all", new Set());
  expect(start.nodes).toHaveLength(5);
  expect(start.edges.some((e) => e.label === "handoff")).toBe(false);
  const early = projectWorkflow(run, 2, "all", new Set());
  expect(early.records.has("result:3")).toBe(false);
  expect(early.records.get("a:joint")).toEqual([]);
  const latest = projectWorkflow(run, null, "agents", new Set());
  expect(latest.edges.some((e) => e.label === "handoff")).toBe(true);
  expect(latest.nodes).toHaveLength(5);
});
