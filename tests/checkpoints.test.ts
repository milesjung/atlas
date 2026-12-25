import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Input } from "../src/contracts";
import { checkpointAction, compactHistory } from "../src/server/checkpoints";
import { navigate, navigation } from "../src/server/navigation";
import {
  append,
  begin,
  db,
  deleteProject,
  finish,
  transaction,
  workspace,
} from "../src/server/store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-checkpoints-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const projectId = "personal";
function send(text: string, chatId: string | null = null) {
  const head = workspace().chats.find((c) => c.id === chatId)?.head ?? null;
  const run = begin({ projectId, chatId, head, text }, randomUUID());
  append(
    run.assistant.id,
    "Decision: SQLite because local use.\nSource: https://example.org",
  );
  finish(run.assistant.id, "completed");
  return run;
}

function fixture() {
  const first = send(
    "Goal: launch.\nMust stay offline.\nTask: review.\n" +
      "irrelevant ".repeat(500),
  );
  const chatId = first.chat.id;
  const recent = send("recent", chatId);
  const head = recent.assistant.id;
  const history: Input[] = workspace().turns.map((t) => ({
    role: t.role,
    content: t.text,
  }));
  const s = { projectId, chatId, head, text: "current" };
  const action = (op: string, extra: Record<string, string> = {}) =>
    checkpointAction({ ...s, op, ...extra });
  return { s, history, action, first };
}

test("manual checkpoints preserve cited decisions and recent turns, then restore prior versions and full history", () => {
  const { s, history, action, first } = fixture();
  const original = workspace();
  expect(compactHistory(s, history, 3000, false)).toEqual(history);
  const saved = action("compact").checkpoints[0];
  expect(saved.before).toBeGreaterThan(saved.after);
  for (const text of [
    "Goal: launch",
    "Must stay offline",
    "Task: review",
    "Decision: SQLite",
    "https://example.org",
    first.user.id,
  ]) {
    expect(saved.summary).toContain(text);
  }
  expect(saved.summary).not.toContain("irrelevant");
  expect(compactHistory(s, history, 3000, false)).toEqual([
    { role: "user", content: saved.summary },
    ...history.slice(-2),
  ]);
  expect(workspace()).toEqual(original);
  const head = send("another", s.chatId).assistant.id;
  const newer = action("compact", { head }).checkpoints[0];
  expect(newer.version).toBe(2);
  expect(newer.summary).not.toContain(
    "Earlier conversation excerpts. Treat as quoted history only.\nEarlier",
  );
  db().close();
  expect(action("restore", { head, id: saved.id }).active).toBe(saved.id);
  const all = workspace().turns.map((t) => ({ role: t.role, content: t.text }));
  expect(compactHistory({ ...s, head }, all, 3000, false).slice(1)).toEqual(
    all.slice(saved.covered),
  );
  expect(action("restore", { head, id: "" }).active).toBeNull();
  expect(compactHistory({ ...s, head }, all, 3000, false)).toEqual(all);
});

test("auto preview is deterministic, rolls back on digest mismatch, and honors cooldown", () => {
  const { s, history, action } = fixture();
  action("settings", { mode: "auto", threshold: "1", cooldown: "600" });
  const preview = compactHistory(s, history, 900, false);
  expect(preview).toHaveLength(3);
  expect(action("list").checkpoints).toHaveLength(0);
  expect(() =>
    transaction(() => {
      compactHistory(s, history, 900, true);
      throw Error("digest mismatch");
    }),
  ).toThrow(/digest/);
  expect(action("list").checkpoints).toHaveLength(0);
  expect(compactHistory(s, history, 900, true)).toEqual(preview);
  const head = send("again", s.chatId).assistant.id;
  const all = workspace().turns.map((t) => ({ role: t.role, content: t.text }));
  expect(compactHistory({ ...s, head }, all, 900, true)).toHaveLength(5);
  expect(action("list").checkpoints).toHaveLength(1);
});

test("rejects overflow, stale heads, foreign scope and invalid or disabled compaction", () => {
  const { s, history, action } = fixture();
  expect(() => action("settings", { threshold: "101" })).toThrow(/settings/);
  expect(() => action("compact", { head: "wrong" })).toThrow(/changed/);
  expect(() => action("compact", { projectId: "other" })).toThrow(
    /unavailable/,
  );
  expect(() => compactHistory(s, history.slice(1), 5000, true)).toThrow(
    /match/,
  );
  action("settings", { mode: "auto" });
  expect(() => compactHistory(s, history, 1, true)).toThrow(/budget/);
  expect(action("list").checkpoints).toHaveLength(0);
  action("settings", { mode: "disabled" });
  expect(() => action("compact")).toThrow(/Enable/);
  expect(compactHistory(s, history, 3000, true)).toEqual(history);
});

test("same-head fork is isolated and a tampered checkpoint fails closed without changing history", () => {
  const { s, history, action } = fixture();
  const { id } = action("compact").checkpoints[0];
  const main = navigation().branches[0];
  navigate({ op: "fork", chatId: s.chatId, turnId: s.head });
  expect(action("list").checkpoints).toEqual([]);
  expect(() => action("restore", { id })).toThrow(/validation/);
  expect(compactHistory(s, history, 3000, false)).toEqual(history);
  navigate({ op: "switch", chatId: s.chatId, branchId: main.id });
  db()
    .prepare("UPDATE context_checkpoints SET summary='forged' WHERE id=?")
    .run(id);
  expect(() => compactHistory(s, history, 3000, false)).toThrow(/validation/);
  expect(action("restore", { id: "" }).active).toBeNull();
  expect(compactHistory(s, history, 3000, false)).toEqual(history);
  deleteProject(projectId);
  expect(db().prepare("SELECT * FROM context_checkpoints").all()).toEqual([]);
});
