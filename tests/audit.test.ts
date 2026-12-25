import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import {
  begin,
  append,
  finish,
  db,
  workspace,
  saveProject,
} from "../src/server/store";
import { journal } from "../src/server/runs";
import { auditAction } from "../src/server/audit";
import * as providers from "../src/server/provider";
import { budget } from "../src/server/health";

let dir: string, chatId: string;
const finding = {
  kind: "changed direction",
  source: 1,
  evidence: "Use red now",
  reply: "red",
  note: "User changed from blue.",
};
function act(op: string, data: Record<string, string> = {}) {
  return auditAction({
    op,
    chatId,
    projectId: "personal",
    route: "mock",
    model: "review",
    ...data,
  });
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-audit-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  const d = journal();
  const turn = begin(
    {
      head: null,
      chatId: null,
      projectId: "personal",
      text: "Previously blue. Use red now.",
    },
    "key",
  );
  chatId = turn.chat.id;
  append(turn.assistant.id, "Use red.");
  finish(turn.assistant.id, "completed");
  d.prepare(
    "INSERT INTO snapshots(id,projectId,model,input) VALUES(?,'personal','original',?)",
  ).run(turn.assistant.id, JSON.stringify(turn.input));
});
afterEach(() => {
  db().close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
test("binds confirmation to the exact model, input and reply and isolates review costs", async () => {
  const before = workspace();
  const p = (await act("view")).preview!;
  const adapter = vi.spyOn(providers, "provider").mockResolvedValue({
    async *stream(input, _model, _signal, usage) {
      expect(input).toEqual(p.input);
      usage({ input: 101, output: 15, cached: 2 });
      yield JSON.stringify([finding]);
    },
  });
  const confirm = p.digest;
  await expect(act("run", { confirm, model: "another" })).rejects.toThrow(
    /confirm/,
  );
  expect(adapter).not.toHaveBeenCalled();
  const result = await act("run", { confirm });
  expect(result.recent[0]).toMatchObject({
    status: "completed",
    findings: [finding],
    usage: { input: 101, output: 15, cached: 2 },
  });
  expect(result.used).toBe(1);
  expect(workspace()).toEqual(before);
  expect(db().prepare("SELECT usage FROM snapshots").get()?.usage).toBeNull();
  await expect(act("run", { confirm })).rejects.toThrow(/Already/);
  expect(adapter).toHaveBeenCalledTimes(1);
});
test("prevents cross-project reads, stale reviews and over-budget sends", async () => {
  const adapter = vi.spyOn(providers, "provider");
  saveProject({ id: "other", name: "Work", instructions: "", archived: false });
  await expect(act("view", { projectId: "other" })).rejects.toThrow(/project/);
  expect(
    (await act("view", { route: "chatgpt", model: "original" })).preview
      ?.blocked,
  ).toMatch(/different/);
  const confirm = (await act("view")).preview!.digest;
  db().prepare("UPDATE turns SET text='changed' WHERE role='assistant'").run();
  await expect(act("run", { confirm })).rejects.toThrow(/confirm/);
  budget("personal", 1000, 950);
  const p = (await act("view")).preview!;
  await expect(act("run", { confirm: p.digest })).rejects.toThrow(/limit/);
  db().prepare("UPDATE snapshots SET projectId='other'").run();
  expect((await act("view")).preview).toBeNull();
  expect(adapter).not.toHaveBeenCalled();
});
test("rejects invented quotes, self-citations and unknown labels and counts attempts", async () => {
  const adapter = vi.spyOn(providers, "provider");
  for (const change of [
    { evidence: "fabricated" },
    { source: 2 },
    { kind: "other" },
  ]) {
    adapter.mockResolvedValueOnce({
      async *stream() {
        yield JSON.stringify([{ ...finding, ...change }]);
      },
    });
    const model = Object.keys(change)[0];
    const p = (await act("view", { model })).preview!;
    const view = await act("run", { model, confirm: p.digest });
    expect(view.recent[0]).toMatchObject({
      status: "invalid evidence",
      findings: [],
    });
  }
  const p = (await act("view")).preview!;
  await expect(act("run", { confirm: p.digest })).rejects.toThrow(/limit/);
  expect(adapter).toHaveBeenCalledTimes(3);
});
test("checks the reviewed snapshot again after provider discovery", async () => {
  let dispatched = false;
  vi.spyOn(providers, "provider").mockImplementationOnce(async () => {
    db()
      .prepare("UPDATE snapshots SET input=?")
      .run(JSON.stringify([{ role: "user", content: "Changed source" }]));
    return {
      async *stream() {
        dispatched = true;
        yield "[]";
      },
    };
  });
  const confirm = (await act("view")).preview!.digest;
  await expect(act("run", { confirm })).rejects.toThrow(/changed/);
  expect(dispatched).toBe(false);
  expect((await act("view")).used).toBe(0);
});
test("erasing a reviewed conversation removes findings and retains only usage against its quota", async () => {
  vi.spyOn(providers, "provider").mockResolvedValue({
    async *stream() {
      yield JSON.stringify([finding]);
    },
  });
  const p = (await act("view")).preview!;
  await act("run", { confirm: p.digest });
  db().prepare("DELETE FROM chats WHERE id=?").run(chatId);
  expect(db().prepare("SELECT count(*) AS n FROM audit_runs").get()?.n).toBe(0);
  const entries = db().prepare("SELECT * FROM check_usage").all();
  expect(entries).toHaveLength(1);
  expect(JSON.stringify(entries)).not.toContain(finding.note);
});
