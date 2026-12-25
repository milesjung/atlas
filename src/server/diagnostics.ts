import { trackChecks } from "./usage";
import { createHash, randomUUID } from "node:crypto";
import type { Input } from "../contracts";
import { estimate } from "./assemble";
import { provider, type Usage } from "./provider";
import { journal } from "./runs";
import { transaction } from "./store";

type Args = Record<string, string>;
type Fact = {
  id: string;
  version: number;
  question: string;
  answer: string;
  valid: number;
};
type Policy = { interval: number; daily: number; maxInput: number };
const defaults: Policy = { interval: 0, daily: 3, maxInput: 8000 };

function schema() {
  const d = journal();
  if (
    !d.prepare("SELECT 1 FROM sqlite_schema WHERE name='canary_runs'").get()
  ) {
    transaction(() =>
      d.exec(`
   CREATE TABLE canary_facts (
    projectId TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
    id TEXT NOT NULL,version INTEGER NOT NULL,question TEXT NOT NULL,answer TEXT NOT NULL,
    valid INTEGER NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(projectId,id,version)
   ) STRICT;
   CREATE TABLE canary_policy (
    projectId TEXT PRIMARY KEY REFERENCES projects ON DELETE CASCADE,
    interval INTEGER NOT NULL,daily INTEGER NOT NULL,maxInput INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE canary_runs (
    id TEXT PRIMARY KEY,projectId TEXT NOT NULL,factId TEXT NOT NULL,version INTEGER NOT NULL,
    head TEXT NOT NULL REFERENCES turns ON DELETE CASCADE,
    route TEXT NOT NULL,model TEXT NOT NULL,created INTEGER NOT NULL,
    estimated INTEGER NOT NULL,status TEXT NOT NULL,usage TEXT,
    FOREIGN KEY(projectId,factId,version) REFERENCES canary_facts ON DELETE CASCADE,
    UNIQUE(head,factId,version,route,model)
   ) STRICT;
   CREATE INDEX canary_time ON canary_runs(projectId,created);
  `),
    );
  }
  trackChecks("canary_runs");
  return d;
}

function integer(value: string, min: number, max: number) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max || !value?.trim())
    throw Error("Enter a whole number from " + min + " to " + max + ".");
  return n;
}
function required(value: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 1000)
    throw Error("Enter a question and answer up to 1,000 characters each.");
  return value.trim();
}

function inspect(b: Args) {
  const { projectId, chatId } = b;
  const d = schema();
  if (
    !d
      .prepare("SELECT 1 FROM projects WHERE id=? AND archived=0")
      .get(projectId)
  )
    throw Error("Project unavailable.");
  if (
    chatId &&
    !d
      .prepare("SELECT 1 FROM chats WHERE projectId=? AND id=?")
      .get(projectId, chatId)
  )
    throw Error("Chat outside project.");
  const facts = d
    .prepare(
      `SELECT id,version,question,answer,valid FROM canary_facts f
  WHERE projectId=? AND version=(SELECT max(version) FROM canary_facts WHERE id=f.id AND projectId=f.projectId)
  ORDER BY created DESC`,
    )
    .all(projectId) as Fact[];
  const policy =
    (d
      .prepare(
        "SELECT interval,daily,maxInput FROM canary_policy WHERE projectId=?",
      )
      .get(projectId) as Policy | undefined) ?? defaults;
  const used = Number(
    d
      .prepare(
        "SELECT count(*) n FROM check_usage WHERE kind='canary_runs' AND projectId=? AND created>?",
      )
      .get(projectId, Date.now() - 86400000)?.n,
  );
  const recent = d
    .prepare(
      `SELECT r.created,r.status,r.route,r.model,r.usage,r.estimated,r.version,f.question
 FROM canary_runs r JOIN canary_facts f ON f.projectId=r.projectId AND f.id=r.factId AND f.version=r.version
 JOIN turns t ON t.id=r.head JOIN chats c ON c.id=t.chatId WHERE c.projectId=? AND r.projectId=?
 ORDER BY r.created DESC LIMIT 10`,
    )
    .all(projectId, projectId);
  const row = d
    .prepare(
      `SELECT s.input,s.id FROM chats c JOIN turns t ON t.id=c.head AND t.chatId=c.id
 JOIN snapshots s ON s.id=t.id AND s.projectId=c.projectId
 WHERE c.projectId=? AND c.id=? AND t.status='completed' AND t.role='assistant'`,
    )
    .get(projectId, chatId || "");
  const fact =
    facts.find((f) => f.valid && f.id === b.factId) ??
    facts.find((f) => f.valid);
  let preview = null;
  if (row && fact) {
    const input: Input[] = JSON.parse(String(row.input));
    input.push({
      role: "user",
      content:
        "Answer the following recall question with only the exact answer. If unknown, reply UNKNOWN.\n" +
        fact.question,
    });
    const tokens = input.reduce((n, m) => n + estimate(m.content), 0);
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          projectId,
          chatId,
          row.id,
          b.model,
          b.route,
          input,
          fact.id,
          fact.version,
          policy,
        ]),
      )
      .digest("hex");
    const prior = d
      .prepare(
        `SELECT 1 FROM canary_runs WHERE head=? AND factId=? AND version=? AND route=? AND model=?`,
      )
      .get(row.id, fact.id, fact.version, b.route, b.model);
    const blocked = prior
      ? "Already checked this version on this snapshot."
      : used >= policy.daily
        ? "Daily check limit reached."
        : tokens > policy.maxInput
          ? "Estimated input exceeds the project limit."
          : "";
    let due = false;
    if (policy.interval && !blocked) {
      // Only count completed requests on this branch after the last check of this fact.
      const history = d
        .prepare(
          `WITH RECURSIVE path(id,parent) AS (
    SELECT id,parent FROM turns WHERE id=?
    UNION ALL SELECT t.id,t.parent FROM turns t JOIN path p ON t.id=p.parent
   ) SELECT s.id,r.estimated FROM path p JOIN snapshots s ON p.id=s.id
   JOIN turns t ON p.id=t.id LEFT JOIN canary_runs r ON r.head=p.id AND r.projectId=s.projectId
    AND r.factId=? AND r.version=? AND r.route=? AND r.model=?
   WHERE s.projectId=? AND t.status='completed' ORDER BY t.created DESC,t.rowid DESC LIMIT ?`,
        )
        .all(
          row.id,
          fact.id,
          fact.version,
          b.route,
          b.model,
          projectId,
          policy.interval,
        );
      const last = history.find((h) => h.estimated);
      due = last
        ? tokens >= Number(last.estimated) * 2
        : history.length >= policy.interval;
    }
    preview = {
      input,
      tokens,
      digest,
      head: String(row.id),
      factId: fact.id,
      blocked,
      due,
    };
  }
  return { facts, policy, recent, used, preview };
}

export async function diagnosticAction(b: Args): Promise<unknown> {
  const { op, projectId, route, model } = b;
  const d = schema();
  const state = inspect(b);
  if (op === "view") return state;
  if (op === "policy") {
    d.prepare("INSERT OR REPLACE INTO canary_policy VALUES(?,?,?,?)").run(
      projectId,
      integer(b.interval, 0, 100),
      integer(b.daily, 0, 50),
      integer(b.maxInput, 1, 1000000),
    );
  } else if (op === "save" || op === "invalidate") {
    const prior = state.facts.find((f) => f.id === b.factId);
    if (
      (b.factId || op === "invalidate") &&
      (!prior || !prior.valid || prior.version !== Number(b.version))
    )
      throw Error("Reference changed. Reopen diagnostics.");
    const invalid = op === "invalidate";
    d.prepare("INSERT INTO canary_facts VALUES(?,?,?,?,?,?,?)").run(
      projectId,
      prior?.id ?? randomUUID(),
      (prior?.version ?? 0) + 1,
      invalid ? prior!.question : required(b.question),
      invalid ? prior!.answer : required(b.answer),
      invalid ? 0 : 1,
      Date.now(),
    );
  } else if (op === "run") {
    const p = state.preview;
    if (
      !p ||
      !model ||
      !["mock", "chatgpt"].includes(route) ||
      p.factId !== b.factId ||
      b.confirm !== p.digest
    )
      throw Error("Review the current snapshot and confirm this check.");
    if (p.blocked) throw Error(p.blocked);
    const fact = state.facts.find((f) => f.id === p.factId)!;
    const adapter = await provider(route, model);
    const current = inspect(b).preview;
    if (!current || current.digest !== p.digest || current.blocked)
      throw Error("Snapshot or limits changed. Review again.");
    const id = randomUUID();
    d.prepare("INSERT INTO canary_runs VALUES(?,?,?,?,?,?,?,?,?,?,NULL)").run(
      id,
      projectId,
      fact.id,
      fact.version,
      p.head,
      route,
      model,
      Date.now(),
      p.tokens,
      "unconfirmed",
    );
    let usage: Usage | undefined,
      text = "",
      result = "failed";
    const stop = new AbortController();
    try {
      for await (const delta of adapter.stream(
        p.input,
        model,
        AbortSignal.any([stop.signal, AbortSignal.timeout(90000)]),
        (u) => (usage = u),
      )) {
        text += delta;
        if (text.length > 4096) {
          stop.abort();
          throw Error("Diagnostic output limit reached.");
        }
      }
      result =
        text.trim().normalize() === fact.answer.normalize()
          ? "match"
          : "mismatch";
    } catch {
      result = "failed";
    } finally {
      d.prepare("UPDATE canary_runs SET status=?,usage=? WHERE id=?").run(
        result,
        JSON.stringify(usage ?? null),
        id,
      );
    }
  } else throw Error("Invalid diagnostic action.");
  return inspect(b);
}
