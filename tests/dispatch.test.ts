import { test, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db, workspace } from "../src/server/store";
import { sessionHeaders } from "../src/server/guard";
import { POST } from "../src/app/api/route";
import { assemble } from "../src/server/assemble";
import { budget } from "../src/server/health";
import { fileAction } from "../src/server/files";
import type { Resource } from "../src/contracts";
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "atlas-safety-"));
  vi.stubEnv("ATLAS_DATA_DIR", root);
});
afterEach(() => {
  db().close();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});
const origin = "http://127.0.0.1:39127";
function post(data: object, site = origin) {
  return POST(
    new Request(origin + "/api", {
      method: "POST",
      headers: {
        origin: site,
        host: "127.0.0.1:39127",
        cookie: sessionHeaders()["Set-Cookie"].split(";")[0],
      },
      body: JSON.stringify(data),
    }),
  );
}
test("cross-origin and stale sessions cannot dispatch", async () => {
  const msg = { action: "send", route: "chatgpt", generation: "invalid" };
  expect((await post(msg, "https://example.org")).status).toBe(403);
  expect((await post(msg)).status).toBe(400);
  expect(workspace().turns).toHaveLength(0);
});
test("explicit input cannot be truncated or omitted to fit", () => {
  const s = {
    chatId: null,
    head: null,
    projectId: "personal",
    text: "an explicit prompt",
  };
  expect(assemble(s, "Local mock", "mock").input).toEqual([
    { role: "user", content: s.text },
  ]);
  budget("personal", 1000, 999);
  expect(() => assemble(s, "Local mock", "mock")).toThrow(/budget/i);
});
test("stale file version blocks workflow before scheduler starts", async () => {
  const projectId = "personal";
  const [f] = (await fileAction({
    op: "upload",
    projectId,
    name: "notes.txt",
    base64: Buffer.from("first").toString("base64"),
    source: "",
    tag: "",
  })) as Resource[];
  const r = await post({
    action: "agents",
    op: "run",
    projectId,
    spec: { route: "mock", agents: [{ files: [f.id] }] },
    reviewed: { [f.id]: JSON.stringify([f.version + 1, f.mode, f.source]) },
  });
  expect((await r.json()).error).toMatch(/File changed/);
});
