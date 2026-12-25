import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { plannerAction } from "../src/server/planner";
import { db } from "../src/server/store";
import { provider } from "../src/server/provider";

vi.mock("../src/server/provider", () => ({ provider: vi.fn() }));

const request = {
  op: "run",
  confirm: "draft",
  projectId: "personal",
  route: "chatgpt",
  model: "model",
  objective: "Analyze a market",
  budget: "5001",
};
const task = {
  name: "Market",
  role: "Strategist",
  objective: "Identify competitors",
  depends: [],
};
let dir: string;
let response: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-planner-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  vi.mocked(provider)
    .mockReset()
    .mockResolvedValue({
      async *stream(input, model, signal, usage) {
        expect(input).toHaveLength(2);
        expect(input[1].content).toBe(
          JSON.stringify({ objective: request.objective }),
        );
        expect(model).toBe(request.model);
        expect(signal.aborted).toBe(false);
        usage({ input: 100, output: 25, cached: 0 });
        yield response;
      },
    });
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
test("draft has earlier handoffs, local limits and separate usage", async () => {
  response = JSON.stringify([task, { ...task, name: "Summary", depends: [1] }]);
  const result = await plannerAction(request);
  expect(result.agents[1]).toMatchObject({
    depends: ["task-1"],
    files: [],
    model: "model",
    budget: 2500,
  });
  expect(
    db().prepare("SELECT status,projectId,usage FROM planner_runs").get(),
  ).toEqual({
    status: "completed",
    projectId: "personal",
    usage: JSON.stringify({ input: 100, output: 25, cached: 0 }),
  });
  expect(db().prepare("SELECT count(*) n FROM turns").get()?.n).toBe(0);
});
test("offline deterministic fixture", async () => {
  const mock = { ...request, route: "mock", model: "Local mock" };
  expect(await plannerAction(mock)).toEqual(await plannerAction(mock));
  expect(provider).not.toHaveBeenCalled();
});
test("consent, project, objective and route checked before provider", async () => {
  for (const patch of [
    { confirm: "" },
    { projectId: "missing" },
    { objective: " " },
    { budget: "0" },
    { route: "api" },
  ])
    await expect(plannerAction({ ...request, ...patch })).rejects.toThrow();
  expect(provider).not.toHaveBeenCalled();
});
test("malformed output, escalation, recursive or unbounded plans fail closed", async () => {
  for (const bad of [
    "garbage",
    "a".repeat(13000),
    [],
    Array(9).fill(task),
    Array(6).fill(task),
    [{ ...task, depends: [1] }],
    [task, { ...task, depends: [1, 1] }],
    [{ ...task, depends: [2] }, task],
    [{ ...task, files: ["file"] }],
    [{ ...task, tools: [] }],
    [{ ...task, model: "other" }],
    [{ ...task, agents: [task] }],
    [{ ...task, objective: " " }],
  ]) {
    response = typeof bad === "string" ? bad : JSON.stringify(bad);
    await expect(
      plannerAction({
        ...request,
        budget: Array.isArray(bad) && bad.length === 9 ? "100000" : "5001",
      }),
    ).rejects.toThrow("Planner failed");
  }
  expect(
    db()
      .prepare(
        "SELECT count(*) n FROM planner_runs WHERE status!='failed' OR usage IS NULL",
      )
      .get()?.n,
  ).toBe(0);
});
