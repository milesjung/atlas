import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { desc, eq } from "drizzle-orm";
import {
  integer,
  QueryBuilder,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type {
  Chat,
  Input,
  Project,
  Selection,
  Turn,
  Workspace,
} from "../contracts";

const migrations = [
  `
  CREATE TABLE projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, instructions TEXT NOT NULL,
    archived INTEGER NOT NULL CHECK (archived IN (0,1))
  ) STRICT;
  INSERT INTO projects VALUES ('personal','Personal','',0);

  CREATE TABLE chats (
    id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
    title TEXT NOT NULL, updated INTEGER NOT NULL, head TEXT,
    FOREIGN KEY(id,head) REFERENCES turns(chatId,id) DEFERRABLE INITIALLY DEFERRED
  ) STRICT;
  CREATE INDEX chats_project ON chats(projectId,updated);

  CREATE TABLE turns (
    id TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats ON DELETE CASCADE,
    parent TEXT, role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    text TEXT NOT NULL, status TEXT NOT NULL CHECK (
      status IN ('streaming','completed','cancelled','failed','interrupted')
    ), created INTEGER NOT NULL, route TEXT NOT NULL,
    UNIQUE(chatId,id),
    CHECK(parent IS NULL OR parent <> id),
    FOREIGN KEY(chatId,parent) REFERENCES turns(chatId,id) DEFERRABLE INITIALLY DEFERRED
  ) STRICT;
  CREATE INDEX turns_parent ON turns(chatId,parent);
  CREATE UNIQUE INDEX active_chat ON turns(chatId) WHERE status='streaming';
  CREATE TABLE requests (
    key TEXT PRIMARY KEY, assistantId TEXT NOT NULL UNIQUE REFERENCES turns ON DELETE CASCADE
  ) STRICT;
`,
  `ALTER TABLE projects ADD COLUMN defaultModel TEXT NOT NULL DEFAULT '';`,
];

function atomic<T>(connection: DatabaseSync, fn: () => T): T {
  // Reusing a name is safe because SQLite resolves the innermost matching savepoint.
  const nested = connection.isTransaction;
  connection.exec(nested ? "SAVEPOINT atlas_nested" : "BEGIN IMMEDIATE");
  try {
    const result = fn();
    connection.exec(nested ? "RELEASE atlas_nested" : "COMMIT");
    return result;
  } catch (error) {
    if (connection.isTransaction) {
      connection.exec(
        nested ? "ROLLBACK TO atlas_nested; RELEASE atlas_nested" : "ROLLBACK",
      );
    }
    throw error;
  }
}

// Next may load multiple route bundles in the same server process. Recover once.
const server = globalThis as typeof globalThis & {
  atlasStore?: DatabaseSync;
  atlasLock?: DatabaseSync;
};
export function db(): DatabaseSync {
  if (server.atlasStore?.isOpen) return server.atlasStore;
  const dir = process.env.ATLAS_DATA_DIR || join(homedir(), ".atlas");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  server.atlasLock?.close();
  const lock = new DatabaseSync(join(dir, "owner.lock"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch {
    lock.close();
    throw Error("This workspace is open in another Atlas server.");
  }
  server.atlasLock = lock;
  const connection = new DatabaseSync(join(dir, "atlas.sqlite"));
  try {
    connection.exec(
      "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL",
    );
    atomic(connection, () => {
      const version = Number(
        connection.prepare("PRAGMA user_version").get()?.user_version,
      );
      if (version > migrations.length)
        throw new Error("Newer Atlas database. Upgrade Atlas to continue.");
      for (let i = version; i < migrations.length; i++) {
        connection.exec(migrations[i]);
        connection.exec(`PRAGMA user_version=${i + 1}`);
      }
      connection.exec(
        "UPDATE turns SET status='interrupted' WHERE status='streaming'",
      );
    });
    server.atlasStore = connection;
    return connection;
  } catch (error) {
    connection.close();
    lock.close();
    delete server.atlasLock;
    throw error;
  }
}

export function transaction<T>(fn: () => T): T {
  return atomic(db(), fn);
}

const projects = sqliteTable("projects", {
  id: text().primaryKey(),
  name: text().notNull(),
  instructions: text().notNull(),
  defaultModel: text().notNull(),
  archived: integer().notNull(),
});
const chats = sqliteTable("chats", {
  id: text().primaryKey(),
  projectId: text().notNull(),
  title: text().notNull(),
  updated: integer().notNull(),
  head: text(),
});
const turns = sqliteTable("turns", {
  id: text().primaryKey(),
  chatId: text().notNull(),
  parent: text(),
  role: text().$type<Turn["role"]>().notNull(),
  text: text().notNull(),
  status: text().$type<Turn["status"]>().notNull(),
  created: integer().notNull(),
  route: text().notNull(),
});

// Use Drizzle's standalone SQL builder with the synchronous Node SQLite driver.
const query = new QueryBuilder();
function read<T>(selection: {
  _: { result: T[] };
  toSQL(): { sql: string; params: unknown[] };
}): T[] {
  const { sql, params } = selection.toSQL();
  return db()
    .prepare(sql)
    .all(...(params as SQLInputValue[])) as T[];
}

export function workspace(): Workspace {
  return {
    projects: read(query.select().from(projects)).map((p) => ({
      ...p,
      archived: Boolean(p.archived),
    })),
    chats: read(query.select().from(chats).orderBy(desc(chats.updated))),
    turns: read(query.select().from(turns).orderBy(turns.created)),
  };
}

function project(id: string) {
  const [p] = read(query.select().from(projects).where(eq(projects.id, id)));
  if (!p || p.archived) throw new Error("Project unavailable");
  return p;
}

function chat(id: string) {
  const [c] = read(query.select().from(chats).where(eq(chats.id, id)));
  if (!c) throw new Error("Chat unavailable");
  if (
    db()
      .prepare("SELECT 1 FROM turns WHERE chatId=? AND status='streaming'")
      .get(id)
  ) {
    throw new Error("Chat is streaming");
  }
  return c;
}

export function saveProject(p: Project) {
  if (!p.id || !p.name.trim()) throw new Error("Project name and ID required");
  if (
    p.defaultModel !== undefined &&
    (typeof p.defaultModel !== "string" || p.defaultModel.length > 128)
  )
    throw Error("Invalid project model");
  db()
    .prepare(
      `INSERT INTO projects (id,name,instructions,archived,defaultModel) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name, instructions=excluded.instructions,
    archived=excluded.archived,defaultModel=excluded.defaultModel`,
    )
    .run(
      p.id,
      p.name.trim(),
      p.instructions,
      Number(p.archived),
      p.defaultModel || "",
    );
}

export function deleteProject(id: string) {
  transaction(() => {
    if (
      db()
        .prepare(
          `SELECT 1 FROM turns JOIN chats ON turns.chatId=chats.id
      WHERE projectId=? AND status='streaming'`,
        )
        .get(id)
    )
      throw new Error("Project is streaming");
    db().prepare("DELETE FROM projects WHERE id=?").run(id);
  });
}

export function saveChat(c: Chat) {
  transaction(() => {
    if (!c.title.trim()) throw new Error("Chat title required");
    chat(c.id);
    project(c.projectId);
    db()
      .prepare("UPDATE chats SET title=?,projectId=?,updated=? WHERE id=?")
      .run(c.title.trim(), c.projectId, Date.now(), c.id);
  });
}

export function deleteChat(id: string) {
  transaction(() => {
    chat(id);
    db().prepare("DELETE FROM chats WHERE id=?").run(id);
  });
}

function lineage(c: Chat): Input[] {
  const result: Input[] = [];
  if (!c.head) return result;
  const history = read(
    query.select().from(turns).where(eq(turns.chatId, c.id)),
  );
  const byId = new Map(history.map((t) => [t.id, t]));
  let cursor: string | null = c.head;
  while (cursor !== null) {
    const turn = byId.get(cursor);
    if (!turn) throw new Error("Invalid ancestry");
    byId.delete(cursor);
    if (turn.status === "completed")
      result.push({ role: turn.role, content: turn.text });
    cursor = turn.parent;
  }
  return result.reverse();
}

export function begin(s: Selection, key: string, route = "mock") {
  return transaction(() => {
    if (!s.text.trim() || !key.trim())
      throw new Error("Message and request key required");
    if (db().prepare("SELECT 1 FROM requests WHERE key=?").get(key))
      throw new Error("Duplicate request");
    const p = project(s.projectId);
    const now = Date.now();
    const c: Chat =
      s.chatId === null
        ? {
            id: randomUUID(),
            projectId: p.id,
            title: s.text.trim().replace(/\s+/g, " ").slice(0, 72),
            updated: now,
            head: null,
          }
        : chat(s.chatId);
    if (c.projectId !== p.id) throw new Error("Chat outside project");
    if (c.head !== s.head) throw new Error("Stale chat head");
    const input = lineage(c);
    if (p.instructions.trim())
      input.unshift({ role: "developer", content: p.instructions });
    input.push({ role: "user", content: s.text });

    if (s.chatId === null) {
      db()
        .prepare(
          "INSERT INTO chats (id,projectId,title,updated) VALUES (?,?,?,?)",
        )
        .run(c.id, p.id, c.title, now);
    }
    const user: Turn = {
      id: randomUUID(),
      chatId: c.id,
      parent: c.head,
      role: "user",
      text: s.text,
      status: "completed",
      created: now,
      route,
    };
    const assistant: Turn = {
      ...user,
      id: randomUUID(),
      parent: user.id,
      role: "assistant",
      text: "",
      status: "streaming",
    };
    const insert = db()
      .prepare(`INSERT INTO turns (id,chatId,parent,role,text,status,created,route)
      VALUES (?,?,?,?,?,?,?,?)`);
    for (const t of [user, assistant])
      insert.run(
        t.id,
        t.chatId,
        t.parent,
        t.role,
        t.text,
        t.status,
        t.created,
        t.route,
      );
    db()
      .prepare("INSERT INTO requests (key,assistantId) VALUES (?,?)")
      .run(key, assistant.id);
    db()
      .prepare("UPDATE chats SET head=?,updated=? WHERE id=?")
      .run(assistant.id, now, c.id);
    return {
      chat: { ...c, head: assistant.id, updated: now },
      user,
      assistant,
      input,
    };
  });
}

export function append(id: string, delta: string) {
  return (
    db()
      .prepare(
        "UPDATE turns SET text=text || ? WHERE id=? AND status='streaming'",
      )
      .run(delta, id).changes === 1
  );
}

export function finish(id: string, status: Turn["status"]) {
  if (status === "streaming") throw new Error("Terminal status required");
  return (
    db()
      .prepare("UPDATE turns SET status=? WHERE id=? AND status='streaming'")
      .run(status, id).changes === 1
  );
}
