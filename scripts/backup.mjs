// Offline only. Checksums detect corruption. Restore only trusted Atlas exports.
import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  copyFileSync,
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

const database = "atlas.sqlite";
const hashPattern = /^[a-f0-9]{64}$/;
const info = (path) => lstatSync(path, { throwIfNoEntry: false });
function directory(path) {
  if (!info(path)?.isDirectory())
    throw Error("Expected a local directory without symlinks.");
}
function file(path) {
  if (!info(path)?.isFile())
    throw Error("Missing file or symlink in archive or workspace.");
}
function absolute(path) {
  if (!isAbsolute(path) || path.split(sep).includes(".."))
    throw Error("Use absolute paths without traversal.");
  let p = resolve(path);
  // macOS provides /tmp and /var as standard aliases to private directories.
  if (process.platform === "darwin" && /^\/(tmp|var)(\/|$)/.test(p))
    p = "/private" + p;
  for (
    let parent = dirname(p);
    parent !== dirname(parent);
    parent = dirname(parent)
  )
    directory(parent);
  return p;
}
function checksum(path) {
  file(path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  const hash = createHash("sha256"),
    buffer = Buffer.alloc(1024 * 1024);
  try {
    for (let n; (n = readSync(fd, buffer)) > 0;)
      hash.update(buffer.subarray(0, n));
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}
function copy(source, dest) {
  file(source);
  copyFileSync(source, dest, constants.COPYFILE_EXCL);
  chmodSync(dest, 0o600);
}
function exactNames(root, names) {
  directory(root);
  const actual = readdirSync(root);
  const allowed = new Set(names);
  if (
    actual.length !== allowed.size ||
    actual.some((name) => !allowed.has(name))
  )
    throw Error("Unexpected or missing archive files.");
}
function has(d, table) {
  return !!d
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(table);
}
function check(d, scope) {
  if (
    d.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
    d.prepare("PRAGMA foreign_key_check").get()
  )
    throw Error("Database integrity check failed.");
  if (!has(d, "projects") || !has(d, "chats") || !has(d, "turns"))
    throw Error("Expected an Atlas database.");
  if (scope !== null) {
    const rows = d.prepare("SELECT id FROM projects").all();
    if (rows.length !== 1 || rows[0].id !== scope)
      throw Error("Invalid project scope.");
  }
}

function prune(d, scope) {
  if (!d.prepare("SELECT 1 FROM projects WHERE id=?").get(scope))
    throw Error("Project unavailable.");
  // All changes here affect only a private scratch database. A final VACUUM
  // writes the export after replacing FTS segments and planner samples.
  d.exec("PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; BEGIN IMMEDIATE");
  if (has(d, "workflows"))
    d.prepare(
      "UPDATE workflows SET status='interrupted' WHERE projectId<>? AND status IN ('running','paused')",
    ).run(scope);
  d.prepare("DELETE FROM projects WHERE id<>?").run(scope);
  if (has(d, "snapshots")) {
    if (
      d
        .prepare("PRAGMA table_info(snapshots)")
        .all()
        .some((c) => c.name === "projectId")
    )
      d.prepare("DELETE FROM snapshots WHERE projectId IS NOT ?").run(scope);
    else d.exec("DELETE FROM snapshots");
  }
  if (has(d, "file_index"))
    d.exec(`
  DELETE FROM file_index;
  INSERT INTO file_index(rowid,body) SELECT rowid,body FROM file_versions;`);
  if (has(d, "search_fts"))
    d.exec(`
  DELETE FROM search_fts;
  INSERT INTO search_fts(rowid,body) SELECT k.id,coalesce(c.title,t.text) FROM search_keys k
   LEFT JOIN chats c ON c.id=k.chat LEFT JOIN turns t ON t.id=k.turn;`);
  for (const stat of ["sqlite_stat1", "sqlite_stat4"])
    if (has(d, stat)) d.exec("DELETE FROM " + stat);
  d.exec("COMMIT");
  check(d, scope);
}

function inspect(root, scope) {
  const path = join(root, database);
  file(path);
  const d = new DatabaseSync(path, { readOnly: true });
  try {
    check(d, scope);
    const blobs = new Map();
    if (has(d, "file_versions")) {
      for (const { sha256, size } of d
        .prepare("SELECT DISTINCT sha256,size FROM file_versions")
        .all()) {
        if (
          !hashPattern.test(sha256) ||
          !Number.isSafeInteger(size) ||
          size < 0 ||
          size > 8 * 1024 * 1024 ||
          (blobs.has(sha256) && blobs.get(sha256) !== size)
        )
          throw Error("Invalid blob metadata.");
        blobs.set(sha256, size);
      }
    }
    return blobs;
  } finally {
    d.close();
  }
}

function transferBlobs(from, to, blobs, strict) {
  const source = join(from, "blobs"),
    dest = join(to, "blobs");
  if (strict) exactNames(source, blobs.keys());
  if (blobs.size) directory(source);
  mkdirSync(dest, { mode: 0o700 });
  for (const [name, size] of blobs) {
    const target = join(dest, name);
    const origin = join(source, name);
    file(origin);
    if (info(origin).size !== size) throw Error("Blob size mismatch.");
    copy(origin, target);
    if (checksum(target) !== name) throw Error("Blob checksum mismatch.");
  }
}

function backup(root, out, scope) {
  directory(root);
  const path = join(root, database),
    owner = join(root, "owner.lock");
  file(path);
  for (const item of [
    owner,
    owner + "-journal",
    owner + "-wal",
    owner + "-shm",
    path + "-wal",
    path + "-shm",
    path + "-journal",
  ])
    if (info(item)) file(item);
  const lock = new DatabaseSync(owner);
  try {
    try {
      lock.exec("BEGIN EXCLUSIVE");
    } catch {
      throw Error("Close Atlas before backing up this workspace.");
    }
    const scratch = mkdtempSync(join(root, ".atlas-snapshot-"));
    try {
      const dest = join(out, database);
      const temp = join(scratch, database);
      const source = new DatabaseSync(path, { readOnly: true });
      try {
        check(source, null);
        source.prepare("VACUUM INTO ?").run(temp);
      } finally {
        source.close();
      }
      const snapshot = new DatabaseSync(temp);
      try {
        snapshot.exec("PRAGMA journal_mode=DELETE");
        if (scope !== null) prune(snapshot, scope);
        snapshot.prepare("VACUUM INTO ?").run(dest);
      } finally {
        snapshot.close();
      }
      chmodSync(dest, 0o600);
      const blobs = inspect(out, scope);
      transferBlobs(root, out, blobs, false);
      const manifest = {
        format: "atlas-1",
        projectId: scope,
        sha256: checksum(dest),
        blobs: blobs.size,
      };
      writeFileSync(
        join(out, "manifest.json"),
        JSON.stringify(manifest) + "\n",
        { flag: "wx", mode: 0o600 },
      );
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } finally {
    lock.close();
  }
}

function restore(root, out) {
  exactNames(root, [database, "manifest.json", "blobs"]);
  const path = join(root, "manifest.json");
  file(path);
  if (info(path).size > 65536) throw Error("Invalid manifest size.");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (
    manifest?.format !== "atlas-1" ||
    !hashPattern.test(manifest.sha256) ||
    (manifest.projectId !== null && typeof manifest.projectId !== "string")
  )
    throw Error("Invalid manifest.");
  const dest = join(out, database);
  copy(join(root, database), dest);
  if (checksum(dest) !== manifest.sha256)
    throw Error("Database checksum mismatch.");
  const blobs = inspect(out, manifest.projectId);
  if (manifest.blobs !== blobs.size) throw Error("Incorrect blob count.");
  transferBlobs(root, out, blobs, true);
}

function main([op, a, b, ...rest]) {
  if (rest.length || !a || !(op === "backup" || (op === "restore" && b)))
    throw Error(
      "Usage: node scripts/backup.mjs backup /new-directory [projectId] | restore /backup /new-data-directory",
    );
  const exporting = op === "backup";
  const root = absolute(
    exporting
      ? resolve(process.env.ATLAS_DATA_DIR || join(homedir(), ".atlas"))
      : a,
  );
  const dest = absolute(exporting ? a : b);
  if (info(dest) || dest.startsWith(root + sep))
    throw Error("Use a new directory outside the source.");
  const stage = mkdtempSync(join(dirname(dest), ".atlas-stage-"));
  try {
    if (exporting) backup(root, stage, b ?? null);
    else restore(root, stage);
    if (info(dest)) throw Error("Destination already exists.");
    renameSync(stage, dest);
  } finally {
    if (info(stage)) rmSync(stage, { recursive: true, force: true });
  }
  console.log(exporting ? "Atlas backup verified." : "Atlas restore verified.");
}
try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
