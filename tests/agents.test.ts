import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { analytics } from "../src/server/analytics";
import type { AgentSpec, Input, WorkflowSpec } from "../src/contracts";
import { agentAction } from "../src/server/agents";
import { db, deleteProject, saveProject } from "../src/server/store";
import { fileAction } from "../src/server/files";
import { provider, type Provider } from "../src/server/provider";

vi.mock("../src/server/provider", () => ({ provider: vi.fn() }));

const projectId = "personal";
let dir: string;
let count = 0,
  peak = 0;
const seen: Input[][] = [];
const local: Provider = {
  async *stream(input, model, signal, usage) {
    seen.push(input);
    count++;
    peak = Math.max(peak, count);
    try {
      await delay(20, undefined, { signal });
      yield "Output " + model;
      usage({ input: 11, output: 4, cached: 1 });
    } finally {
      count--;
    }
  },
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-agents-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  vi.mocked(provider).mockReset().mockResolvedValue(local);
  saveProject({
    id: "other",
    name: "Other",
    instructions: "",
    archived: false,
  });
  seen.length = 0;
  count = peak = 0;
});
afterEach(async () => {
  for (const run of await list())
    if (["running", "paused"].includes(run.status))
      await action("cancel", run.id);
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function agent(
  id: string,
  depends: string[] = [],
  files: string[] = [],
): AgentSpec {
  return {
    id,
    depends,
    files,
    name: id,
    objective: "Review",
    role: "Reviewer",
    model: id,
    budget: 2000,
    instructions: "",
  };
}
function start(agents: AgentSpec[], settings: Partial<WorkflowSpec> = {}) {
  return agentAction({
    op: "run",
    projectId,
    spec: {
      projectId,
      objective: "Review",
      agents,
      concurrency: 2,
      route: "mock",
      timeout: 10,
      retries: 0,
      budget: 10000,
      ...settings,
    },
  });
}
function action(op: string, id?: string) {
  return agentAction({ op, projectId, id });
}
async function list() {
  return action("list");
}
async function waitFor(status: string) {
  await vi.waitFor(async () => expect((await list())[0].status).toBe(status), {
    timeout: 3000,
    interval: 20,
  });
  return (await list())[0];
}

test("enforces DAG concurrency, explicit file grants and handoffs with durable ordered events", async () => {
  const upload = async (name: string) => {
    const rows = (await fileAction({
      op: "upload",
      projectId,
      name: name + ".txt",
      base64: Buffer.from(name).toString("base64"),
    })) as { id: string; name: string }[];
    return rows.find((f) => f.name === name + ".txt")!.id;
  };
  const file = await upload("granted");
  const other = await upload("private");
  await fileAction({ op: "edit", projectId, id: other, mode: "always" });
  await start([
    agent("a", [], [file]),
    agent("b"),
    agent("c"),
    agent("d", ["a", "b"]),
  ]);
  const workflow = await waitFor("completed");
  expect(await fileAction({ op: "access", id: file, projectId })).toMatchObject(
    [{ agent: "a", version: 1 }],
  );
  expect(analytics(projectId)["Agent requests"]).toMatchObject({
    "Offline attempts": 4,
    "Reported input tokens": 44,
    "Reported output tokens": 16,
    "Reported cached input": 4,
  });
  expect(peak).toBe(2);
  expect(seen).toHaveLength(4);
  expect(JSON.stringify(seen)).not.toContain("private");
  expect(JSON.stringify(seen[0])).toContain("granted");
  expect(JSON.stringify(seen[1])).not.toContain("granted");
  const last = JSON.parse(seen[3][1].content);
  expect(last.handoffs).toEqual([
    { from: "a", text: "Output a" },
    { from: "b", text: "Output b" },
  ]);
  expect(workflow.events.filter((e) => e.kind === "handoff")).toHaveLength(2);
  expect(workflow.events.find((e) => e.kind === "access")?.data).toMatchObject({
    id: file,
    version: 1,
  });
  expect(workflow.events.find((e) => e.kind === "usage")?.data).toMatchObject({
    input: 11,
    output: 4,
  });
  expect(workflow.events.map((e) => e.seq)).toEqual(
    workflow.events.map((_, i) => i + 1),
  );
  db().close();
  expect((await list())[0]).toEqual(workflow);
  expect(seen).toHaveLength(4);
});

test("invalid plans never dispatch", async () => {
  await expect(start([agent("a", ["b"]), agent("b", ["a"])])).rejects.toThrow(
    /Cyclic/,
  );
  await expect(start([agent("a", ["missing"])])).rejects.toThrow(/Unknown/);
  await expect(start([agent("a"), agent("a")])).rejects.toThrow(/duplicate/);
  await expect(start([agent("a")], { budget: 1000 })).rejects.toThrow(/budget/);
  await expect(start([agent("a")], { concurrency: 4 })).rejects.toThrow();
  await expect(start([agent("a")], { projectId: "other" })).rejects.toThrow();
  await expect(start([agent("a", [], ["foreign"])])).rejects.toThrow();
  expect(await list()).toEqual([]);
  expect(provider).not.toHaveBeenCalled();
});

test("pause prevents dependent dispatch, resume continues, cancel closes outstanding work", async () => {
  const [run] = await start([agent("a"), agent("b", ["a"])]);
  await action("pause", run.id);
  await expect(start([agent("z")])).rejects.toThrow(/active/);
  await expect(
    agentAction({ op: "cancel", projectId: "other", id: run.id }),
  ).rejects.toThrow();
  expect(() => deleteProject(projectId)).toThrow(/Cancel/);
  await vi.waitFor(async () =>
    expect((await list())[0].events.some((e) => e.kind === "completed")).toBe(
      true,
    ),
  );
  expect(seen).toHaveLength(1);
  expect((await list())[0].status).toBe("paused");
  await action("resume", run.id);
  await action("cancel", run.id);
  await delay(30);
  const [cancelled] = await list();
  expect(cancelled.status).toBe("cancelled");
  expect(cancelled.events.at(-1)?.kind).toBe("cancelled");
  expect(
    cancelled.events.some((e) => e.agent === "b" && e.kind === "completed"),
  ).toBe(false);
});

test("restart interrupts an abandoned workflow without dispatching dependent work", async () => {
  await start([agent("a"), agent("b", ["a"])]);
  db().close();
  const run = await waitFor("interrupted");
  expect(run.events.at(-1)?.kind).toBe("interrupted");
  expect(provider).toHaveBeenCalledTimes(1);
});

test("retries connection refusal only, aborts on ambiguous partial failure", async () => {
  vi.mocked(provider).mockRejectedValueOnce(
    Object.assign(Error("unreachable"), { code: "ECONNREFUSED" }),
  );
  await start([agent("a")], { retries: 1 });
  expect(
    (await waitFor("completed")).events.some((e) => e.kind === "retry"),
  ).toBe(true);
  vi.mocked(provider).mockResolvedValueOnce({
    async *stream() {
      yield "partial";
      throw Error("sensitive details");
    },
  });
  await start([agent("b"), agent("c", ["b"])], { retries: 2 });
  const failed = await waitFor("failed");
  expect(JSON.stringify(failed.events)).not.toContain("sensitive details");
  expect(failed.events.find((e) => e.kind === "output")?.data).toEqual({
    text: "partial",
    partial: true,
  });
  expect(provider).toHaveBeenCalledTimes(3);
});

test("enforces estimated input and output budgets", async () => {
  await start([
    { ...agent("a"), instructions: "x".repeat(6000), budget: 1000 },
  ]);
  expect((await waitFor("failed")).events.at(-1)?.data.error).toMatch(/input/);
  expect(provider).not.toHaveBeenCalled();
  vi.mocked(provider).mockResolvedValueOnce({
    async *stream() {
      yield "x".repeat(9000);
    },
  });
  await start([agent("b")]);
  expect((await waitFor("failed")).events.at(-1)?.data.error).toMatch(/output/);
});
