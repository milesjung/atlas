import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { included, navigate, navigation } from "../src/server/navigation";
import {
  append,
  begin,
  db,
  deleteChat,
  finish,
  workspace,
} from "../src/server/store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-navigation-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function send(text: string, chatId: string | null = null) {
  const head = workspace().chats.find((c) => c.id === chatId)?.head ?? null;
  const run = begin(
    { projectId: "personal", chatId, head, text },
    randomUUID(),
  );
  append(run.assistant.id, `Answer to ${text}`);
  finish(run.assistant.id, "completed");
  return run;
}

test("backfills old chats, synchronizes new ones and preserves sibling histories", () => {
  const first = send("first");
  const chatId = first.chat.id;
  const original = send("original", chatId);
  const [main] = navigation().branches;
  expect(main).toMatchObject({
    name: "Main",
    head: original.assistant.id,
    active: true,
  });
  navigate({
    op: "fork",
    chatId,
    turnId: first.assistant.id,
    name: "Alternative",
    excerpt: "to first",
  });
  const side = send("side", chatId);
  expect(side.input.map((i) => i.content)).toEqual([
    "first",
    "Answer to first",
    "side",
  ]);
  expect(included(chatId)[0].content).toContain("to first");
  const alternative = navigation().branches[1];
  expect(alternative).toMatchObject({
    origin: first.assistant.id,
    head: side.assistant.id,
    active: true,
  });
  navigate({ op: "switch", chatId, branchId: main.id });
  expect(included(chatId)).toEqual([]);
  expect(send("continue", chatId).input.map((i) => i.content)).toEqual([
    "first",
    "Answer to first",
    "original",
    "Answer to original",
    "continue",
  ]);
  db().close();
  navigate({ op: "switch", chatId, branchId: alternative.id });
  expect(workspace().chats[0].head).toBe(side.assistant.id);
  const second = send("second");
  expect(navigation().branches[2]).toMatchObject({
    chatId: second.chat.id,
    head: second.assistant.id,
  });
});

test("empty fork and attributed merge keep source intact, deleting chat cascades", () => {
  const first = send("source");
  const chatId = first.chat.id;
  const [main] = navigation().branches;
  navigate({ op: "fork", chatId, turnId: "" });
  const side = send("fresh", chatId);
  expect(side.input).toEqual([{ role: "user", content: "fresh" }]);
  const before = workspace().turns;
  navigate({ op: "merge", chatId, branchId: main.id, text: "Summary" });
  const after = workspace().turns;
  expect(after.slice(0, -1)).toEqual(before);
  expect(after.at(-1)).toMatchObject({
    parent: side.assistant.id,
    role: "user",
    route: "merge",
    text: `Merged from message ${first.assistant.id}\n\nSummary`,
  });
  expect(navigation().branches[0]).toEqual({ ...main, active: false });
  navigate({ op: "mark", chatId, turnId: first.user.id, kind: "pin" });
  deleteChat(chatId);
  expect(navigation()).toEqual({ branches: [], marks: [] });
  expect(db().prepare("SELECT * FROM merges").all()).toEqual([]);
  expect(db().prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

test("marks are independent and only explicit references change supplied context", () => {
  const first = send("one");
  const chatId = first.chat.id;
  const args = { op: "mark", chatId, turnId: first.assistant.id };
  navigate({ ...args, kind: "pin" });
  navigate({ ...args, kind: "bookmark", label: "Decision" });
  expect(included(chatId)).toEqual([]);
  navigate({ ...args, kind: "include" });
  expect(included(chatId)).toEqual([
    { role: "user", content: expect.stringContaining("Answer to one") },
  ]);
  expect(included(send("two").chat.id)).toEqual([]);
  navigate({ ...args, kind: "include" });
  navigate({ ...args, kind: "pin" });
  expect(navigation().marks).toEqual([
    { turnId: first.assistant.id, kind: "bookmark", label: "Decision" },
  ]);
  expect(included(chatId)).toEqual([]);
});

test("rejects cross-chat operations, invalid quotes and changes during a stream", () => {
  const a = send("a");
  const chatId = send("b").chat.id;
  const original = navigation();
  for (const op of ["fork", "mark", "merge"]) {
    expect(() =>
      navigate({ op, chatId, turnId: a.user.id, kind: "pin" }),
    ).toThrow(/unavailable/);
  }
  expect(() =>
    navigate({ op: "switch", chatId, branchId: original.branches[0].id }),
  ).toThrow(/unavailable/);
  expect(() =>
    navigate({
      op: "fork",
      chatId: a.chat.id,
      turnId: a.user.id,
      excerpt: "missing",
    }),
  ).toThrow(/Excerpt/);
  expect(navigation()).toEqual(original);
  begin(
    {
      projectId: "personal",
      chatId: a.chat.id,
      head: a.chat.head,
      text: "more",
    },
    "stream",
  );
  expect(() => navigate({ op: "fork", chatId: a.chat.id })).toThrow(
    /streaming/,
  );
});

test("inactive branches can be renamed, archived and restored without data loss", () => {
  const chatId = send("one").chat.id;
  const branchId = navigation().branches[0].id;
  const args = { chatId, branchId };
  expect(() => navigate({ ...args, op: "archive" })).toThrow(/Switch/);
  navigate({ op: "fork", chatId });
  navigate({ ...args, op: "rename", name: "First" });
  navigate({ ...args, op: "archive" });
  expect(() => navigate({ ...args, op: "switch" })).toThrow(/unarchived/);
  navigate({ ...args, op: "archive" });
  navigate({ ...args, op: "switch" });
  expect(navigation().branches[0]).toMatchObject({
    name: "First",
    active: true,
    archived: false,
  });
  expect(workspace().turns).toHaveLength(2);
});
test("selected references from a sibling cannot cross into main", () => {
  const a = send("base");
  const chatId = a.chat.id;
  const main = navigation().branches[0];
  navigate({ op: "fork", chatId, turnId: a.assistant.id });
  const b = send("private", chatId);
  navigate({ op: "mark", chatId, turnId: b.assistant.id, kind: "include" });
  expect(included(chatId)).toHaveLength(1);
  navigate({ op: "switch", chatId, branchId: main.id });
  expect(included(chatId)).toEqual([]);
});
