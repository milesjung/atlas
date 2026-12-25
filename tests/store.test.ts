import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  append,
  begin,
  db,
  deleteChat,
  deleteProject,
  finish,
  saveChat,
  saveProject,
  transaction,
  workspace,
} from "../src/server/store";

const first = {
  projectId: "personal",
  chatId: null,
  head: null,
  text: "First message",
};
const work = {
  id: "work",
  name: "Work",
  instructions: "Use bullet points",
  archived: false,
};
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-store-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

test("restart keeps the active path and interrupts only unfinished output", () => {
  const a = begin(first, "a");
  append(a.assistant.id, "One");
  append(a.assistant.id, " answer");
  finish(a.assistant.id, "completed");
  const b = begin(
    { ...first, chatId: a.chat.id, head: a.chat.head, text: "More" },
    "b",
    "other",
  );
  append(b.assistant.id, "Partial");
  db().close();
  expect(workspace().turns).toEqual([
    a.user,
    { ...a.assistant, status: "completed", text: "One answer" },
    b.user,
    { ...b.assistant, status: "interrupted", text: "Partial", route: "other" },
  ]);
  expect(workspace().chats).toEqual([b.chat]);
  expect(() => begin(first, "a")).toThrow(/Duplicate/);
  expect(db().prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

test("stale, concurrent and duplicate sends cannot create extra turns", () => {
  const a = begin(first, "a");
  const next = { ...first, chatId: a.chat.id, head: a.chat.head };
  expect(() => begin(next, "b")).toThrow(/streaming/);
  expect(() => deleteChat(a.chat.id)).toThrow(/streaming/);
  expect(() => deleteProject(first.projectId)).toThrow(/streaming/);
  finish(a.assistant.id, "completed");
  expect(() => begin({ ...next, head: null }, "b")).toThrow(/Stale/);
  expect(() => begin(first, "a")).toThrow(/Duplicate/);
  expect(workspace().turns).toHaveLength(2);
  expect(begin(next, "b").user.parent).toBe(a.assistant.id);
});

test.each(["cancelled", "failed"] as const)(
  "preserves %s text outside context and finalizes once",
  (status) => {
    const a = begin(first, "a");
    append(a.assistant.id, "partial");
    expect(finish(a.assistant.id, status)).toBe(true);
    expect(finish(a.assistant.id, "completed")).toBe(false);
    expect(append(a.assistant.id, "late")).toBe(false);
    const b = begin(
      { ...first, chatId: a.chat.id, head: a.chat.head, text: "New" },
      "b",
    );
    expect(b.input.map((i) => i.content)).toEqual([first.text, "New"]);
    expect(workspace().turns[1]).toMatchObject({ status, text: "partial" });
  },
);

test("isolates projects and replaces instructions on explicit move without changing history", () => {
  saveProject(work);
  const a = begin(first, "a");
  append(a.assistant.id, "Answer");
  finish(a.assistant.id, "completed");
  const next = {
    projectId: work.id,
    chatId: a.chat.id,
    head: a.chat.head,
    text: "Next",
  };
  expect(() => begin(next, "b")).toThrow(/outside project/);
  saveChat({ ...a.chat, projectId: work.id, title: "Moved", head: null });
  deleteProject(first.projectId);
  expect(workspace().chats[0]).toMatchObject({
    title: "Moved",
    head: a.assistant.id,
  });
  const b = begin(next, "b");
  expect(b.input).toEqual([
    { role: "developer", content: work.instructions },
    { role: "user", content: first.text },
    { role: "assistant", content: "Answer" },
    { role: "user", content: "Next" },
  ]);
  finish(b.assistant.id, "completed");
  saveProject({ ...work, archived: true });
  expect(() => begin({ ...next, head: b.chat.head }, "c")).toThrow(
    /unavailable/,
  );
  deleteProject(work.id);
  expect(workspace()).toEqual({ projects: [], chats: [], turns: [] });
});

test("rolls back the entire request when its final write fails", () => {
  db().exec(
    "CREATE TRIGGER fail BEFORE UPDATE ON chats BEGIN SELECT RAISE(ABORT,'simulated'); END",
  );
  expect(() => begin(first, "a")).toThrow(/simulated/);
  expect(workspace()).toMatchObject({ chats: [], turns: [] });
  db().exec("DROP TRIGGER fail");
  expect(begin(first, "a").user.text).toBe(first.text);
});

test("a request and its snapshot can share an outer transaction", () => {
  expect(() =>
    transaction(() => {
      const a = begin(first, "a", "chatgpt");
      append(a.assistant.id, "Answer");
      finish(a.assistant.id, "completed");
      throw new Error("snapshot failed");
    }),
  ).toThrow(/snapshot failed/);
  expect(workspace().turns).toEqual([]);
  transaction(() => {
    const a = begin(first, "a", "chatgpt");
    expect(() =>
      transaction(() => {
        append(a.assistant.id, "discarded");
        throw new Error("discard");
      }),
    ).toThrow(/discard/);
    append(a.assistant.id, "Accepted");
    finish(a.assistant.id, "completed");
  });
  expect(workspace().turns).toMatchObject([
    { route: "chatgpt" },
    { route: "chatgpt", text: "Accepted", status: "completed" },
  ]);
});
test("project model preference survives a restart and stays local to its project", () => {
  saveProject({ ...work, defaultModel: "example-model" });
  db().close();
  expect(workspace().projects.find((p) => p.id === work.id)?.defaultModel).toBe(
    "example-model",
  );
  expect(
    workspace().projects.find((p) => p.id === "personal")?.defaultModel,
  ).toBe("");
});
