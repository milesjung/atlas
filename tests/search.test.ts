import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import {
  append,
  begin,
  db,
  deleteChat,
  finish,
  saveChat,
  saveProject,
  workspace,
} from "../src/server/store";
import { navigate, navigation } from "../src/server/navigation";
import { searchAction } from "../src/server/search";

let dir: string;
const work = { id: "work", name: "Work", instructions: "", archived: false };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "atlas-search-"));
  vi.stubEnv("ATLAS_DATA_DIR", dir);
  saveProject(work);
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
function find(query: string, scope = "project") {
  return searchAction({
    op: "search",
    projectId: "personal",
    query,
    scope,
  }) as { turnId: string | null }[];
}
test("backfills, indexes terminal turns, follows scope across renames and moves, removes deleted records", () => {
  const a = begin(
    { projectId: "personal", chatId: null, head: null, text: "Café moon" },
    "key",
  );
  expect(find("cafe moo")).toHaveLength(2);
  append(a.assistant.id, "plum");
  expect(find("plum")).toEqual([]);
  finish(a.assistant.id, "completed");
  expect(find("plum")[0].turnId).toBe(a.assistant.id);
  saveChat({ ...a.chat, title: "Grapes", projectId: "work" });
  expect(find("moon")).toEqual([]);
  expect(find("moon", "all")).toHaveLength(1);
  expect(find("grap", "all")).toHaveLength(1);
  expect(find('" OR *', "all")).toEqual([]);
  saveProject({ ...work, archived: true });
  expect(find("moon", "all")).toEqual([]);
  deleteChat(a.chat.id);
  expect(db().prepare("SELECT count(*) AS n FROM search_fts").get()?.n).toBe(0);
});
function msg(text: string, parent: string | null = null, role = "user") {
  return {
    parent,
    message: {
      author: { role },
      content: { content_type: "text", parts: [text] },
    },
  };
}
const conversation = {
  id: "x",
  title: "Export",
  current_node: "leaf",
  mapping: {
    root: msg("hidden", null, "system"),
    prompt: msg("question", "root"),
    leaf: msg("nectarine", "prompt", "assistant"),
    sibling: msg("other", "prompt", "assistant"),
  },
};
const base = {
  projectId: "personal",
  file: JSON.stringify([conversation, conversation]),
};
test("preview is local and read-only, imports current path once and opens matching branch", () => {
  navigation();
  const preview = searchAction({ ...base, op: "preview" }) as {
    digest: string;
  };
  expect(preview).toMatchObject({
    count: 2,
    duplicates: 1,
    omitted: 2,
    total: 1,
  });
  expect(workspace().chats).toHaveLength(0);
  const commit = { ...base, op: "commit", digest: preview.digest };
  expect(() => searchAction({ ...commit, projectId: "work" })).toThrow(
    /Preview/,
  );
  const { first } = searchAction(commit) as { first: string };
  expect(() => searchAction(commit)).toThrow(/No new/);
  const turns = workspace().turns;
  expect(turns.map((t) => t.text)).toEqual(["question", "nectarine"]);
  expect(turns[1].parent).toBe(turns[0].id);
  expect(find("nectarine")).toHaveLength(1);
  navigate({ op: "fork", chatId: first, turnId: turns[0].id });
  const open = {
    op: "open",
    projectId: "personal",
    chatId: first,
    turnId: turns[1].id,
  };
  expect(() => searchAction({ ...open, projectId: "work" })).toThrow(
    /unavailable/,
  );
  expect(searchAction(open)).toEqual({ switched: true });
  expect(workspace().chats[0].head).toBe(turns[1].id);
  expect(db().prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});
test("rejects cycles and missing nodes", () => {
  for (const parent of ["leaf", "missing"]) {
    const file = JSON.stringify([
      conversation,
      { ...conversation, mapping: { leaf: msg("bad", parent) } },
    ]);
    expect(() => searchAction({ ...base, file, op: "preview" })).toThrow(
      /Invalid current path/,
    );
  }
  expect(workspace().chats).toHaveLength(0);
});
test("indexes a ten-thousand message import and finds the exact historical turn", () => {
  const mapping = Object.fromEntries(
    Array.from({ length: 10000 }, (_, i) => [
      String(i),
      msg(
        "Message " + i + (i === 115 ? " basaltneedle" : ""),
        i ? String(i - 1) : null,
        i % 2 ? "assistant" : "user",
      ),
    ]),
  );
  const params = {
    projectId: "personal",
    file: JSON.stringify([
      { id: "long", title: "Long example", mapping, current_node: "9999" },
    ]),
  };
  const { digest } = searchAction({ ...params, op: "preview" }) as {
    digest: string;
  };
  searchAction({ ...params, op: "commit", digest });
  const hits = find("basaltneedle");
  expect(hits).toHaveLength(1);
  expect(workspace().turns).toHaveLength(10000);
  expect(
    db().prepare("SELECT text FROM turns WHERE id=?").get(hits[0].turnId)?.text,
  ).toBe("Message 115 basaltneedle");
});
test("transcripts import from JSON and JSON Lines without importing system privileges", () => {
  const rows = [
    { role: "system", content: "secret" },
    { role: "user", content: "reviewing" },
    { role: "assistant", content: "complete" },
  ];
  const file = rows.map((m) => JSON.stringify(m)).join("\n");
  const a = { projectId: "personal", file };
  const pre = searchAction({ ...a, op: "preview" }) as {
    count: number;
    digest: string;
  };
  expect(pre.count).toBe(2);
  searchAction({ ...a, op: "commit", digest: pre.digest });
  expect(workspace().turns.map((m) => m.text)).toEqual([
    "reviewing",
    "complete",
  ]);
  expect(
    searchAction({
      projectId: "personal",
      op: "preview",
      file: JSON.stringify({ messages: rows }),
    }),
  ).toMatchObject({ duplicates: 1 });
});

test("without a project only explicit global search is allowed", () => {
  const s = { projectId: "", op: "search", query: "iceberg", scope: "all" };
  const run = begin(
    { projectId: "work", chatId: null, head: null, text: "iceberg" },
    "session",
  );
  finish(run.assistant.id, "completed");
  expect(searchAction(s)).toHaveLength(2);
  for (const op of ["preview", "commit", "open"])
    expect(() => searchAction({ ...s, op })).toThrow("Project unavailable");
  expect(() => searchAction({ ...s, scope: "project" })).toThrow(
    "Project unavailable",
  );
  expect(() =>
    begin(
      { projectId: "", chatId: null, head: null, text: "invalid" },
      "missing",
    ),
  ).toThrow("Project unavailable");
  saveProject({ ...work, archived: true });
  expect(searchAction(s)).toEqual([]);
  expect(() =>
    begin(
      { projectId: "work", chatId: null, head: null, text: "invalid" },
      "archived",
    ),
  ).toThrow("Project unavailable");
});
