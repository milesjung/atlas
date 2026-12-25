import { randomUUID } from "node:crypto";
import type { Branch, Input, Mark, Navigation } from "../contracts";
import { db, transaction } from "./store";

// Install triggers and backfill existing chats together, including databases
// opened by a Phase 1 server before navigation was first requested.
function schema() {
  const d = db();
  if (
    !d
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='trigger' AND name='atlas_branch_head'",
      )
      .get()
  ) {
    transaction(() =>
      d.exec(`
      CREATE TABLE IF NOT EXISTS branches (
        id TEXT PRIMARY KEY, chatId TEXT NOT NULL REFERENCES chats ON DELETE CASCADE,
        name TEXT NOT NULL, head TEXT, origin TEXT, excerpt TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
        archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
        CHECK(active + archived <= 1),
        FOREIGN KEY(chatId,head) REFERENCES turns(chatId,id),
        FOREIGN KEY(chatId,origin) REFERENCES turns(chatId,id)
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS active_branch ON branches(chatId) WHERE active=1;
      CREATE INDEX IF NOT EXISTS chat_branches ON branches(chatId);
      CREATE TABLE IF NOT EXISTS marks (
        turnId TEXT NOT NULL REFERENCES turns ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('bookmark','pin','include')),
        label TEXT NOT NULL, PRIMARY KEY(turnId,kind)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS merges (
        turnId TEXT PRIMARY KEY REFERENCES turns ON DELETE CASCADE,
        sourceId TEXT NOT NULL REFERENCES turns ON DELETE CASCADE
      ) STRICT;
      INSERT INTO branches(id,chatId,name,head)
        SELECT lower(hex(randomblob(16))),id,'Main',head FROM chats
        WHERE NOT EXISTS (SELECT 1 FROM branches WHERE chatId=chats.id);
      CREATE TRIGGER IF NOT EXISTS atlas_main_branch AFTER INSERT ON chats BEGIN
        INSERT INTO branches(id,chatId,name,head) VALUES(lower(hex(randomblob(16))),NEW.id,'Main',NEW.head);
      END;
      CREATE TRIGGER IF NOT EXISTS atlas_branch_head AFTER UPDATE OF head ON chats BEGIN
        UPDATE branches SET head=NEW.head WHERE chatId=NEW.id AND active=1;
      END;
    `),
    );
  }
  return d;
}

type Row = Omit<Branch, "active" | "archived"> & {
  active: number;
  archived: number;
};

export function navigation(): Navigation {
  const d = schema();
  const rows = d
    .prepare("SELECT * FROM branches ORDER BY rowid")
    .all() as Row[];
  return {
    branches: rows.map((b) => ({
      ...b,
      active: !!b.active,
      archived: !!b.archived,
    })),
    marks: d.prepare("SELECT * FROM marks ORDER BY rowid").all() as Mark[],
  };
}

export function included(chatId: string): Input[] {
  const d = schema();
  const inputs: Input[] = [];
  const branch = d
    .prepare("SELECT origin,excerpt FROM branches WHERE chatId=? AND active=1")
    .get(chatId);
  if (branch?.excerpt)
    inputs.push({
      role: "user",
      content: `Selected excerpt (${branch.origin}):\n${branch.excerpt}`,
    });
  const rows = d
    .prepare(
      `WITH RECURSIVE path(id) AS (SELECT head FROM chats WHERE id=? UNION ALL SELECT t.parent FROM turns t JOIN path p ON p.id=t.id) SELECT t.id,t.text FROM marks m JOIN turns t ON t.id=m.turnId
    WHERE t.id IN (SELECT id FROM path) AND t.status='completed' AND m.kind='include' ORDER BY m.rowid`,
    )
    .all(chatId);
  for (const row of rows)
    inputs.push({
      role: "user",
      content: `Selected reference (${row.id}):\n${row.text}`,
    });
  return inputs;
}

export function navigate(b: Record<string, string>): void {
  const d = schema();
  const { chatId, branchId, turnId, op } = b;
  transaction(() => {
    const chat = d
      .prepare(
        `SELECT c.head FROM chats c JOIN projects p ON c.projectId=p.id
      WHERE c.id=? AND p.archived=0`,
      )
      .get(chatId);
    if (!chat) throw Error("Chat unavailable");
    if (
      d
        .prepare("SELECT 1 FROM turns WHERE chatId=? AND status='streaming'")
        .get(chatId)
    ) {
      throw Error("Wait for streaming to finish");
    }
    function setHead(head: string | null) {
      d.prepare("UPDATE chats SET head=?,updated=? WHERE id=?").run(
        head,
        Date.now(),
        chatId,
      );
    }
    function source(id: string | null) {
      const turn = d
        .prepare("SELECT text,status FROM turns WHERE id=? AND chatId=?")
        .get(id, chatId);
      if (!turn) throw Error("Message unavailable in this chat");
      return turn;
    }
    const branch = branchId
      ? (d
          .prepare("SELECT * FROM branches WHERE id=? AND chatId=?")
          .get(branchId, chatId) as Row | undefined)
      : undefined;
    if (branchId && !branch) throw Error("Branch unavailable in this chat");
    switch (op) {
      case "fork": {
        const origin = turnId || null;
        const turn = origin ? source(origin) : null;
        const excerpt = b.excerpt || "";
        if (
          excerpt &&
          (!turn ||
            turn.status !== "completed" ||
            !String(turn.text).includes(excerpt))
        ) {
          throw Error("Excerpt must be part of the source message");
        }
        d.prepare(
          "UPDATE branches SET active=0 WHERE chatId=? AND active=1",
        ).run(chatId);
        d.prepare(
          "INSERT INTO branches(id,chatId,name,head,origin,excerpt) VALUES(?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          chatId,
          b.name?.trim() || "Side conversation",
          origin,
          origin,
          excerpt,
        );
        setHead(origin);
        return;
      }
      case "switch":
        if (!branch || branch.archived)
          throw Error("Choose an unarchived branch");
        d.prepare(
          "UPDATE branches SET active=0 WHERE chatId=? AND active=1",
        ).run(chatId);
        d.prepare("UPDATE branches SET active=1 WHERE id=?").run(branch.id);
        setHead(branch.head);
        return;
      case "archive":
        if (!branch || branch.active)
          throw Error("Switch to another branch before archiving");
        d.prepare("UPDATE branches SET archived=1-archived WHERE id=?").run(
          branch.id,
        );
        return;
      case "rename":
        if (!branch || !b.name?.trim()) throw Error("Branch and name required");
        d.prepare("UPDATE branches SET name=? WHERE id=?").run(
          b.name.trim(),
          branch.id,
        );
        return;
      case "mark": {
        const turn = source(turnId || null);
        if (!["bookmark", "pin", "include"].includes(b.kind))
          throw Error("Unknown mark");
        if (b.kind === "include" && turn.status !== "completed")
          throw Error("Incomplete message");
        const removed = d
          .prepare("DELETE FROM marks WHERE turnId=? AND kind=?")
          .run(turnId, b.kind);
        if (!removed.changes)
          d.prepare("INSERT INTO marks(turnId,kind,label) VALUES(?,?,?)").run(
            turnId,
            b.kind,
            b.label?.trim() || "",
          );
        return;
      }
      case "merge": {
        const sourceId = turnId || branch?.head || null;
        const turn = source(sourceId);
        if (turn.status !== "completed")
          throw Error("Incomplete source message");
        const text = `Merged from message ${sourceId}\n\n${b.text?.trim() || turn.text}`;
        const id = randomUUID();
        d.prepare(
          `INSERT INTO turns(id,chatId,parent,role,text,status,created,route)
          VALUES(?,?,?,'user',?,'completed',?,'merge')`,
        ).run(id, chatId, chat.head, text, Date.now());
        d.prepare("INSERT INTO merges(turnId,sourceId) VALUES(?,?)").run(
          id,
          sourceId,
        );
        setHead(id);
        return;
      }
      default:
        throw Error("Unknown navigation action");
    }
  });
}
