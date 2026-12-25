import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { begin, finish, db, workspace, saveProject } from "../src/server/store";
import { journal } from "../src/server/runs";
import { diagnosticAction } from "../src/server/diagnostics";
import * as providers from "../src/server/provider";
import type { Input } from "../src/contracts";

let dir: string, chatId: string, head: string;
const question = "What is the code word?",
  answer = "Quartz";
const model = "demo";
type View = {
  facts: { id: string; version: number; valid: number }[];
  preview: {
    factId: string;
    digest: string;
    due: boolean;
    blocked: string;
  } | null;
  recent: { usage: string; status: string }[];
};
function act(op: string, data: Record<string, string> = {}) {
  return diagnosticAction({
    projectId: "personal",
    chatId,
    model,
    route: "mock",
    op,
    ...data,
  }) as Promise<View>;
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-checks-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  const d = journal();
  if (
    !d
      .prepare(
        "SELECT 1 FROM pragma_table_info('snapshots') WHERE name='projectId'",
      )
      .get()
  )
    d.exec("ALTER TABLE snapshots ADD COLUMN projectId TEXT");
  const turn = begin(
    { projectId: "personal", head: null, chatId: null, text: "Notes" },
    "key",
  );
  chatId = turn.chat.id;
  head = turn.assistant.id;
  finish(head, "completed");
  d.prepare(
    "INSERT INTO snapshots(id,projectId,input,model) VALUES(?,'personal',?,?)",
  ).run(head, JSON.stringify(turn.input), model);
});
afterEach(() => {
  db().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
test("isolates the check, sends no answer, records separate usage, blocks repeat", async () => {
  const before = workspace();
  let input: Input[] = [];
  const adapter = vi.spyOn(providers, "provider").mockResolvedValue({
    async *stream(messages, _model, _signal, usage) {
      input = messages;
      usage({ input: 12, output: 2, cached: 1 });
      yield "Quartz\n";
    },
  });
  const p = (await act("save", { question, answer })).preview!;
  await expect(act("run", { factId: p.factId, confirm: "no" })).rejects.toThrow(
    /confirm/,
  );
  expect(adapter).not.toHaveBeenCalled();
  const result = await act("run", { factId: p.factId, confirm: p.digest });
  expect(input[0].content).toBe("Notes");
  expect(input[1].content).toContain(question);
  expect(JSON.stringify(input)).not.toContain(answer);
  expect(result.recent[0].status).toBe("match");
  expect(JSON.parse(result.recent[0].usage)).toEqual({
    input: 12,
    output: 2,
    cached: 1,
  });
  expect(workspace()).toEqual(before);
  expect(db().prepare("SELECT usage,input FROM snapshots").get()).toEqual({
    usage: null,
    input: JSON.stringify(input.slice(0, 1)),
  });
  await expect(
    act("run", { factId: p.factId, confirm: p.digest }),
  ).rejects.toThrow(/Already/);
  expect(adapter).toHaveBeenCalledTimes(1);
});
test("version changes, invalidation and project mismatch prevent stale sends", async () => {
  const adapter = vi.spyOn(providers, "provider");
  const p = (await act("save", { question, answer })).preview!;
  const edit = await act("save", {
    question,
    answer: "New",
    version: "1",
    factId: p.factId,
  });
  expect(edit.facts[0].version).toBe(2);
  await expect(
    act("run", { confirm: p.digest, factId: p.factId }),
  ).rejects.toThrow(/confirm/);
  saveProject({ id: "other", name: "Work", archived: false, instructions: "" });
  await expect(act("view", { projectId: "other" })).rejects.toThrow(/outside/);
  db().prepare("UPDATE snapshots SET projectId='other'").run();
  expect((await act("view")).preview).toBeNull();
  db().prepare("UPDATE snapshots SET projectId='personal'").run();
  const invalid = await act("invalidate", { factId: p.factId, version: "2" });
  expect(invalid.preview).toBeNull();
  expect(invalid.facts[0]).toMatchObject({ version: 3, valid: 0 });
  expect(adapter).not.toHaveBeenCalled();
});
test("reminders are opt-in and project budgets block provider calls", async () => {
  const adapter = vi.spyOn(providers, "provider");
  const initial = (await act("save", { question, answer })).preview!;
  expect(initial.due).toBe(false);
  const policy = { interval: "1", daily: "1", maxInput: "200" };
  expect((await act("policy", policy)).preview?.due).toBe(true);
  for (const change of [{ daily: "0" }, { maxInput: "1" }]) {
    const p = (await act("policy", { ...policy, ...change })).preview!;
    expect(p.blocked).toMatch(/limit/);
    await expect(
      act("run", { factId: p.factId, confirm: p.digest }),
    ).rejects.toThrow(/limit/);
  }
  expect(adapter).not.toHaveBeenCalled();
});
