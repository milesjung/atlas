import { test, expect, vi } from "vitest";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { db, saveProject, begin, finish } from "../src/server/store";
import { fileAction } from "../src/server/files";
import { navigation } from "../src/server/navigation";
import { searchAction } from "../src/server/search";

test("a project snapshot restores only referenced data and rejects tampering", async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-backup-"));
  const archive = join(dir, "archive"),
    restore = join(dir, "restore");
  vi.stubEnv("ATLAS_DATA_DIR", join(dir, "source"));
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/backup.mjs", ...args], {
      encoding: "utf8",
    });
  try {
    saveProject({
      id: "other",
      name: "Other",
      instructions: "HiddenProjectSecret",
      archived: false,
    });
    navigation();
    for (const projectId of ["personal", "other"]) {
      const text = projectId === "personal" ? "Reading" : "HiddenProjectSecret";
      const r = begin({ projectId, chatId: null, head: null, text }, projectId);
      finish(r.assistant.id, "completed");
      await fileAction({
        op: "upload",
        projectId,
        name: "note.txt",
        base64: Buffer.from(text).toString("base64"),
        source: "",
        tag: "",
        mime: "text/plain",
      });
    }
    searchAction({ op: "search", projectId: "personal", query: "Reading" });
    db().close();
    const host = globalThis as typeof globalThis & { atlasLock?: DatabaseSync };
    host.atlasLock?.close();
    delete host.atlasLock;
    const result = run("backup", archive, "personal");
    expect(result.status, result.stderr).toBe(0);
    expect(
      readFileSync(join(archive, "atlas.sqlite")).includes(
        "HiddenProjectSecret",
      ),
    ).toBe(false);
    const restored = run("restore", archive, restore);
    expect(restored.status, restored.stderr).toBe(0);
    const d = new DatabaseSync(join(restore, "atlas.sqlite"), {
      readOnly: true,
    });
    expect(d.prepare("SELECT name FROM projects").all()).toEqual([
      { name: "Personal" },
    ]);
    expect(
      d
        .prepare("SELECT body FROM search_fts WHERE search_fts MATCH 'Reading'")
        .all(),
    ).toHaveLength(2);
    d.close();
    const blobs = join(archive, "blobs");
    expect(readdirSync(blobs)).toHaveLength(1);
    writeFileSync(join(blobs, readdirSync(blobs)[0]), "corrupted");
    expect(run("restore", archive, join(dir, "bad")).status).not.toBe(0);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
