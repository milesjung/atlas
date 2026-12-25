import { trackChecks } from "./usage";
import { journal } from "./runs";
import { estimate } from "./assemble";
import type { Input } from "../contracts";

export function analytics(projectId: string) {
  const d = journal();
  const has = (table: string) =>
    !!d.prepare("SELECT 1 FROM sqlite_schema WHERE name=?").get(table);
  const count = (sql: string) => Number(d.prepare(sql).get(projectId)?.n ?? 0);
  const chats = d
    .prepare(
      `SELECT s.model,s.usage,s.input,t.route FROM snapshots s JOIN turns t ON s.id=t.id WHERE s.projectId=?`,
    )
    .all(projectId);
  const models = new Map<string, number>();
  let input = 0,
    output = 0,
    cached = 0,
    unknown = 0;
  function record(model: string, json: unknown) {
    models.set(model, 1 + (models.get(model) ?? 0));
    const u = json ? JSON.parse(String(json)) : null;
    if (!u || typeof u.input !== "number" || typeof u.output !== "number") {
      unknown++;
      return;
    }
    input += u.input;
    output += u.output;
    cached += u.cached ?? 0;
  }
  let peak = 0;
  for (const row of chats) {
    record(String(row.model), row.usage);
    const items: Input[] = JSON.parse(String(row.input));
    peak = Math.max(
      peak,
      items.reduce((n, i) => n + estimate(i.content), 0),
    );
  }
  const stats: Record<string, Record<string, number | string>> = {};
  stats.Chat = {
    "Plan requests": chats.filter((c) => c.route === "chatgpt").length,
    "Offline requests": chats.filter((c) => c.route === "mock").length,
    "Reported input tokens": input,
    "Reported output tokens": output,
    "Reported cached input": cached,
    "Without usage details": unknown,
    "API-key billing": "Disabled",
  };
  stats["Chat models"] = Object.fromEntries(models);
  const checkpoints = has("context_checkpoints")
    ? d
        .prepare(
          "SELECT cc.before,cc.after FROM context_checkpoints cc JOIN branches b ON b.id=cc.branch JOIN chats c ON c.id=b.chatId WHERE c.projectId=?",
        )
        .all(projectId)
    : [];
  const sum = (key: string) =>
    checkpoints.reduce((n, c) => n + Number(c[key]), 0);
  if (has("canary_runs")) trackChecks("canary_runs");
  if (has("audit_runs")) trackChecks("audit_runs");
  const diagnostics = has("canary_runs")
    ? d
        .prepare(
          "SELECT status,usage FROM check_usage WHERE kind='canary_runs' AND projectId=?",
        )
        .all(projectId)
    : [];
  stats.Context = {
    "Peak estimated input": peak,
    Refreshes: checkpoints.length,
    "Estimated compression": sum("after")
      ? (sum("before") / sum("after")).toFixed(2) + "×"
      : "—",
    Diagnostics: diagnostics.length,
  };
  for (const row of diagnostics) {
    const key = "Diagnostic · " + row.status;
    stats.Context[key] = Number(stats.Context[key] || 0) + 1;
  }
  if (has("workflows")) {
    const runs = d
      .prepare(
        "SELECT r.status,estimated FROM agent_runs r JOIN workflows w ON w.id=r.workflow WHERE w.projectId=?",
      )
      .all(projectId);
    const activity = d
      .prepare(
        "SELECT e.kind,e.data,e.time,w.created FROM agent_events e JOIN workflows w ON w.id=e.workflow WHERE w.projectId=?",
      )
      .all(projectId);
    stats.Agents = {
      Runs: runs.length,
      Active: runs.filter((r) => r.status === "running").length,
      Completed: runs.filter((r) => r.status === "completed").length,
      Failed: runs.filter((r) => r.status === "failed").length,
      "Estimated tokens": runs.reduce((n, r) => n + Number(r.estimated), 0),
      "Recorded file reads": activity.filter((a) => a.kind === "access").length,
    };
    const totals = d
      .prepare(
        "SELECT max(e.time)-min(e.time) AS duration FROM agent_events e JOIN workflows w ON w.id=e.workflow WHERE w.projectId=? GROUP BY w.id",
      )
      .all(projectId);
    stats.Agents["Recorded workflow time"] =
      Math.round(totals.reduce((n, r) => n + Number(r.duration), 0) / 1000) +
      " s";
  }
  stats.Knowledge = {
    Files: has("files")
      ? count("SELECT count(*) n FROM files WHERE projectId=?")
      : 0,
    Conversations: count("SELECT count(*) n FROM chats WHERE projectId=?"),
    "Side branches": has("branches")
      ? count(
          "SELECT count(*)-count(DISTINCT chatId) n FROM branches b JOIN chats c ON b.chatId=c.id WHERE c.projectId=?",
        )
      : 0,
    Bookmarks: has("marks")
      ? count(
          "SELECT count(*) n FROM marks m JOIN turns t ON t.id=m.turnId JOIN chats c ON c.id=t.chatId WHERE c.projectId=? AND m.kind='bookmark'",
        )
      : 0,
  };
  const categories = [
    ["Planning", "planner_runs"],
    ["Independent reviews", "audit_runs"],
    ["Recall checks", "canary_runs"],
  ] as const;
  function addUsage(title: string, rows: { route: string; usage: unknown }[]) {
    if (!rows.length) return;
    let reported = 0,
      received = 0,
      sent = 0,
      hit = 0;
    for (const { usage } of rows) {
      const u = typeof usage === "string" ? JSON.parse(usage) : usage;
      if (Number.isSafeInteger(u?.input) && Number.isSafeInteger(u?.output)) {
        reported++;
        sent += u.input;
        received += u.output;
        hit += u.cached ?? 0;
      }
    }
    stats[title] = {
      "Plan attempts": rows.filter((r) => r.route === "chatgpt").length,
      "Offline attempts": rows.filter((r) => r.route === "mock").length,
      "Reported input tokens": sent,
      "Reported output tokens": received,
      "Reported cached input": hit,
      "Without usage details": rows.length - reported,
    };
  }
  for (const [title, table] of categories) {
    if (!has(table)) continue;
    addUsage(
      title,
      (table === "planner_runs"
        ? d
            .prepare("SELECT route,usage FROM planner_runs WHERE projectId=?")
            .all(projectId)
        : d
            .prepare(
              "SELECT route,usage FROM check_usage WHERE kind=? AND projectId=?",
            )
            .all(table, projectId)) as {
        route: string;
        usage: string | null;
      }[],
    );
  }
  if (has("agent_events")) {
    const events = d
      .prepare(
        `SELECT e.workflow,e.agent,e.kind,e.data,json_extract(w.spec,'$.route') AS route
    FROM agent_events e JOIN workflows w ON w.id=e.workflow WHERE w.projectId=? AND e.kind IN ('input','usage')
    ORDER BY e.workflow,e.seq`,
      )
      .all(projectId);
    const attempts: { route: string; usage: unknown }[] = [];
    const last = new Map<string, number>();
    for (const e of events) {
      const key = JSON.stringify([e.workflow, e.agent]);
      if (e.kind === "input") {
        last.set(key, attempts.length);
        attempts.push({ route: String(e.route), usage: null });
      } else {
        const index = last.get(key);
        if (index !== undefined) attempts[index].usage = e.data;
      }
    }
    addUsage("Agent requests", attempts);
  }
  if (has("canary_facts"))
    stats.Knowledge["Validated reference facts"] = count(
      `SELECT count(*) n FROM canary_facts f WHERE projectId=? AND valid=1 AND version=(SELECT max(version) FROM canary_facts x WHERE x.id=f.id AND x.projectId=f.projectId)`,
    );
  if (has("file_versions"))
    stats.Knowledge["File versions"] = count(
      "SELECT count(*) n FROM file_versions v JOIN files f ON f.id=v.fileId WHERE f.projectId=?",
    );
  return stats;
}
