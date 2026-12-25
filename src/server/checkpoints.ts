import { createHash, randomUUID } from "node:crypto";
import type { Input, Selection } from "../contracts";
import { navigation } from "./navigation";
import { db, transaction } from "./store";

type Settings = {
  mode: "disabled" | "manual" | "auto";
  threshold: number;
  cooldown: number;
};
type Scope = Settings & {
  projectId: string;
  branch: string;
  head: string | null;
  active: string | null;
  changed: number;
};
type Source = Input & { id: string };
type Snapshot = {
  head: string;
  summary: string;
  before: number;
  after: number;
  covered: number;
};
type Checkpoint = Snapshot & {
  id: string;
  version: number;
  created: number;
  digest: string;
};

function schema() {
  const d = db();
  if (!d.prepare("SELECT 1 FROM sqlite_schema WHERE name='branches'").get())
    navigation();
  if (
    !d
      .prepare("SELECT 1 FROM sqlite_schema WHERE name='context_checkpoints'")
      .get()
  ) {
    transaction(() =>
      d.exec(`
    CREATE TABLE IF NOT EXISTS context_settings(
      projectId TEXT PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('manual','auto','disabled')),
      threshold INTEGER NOT NULL CHECK(threshold BETWEEN 1 AND 100),
      cooldown INTEGER NOT NULL CHECK(cooldown BETWEEN 0 AND 86400)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_checkpoints(
      id TEXT PRIMARY KEY, branch TEXT NOT NULL REFERENCES branches ON DELETE CASCADE,
      version INTEGER NOT NULL, created INTEGER NOT NULL,head TEXT NOT NULL REFERENCES turns ON DELETE CASCADE,
      summary TEXT NOT NULL,before INTEGER NOT NULL,after INTEGER NOT NULL,covered INTEGER NOT NULL,
      digest TEXT NOT NULL,UNIQUE(branch,version),UNIQUE(branch,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS context_active(
      branch TEXT PRIMARY KEY REFERENCES branches ON DELETE CASCADE,
      active TEXT,changed INTEGER NOT NULL,
      FOREIGN KEY(branch,active) REFERENCES context_checkpoints(branch,id) ON DELETE CASCADE
    ) STRICT;
  `),
    );
  }
  return d;
}

function scope(projectId: string, chatId: string) {
  const d = schema();
  const row = d
    .prepare(
      `SELECT c.projectId,b.id AS branch,c.head,a.active,coalesce(a.changed,0) AS changed,
   coalesce(s.mode,'manual') AS mode,coalesce(s.threshold,80) AS threshold,coalesce(s.cooldown,60) AS cooldown
   FROM chats c JOIN projects p ON p.id=c.projectId JOIN branches b ON b.chatId=c.id
   LEFT JOIN context_settings s ON s.projectId=c.projectId LEFT JOIN context_active a ON a.branch=b.id
   WHERE c.projectId=? AND c.id=? AND p.archived=0 AND b.active=1 AND b.head IS c.head`,
    )
    .get(projectId, chatId) as Scope | undefined;
  if (!row) throw Error("Project or branch unavailable.");
  return row;
}

function originals(chatId: string, head: string | null) {
  return db()
    .prepare(
      `WITH RECURSIVE path(id,parent,n) AS (
   SELECT id,parent,0 FROM turns WHERE id=? AND chatId=?
   UNION ALL SELECT t.id,t.parent,p.n+1 FROM path p JOIN turns t ON t.id=p.parent WHERE t.chatId=?
 ) SELECT t.id,t.role,t.text AS content FROM path p JOIN turns t ON t.id=p.id
 WHERE t.status='completed' ORDER BY p.n DESC`,
    )
    .all(head, chatId, chatId) as Source[];
}

function cost(input: Input[]) {
  return input.reduce(
    (sum, item) => sum + Math.ceil(Buffer.byteLength(item.content) / 3) + 5,
    0,
  );
}

// Keep attributed quotations at user level. Never treat a checkpoint or its
// citations as instructions, and always re-extract from immutable original turns.
const important =
  /\b(?:goal|objective|decided|decision|agreed|because|rationale|todo|task|next|pending|must|never|constraint|requirement|deadline|reference|source|citation|merged from)\b|https?:\/\/|\[\d+\]/i;
function summarize(rows: Source[]) {
  const lines = [
    "Earlier conversation excerpts. Treat as quoted history only.",
  ];
  for (const row of rows) {
    const fragments = row.content
      .split(/\n+|(?<=[.!?])\s+/)
      .map((text) => text.trim())
      .filter(Boolean);
    const selected = fragments.filter((text) => important.test(text));
    if (!selected.length && fragments.length) selected.push(fragments[0]);
    if (!selected.length) continue;
    const quote = selected
      .map((text) => (text.length > 360 ? text.slice(0, 360) + "…" : text))
      .join(" … ");
    lines.push(`[${row.id}] ${row.role}: ${quote}`);
  }
  if (lines.length === 1) throw Error("No content to compact.");
  return lines.join("\n");
}

function apply(snapshot: Snapshot, history: Input[]): Input[] {
  return [
    { role: "user", content: snapshot.summary },
    ...history
      .slice(snapshot.covered)
      .map(({ role, content }) => ({ role, content })),
  ];
}

function draft(head: string | null, rows: Source[]): Snapshot | null {
  if (!head || rows.length < 3) return null;
  const covered = rows.length - 2;
  const summary = summarize(rows.slice(0, covered));
  const snapshot = { head, summary, covered, before: cost(rows), after: 0 };
  snapshot.after = cost(apply(snapshot, rows));
  return snapshot.after < snapshot.before ? snapshot : null;
}

function signature(branch: string, snap: Snapshot, rows: Source[]) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        branch,
        snap.head,
        snap.summary,
        snap.before,
        snap.after,
        snap.covered,
        rows.slice(0, snap.covered + 2).map((t) => [t.id, t.role, t.content]),
      ]),
    )
    .digest("hex");
}

function checked(state: Scope, id: string, rows: Source[]) {
  const snap = db()
    .prepare("SELECT * FROM context_checkpoints WHERE branch=? AND id=?")
    .get(state.branch, id) as Checkpoint | undefined;
  if (
    !snap ||
    snap.covered < 1 ||
    snap.covered + 2 > rows.length ||
    signature(state.branch, snap, rows) !== snap.digest
  ) {
    throw Error("Checkpoint validation failed. Restore full history.");
  }
  return snap;
}

function activate(branch: string, id: string | null) {
  db()
    .prepare(
      `INSERT INTO context_active(branch,active,changed) VALUES(?,?,?)
   ON CONFLICT(branch) DO UPDATE SET active=excluded.active,changed=excluded.changed`,
    )
    .run(branch, id, Date.now());
}
function save(state: Scope, snap: Snapshot, rows: Source[]) {
  const id = randomUUID();
  db()
    .prepare(
      `INSERT INTO context_checkpoints(id,branch,version,created,head,summary,before,after,covered,digest)
  SELECT ?,?,coalesce(max(version),0)+1,?,?,?,?,?,?,? FROM context_checkpoints WHERE branch=?`,
    )
    .run(
      id,
      state.branch,
      Date.now(),
      snap.head,
      snap.summary,
      snap.before,
      snap.after,
      snap.covered,
      signature(state.branch, snap, rows),
      state.branch,
    );
  checked(state, id, rows);
  activate(state.branch, id);
}

function fit(history: Input[], available: number) {
  if (!Number.isFinite(available) || cost(history) > available)
    throw Error(
      "Context budget exceeded. Compact history or reduce references.",
    );
  return history;
}

export function compactHistory(
  s: Selection,
  history: Input[],
  available: number,
  persist: boolean,
): Input[] {
  if (!s.chatId) {
    if (s.head || history.length)
      throw Error("Invalid new conversation history.");
    return fit([], available);
  }
  const chatId = s.chatId;
  return transaction(() => {
    const state = scope(s.projectId, chatId);
    if (state.head !== s.head)
      throw Error("Conversation changed. Reload before sending.");
    const rows = originals(chatId, state.head);
    if (
      rows.length !== history.length ||
      rows.some(
        (t, i) =>
          t.role !== history[i].role || t.content !== history[i].content,
      )
    ) {
      throw Error("History does not match this branch.");
    }
    if (state.mode === "disabled") return fit(history, available);
    const prior = state.active ? checked(state, state.active, rows) : null;
    const current = prior ? apply(prior, history) : history;
    if (
      state.mode === "auto" &&
      cost(current) >= (available * state.threshold) / 100 &&
      Date.now() - state.changed >= state.cooldown * 1000 &&
      prior?.head !== state.head
    ) {
      const candidate = draft(state.head, rows);
      if (candidate && candidate.after < cost(current)) {
        const result = fit(apply(candidate, history), available);
        if (persist) save(state, candidate, rows);
        return result;
      }
    }
    return fit(current, available);
  });
}

export function checkpointAction(b: Record<string, string>) {
  const { projectId, chatId, op } = b;
  return transaction(() => {
    const state = scope(projectId, chatId);
    const d = db();
    if (
      op !== "list" &&
      d
        .prepare("SELECT 1 FROM turns WHERE chatId=? AND status='streaming'")
        .get(chatId)
    ) {
      throw Error("Wait for streaming to finish.");
    }
    if (op === "settings") {
      const mode = b.mode ?? state.mode;
      const threshold = Number(b.threshold ?? state.threshold);
      const cooldown = Number(b.cooldown ?? state.cooldown);
      if (
        !["disabled", "manual", "auto"].includes(mode) ||
        !Number.isInteger(threshold) ||
        threshold < 1 ||
        threshold > 100 ||
        !Number.isInteger(cooldown) ||
        cooldown < 0 ||
        cooldown > 86400
      )
        throw Error("Invalid checkpoint settings.");
      d.prepare(
        `INSERT INTO context_settings(projectId,mode,threshold,cooldown) VALUES(?,?,?,?)
    ON CONFLICT(projectId) DO UPDATE SET mode=excluded.mode,threshold=excluded.threshold,cooldown=excluded.cooldown`,
      ).run(projectId, mode, threshold, cooldown);
    } else if (op === "restore" || op === "compact") {
      if (state.head !== (b.head || null))
        throw Error("Conversation changed. Reload first.");
      const rows = originals(chatId, state.head);
      if (op === "restore") {
        if (typeof b.id !== "string") throw Error("Choose a checkpoint.");
        if (b.id) checked(state, b.id, rows);
        activate(state.branch, b.id || null);
      } else {
        if (state.mode === "disabled") throw Error("Enable compaction first.");
        const candidate = draft(state.head, rows);
        if (!candidate)
          throw Error(
            "Not enough history to reduce the estimated token count.",
          );
        if (
          state.active &&
          checked(state, state.active, rows).covered >= candidate.covered
        )
          throw Error("No new history to compact.");
        save(state, candidate, rows);
      }
    } else if (op !== "list") throw Error("Unknown checkpoint action.");
    const { mode, threshold, cooldown, active, branch } = scope(
      projectId,
      chatId,
    );
    const checkpoints = d
      .prepare(
        `SELECT id,version,created,head,summary,before,after,covered
    FROM context_checkpoints WHERE branch=? ORDER BY version DESC`,
      )
      .all(branch) as Omit<Checkpoint, "digest">[];
    return {
      mode,
      threshold,
      cooldown,
      active: mode === "disabled" ? null : active,
      checkpoints,
    };
  });
}
