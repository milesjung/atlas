import { createHash, randomUUID } from "node:crypto";
import { navigation, navigate } from "./navigation";
import { db, transaction } from "./store";

// Stable integer keys let FTS delete by rowid. Project scoping always follows the
// current chat record, including after an archive or move.
function schema() {
  const d = db();
  if (
    !d.prepare("SELECT 1 FROM sqlite_schema WHERE name='search_keys'").get()
  ) {
    transaction(() =>
      d.exec(`
   CREATE TABLE search_keys (
    id INTEGER PRIMARY KEY, chat TEXT UNIQUE REFERENCES chats ON DELETE CASCADE,
    turn TEXT UNIQUE REFERENCES turns ON DELETE CASCADE, CHECK((chat IS NULL) <> (turn IS NULL))
   ) STRICT;
   CREATE VIRTUAL TABLE search_fts USING fts5(body, tokenize='unicode61 remove_diacritics 2');
   CREATE TABLE imported_chats (
    chatId TEXT PRIMARY KEY REFERENCES chats ON DELETE CASCADE, source TEXT NOT NULL
   ) STRICT;
   CREATE INDEX imported_source ON imported_chats(source);
   CREATE TRIGGER search_remove AFTER DELETE ON search_keys BEGIN
    DELETE FROM search_fts WHERE rowid=old.id;
   END;
   CREATE TRIGGER search_chat AFTER INSERT ON chats BEGIN
    INSERT INTO search_keys(chat) VALUES(new.id);
    INSERT INTO search_fts(rowid,body) VALUES(last_insert_rowid(),new.title);
   END;
   CREATE TRIGGER search_rename AFTER UPDATE OF title ON chats BEGIN
    UPDATE search_fts SET body=new.title WHERE rowid=(SELECT id FROM search_keys WHERE chat=new.id);
   END;
   CREATE TRIGGER search_turn AFTER INSERT ON turns WHEN new.status!='streaming' BEGIN
    INSERT INTO search_keys(turn) VALUES(new.id);
    INSERT INTO search_fts(rowid,body) VALUES(last_insert_rowid(),new.text);
   END;
   CREATE TRIGGER search_finish AFTER UPDATE OF status ON turns WHEN old.status='streaming' AND new.status!='streaming' BEGIN
    INSERT INTO search_keys(turn) VALUES(new.id);
    INSERT INTO search_fts(rowid,body) VALUES(last_insert_rowid(),new.text);
   END;
   INSERT INTO search_keys(chat) SELECT id FROM chats;
   INSERT INTO search_keys(turn) SELECT id FROM turns WHERE status!='streaming';
   INSERT INTO search_fts(rowid,body) SELECT k.id,coalesce(c.title,t.text) FROM search_keys k
    LEFT JOIN chats c ON c.id=k.chat LEFT JOIN turns t ON t.id=k.turn;
  `),
    );
  }
  return d;
}

function find(projectId: string, query: string, global: boolean) {
  if (typeof query !== "string" || query.length > 256)
    throw Error("Enter up to 256 characters.");
  const tokens = query.match(/[\p{L}\p{N}\p{M}]+/gu);
  if (!tokens) return [];
  const match = tokens.map((word) => '"' + word + '"*').join(" AND ");
  return schema()
    .prepare(
      `SELECT c.id AS chatId,c.title,p.id AS projectId,p.name AS project,k.turn AS turnId,
 snippet(search_fts,0,'','','…',16) AS excerpt
 FROM search_fts JOIN search_keys k ON k.id=search_fts.rowid
 LEFT JOIN turns t ON t.id=k.turn JOIN chats c ON c.id=coalesce(k.chat,t.chatId)
 JOIN projects p ON p.id=c.projectId WHERE search_fts MATCH ? AND p.archived=0 AND (? OR p.id=?)
 ORDER BY rank,c.updated DESC LIMIT 50`,
    )
    .all(match, +global, projectId);
}

type Message = {
  role: "user" | "assistant";
  text: string;
  created: number | null;
};
type Conversation = {
  source: string;
  title: string;
  messages: Message[];
  omitted: number;
};
function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
function exportedConversation(raw: unknown): Conversation {
  if (object(raw) && Array.isArray(raw.messages)) {
    const messages: Message[] = [];
    for (const entry of raw.messages) {
      if (!object(entry) || typeof entry.role !== "string")
        throw Error("Invalid message in transcript.");
      if (entry.role !== "user" && entry.role !== "assistant") continue;
      if (typeof entry.content !== "string" || entry.content.includes("\0"))
        throw Error("Expected text content.");
      if (entry.content.trim())
        messages.push({ role: entry.role, text: entry.content, created: null });
    }
    const source =
      "transcript:" +
      createHash("sha256").update(JSON.stringify(messages)).digest("hex");
    const title =
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim().slice(0, 240)
        : messages[0]?.text.slice(0, 72) || "Imported transcript";
    return {
      source,
      title,
      messages,
      omitted: raw.messages.length - messages.length,
    };
  }
  if (!object(raw) || !object(raw.mapping))
    throw Error("Expected a ChatGPT conversation mapping.");
  const id = raw.conversation_id ?? raw.id;
  if (typeof id !== "string" || !id.trim() || id.length > 512)
    throw Error("Missing conversation ID.");
  const messages: Message[] = [];
  const seen = new Set<string>();
  let key = raw.current_node;
  while (key !== null) {
    if (
      typeof key !== "string" ||
      !Object.hasOwn(raw.mapping, key) ||
      seen.has(key)
    )
      throw Error("Invalid current path in export.");
    seen.add(key);
    const node: unknown = raw.mapping[key];
    if (!object(node)) throw Error("Invalid conversation node.");
    key = node.parent;
    const m = node.message;
    if (m == null) continue;
    if (!object(m) || !object(m.author))
      throw Error("Invalid exported message.");
    const role = m.author.role;
    if (role !== "user" && role !== "assistant") continue;
    if (
      (object(m.metadata) && m.metadata.is_visually_hidden_from_conversation) ||
      (m.recipient && m.recipient !== "all")
    )
      continue;
    const content = m.content;
    if (!object(content) || content.content_type !== "text") continue;
    if (
      !Array.isArray(content.parts) ||
      content.parts.some((x) => typeof x !== "string")
    )
      throw Error("Invalid text message.");
    const text = content.parts.join("\n");
    if (text.includes("\0")) throw Error("Unsupported character in export.");
    if (!text.trim()) continue;
    const date =
      typeof m.create_time === "number"
        ? Math.round(m.create_time * 1000)
        : NaN;
    messages.push({
      role,
      text,
      created: Number.isSafeInteger(date) && date > 0 ? date : null,
    });
  }
  return {
    source: id,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? raw.title.trim().slice(0, 240)
        : "Imported conversation",
    messages: messages.reverse(),
    omitted: Object.keys(raw.mapping).length - messages.length,
  };
}

function imported(
  projectId: string,
  file: string,
  commit: boolean,
  expected: string,
) {
  if (typeof file !== "string" || Buffer.byteLength(file) > 32 * 1024 * 1024)
    throw Error("Select a JSON file up to 32 MiB.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(file);
  } catch {
    try {
      parsed = file
        .trim()
        .split(/\r?\n/)
        .filter((s) => s.trim())
        .map((s) => JSON.parse(s));
    } catch {
      throw Error("Select valid JSON or JSON Lines.");
    }
  }
  if (object(parsed)) parsed = [parsed];
  if (
    Array.isArray(parsed) &&
    parsed.length &&
    parsed.every((m) => object(m) && typeof m.role === "string")
  ) {
    parsed = [{ messages: parsed }];
  }
  if (!Array.isArray(parsed) || !parsed.length)
    throw Error("Expected a nonempty array of conversations.");
  const digest = createHash("sha256")
    .update(JSON.stringify([projectId, file]))
    .digest("hex");
  if (commit && digest !== expected)
    throw Error("Preview this file and project again.");
  const d = schema();
  const exists = d.prepare(
    "SELECT 1 FROM imported_chats i JOIN chats c ON i.chatId=c.id WHERE c.projectId=? AND i.source=?",
  );
  const seen = new Set<string>();
  const pending: Conversation[] = [];
  let duplicates = 0,
    empty = 0,
    omitted = 0,
    count = 0;
  for (const item of parsed) {
    const c = exportedConversation(item);
    if (!c.messages.length) {
      empty++;
      continue;
    }
    if (seen.has(c.source) || exists.get(projectId, c.source)) {
      duplicates++;
      continue;
    }
    seen.add(c.source);
    pending.push(c);
    count += c.messages.length;
    omitted += c.omitted;
  }
  if (!commit)
    return {
      digest,
      duplicates,
      empty,
      omitted,
      count,
      total: pending.length,
      titles: pending.slice(0, 4).map((c) => c.title),
    };
  if (!pending.length) throw Error("No new conversations to import.");
  return transaction(() => {
    const insert = d.prepare(
      "INSERT INTO turns(id,chatId,parent,role,text,status,created,route) VALUES(?,?,?,?,?,'completed',?,'import')",
    );
    const add = d.prepare(
      "INSERT INTO chats(id,projectId,title,updated) VALUES(?,?,?,?)",
    );
    const track = d.prepare(
      "INSERT INTO imported_chats(chatId,source) VALUES(?,?)",
    );
    const update = d.prepare("UPDATE chats SET head=? WHERE id=?");
    const now = Date.now();
    let first = "";
    for (const c of pending) {
      const chat = randomUUID();
      if (!first) first = chat;
      add.run(chat, projectId, c.title, c.messages.at(-1)?.created ?? now);
      track.run(chat, c.source);
      let parent: string | null = null;
      for (const m of c.messages) {
        const id = randomUUID();
        insert.run(id, chat, parent, m.role, m.text, m.created ?? now);
        parent = id;
      }
      update.run(parent, chat);
    }
    return { first, total: pending.length };
  });
}

export function searchAction(b: Record<string, string>): unknown {
  const { op, projectId } = b;
  // The project picker can search active projects, but cannot import or open
  // a conversation without an explicit project.
  if (op === "search" && b.scope === "all" && projectId === "")
    return find("", b.query, true);
  if (
    typeof projectId !== "string" ||
    !db()
      .prepare("SELECT 1 FROM projects WHERE id=? AND archived=0")
      .get(projectId)
  )
    throw Error("Project unavailable.");
  if (op === "open") {
    navigation();
    const branch = db()
      .prepare(
        `WITH RECURSIVE descendants(id) AS (
   SELECT t.id FROM turns t JOIN chats c ON c.id=t.chatId WHERE t.id=? AND c.id=? AND c.projectId=?
   UNION SELECT t.id FROM turns t JOIN descendants d ON t.parent=d.id WHERE t.chatId=?
  ) SELECT b.id,b.active FROM branches b JOIN descendants d ON b.head=d.id
    WHERE b.chatId=? AND b.archived=0 ORDER BY b.active DESC,b.rowid LIMIT 1`,
      )
      .get(b.turnId, b.chatId, projectId, b.chatId, b.chatId);
    if (!branch)
      throw Error("Message unavailable. Restore its branch before opening.");
    if (!branch.active)
      navigate({ op: "switch", chatId: b.chatId, branchId: String(branch.id) });
    return { switched: !branch.active };
  }
  if (op === "search") return find(projectId, b.query, b.scope === "all");
  if (op === "preview" || op === "commit")
    return imported(projectId, b.file, op === "commit", b.digest);
  throw Error("Unknown search action.");
}
