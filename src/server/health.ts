import { db } from "./store";
import type { Input } from "../contracts";
export function budget(projectId: string, limit?: number, reserve?: number) {
  const d = db();
  d.exec(
    "CREATE TABLE IF NOT EXISTS budgets(projectId TEXT PRIMARY KEY REFERENCES projects ON DELETE CASCADE,cap INTEGER,reserve INTEGER)",
  );
  if (limit != null) {
    if (
      !Number.isSafeInteger(limit) ||
      !Number.isSafeInteger(reserve) ||
      limit < 1000 ||
      limit > 1000000 ||
      !reserve ||
      reserve < 100 ||
      reserve >= limit
    )
      throw Error(
        "Choose 1,000–1,000,000 tokens and reserve at least 100 for output, below the total.",
      );
    d.prepare("INSERT OR REPLACE INTO budgets VALUES (?,?,?)").run(
      projectId,
      limit,
      reserve,
    );
  }
  return (
    (d
      .prepare("SELECT cap,reserve FROM budgets WHERE projectId=?")
      .get(projectId) as { cap: number; reserve: number } | undefined) ?? {
      cap: 32000,
      reserve: 4096,
    }
  );
}
export function health(history: Input[], tokens: number, available: number) {
  const messages = history.map((m) => m.content.trim().toLowerCase());
  const repeats = messages.length - new Set(messages).size;
  const words = (s: string) => new Set(s.match(/[\p{L}]{5,}/gu) ?? []);
  const objective = words(messages[0] || "");
  const recent = words(messages.slice(-4).join(" "));
  const drift =
    messages.length >= 10 &&
    objective.size >= 5 &&
    ![...objective].some((word) => recent.has(word));
  const state =
    tokens >= available * 0.85
      ? "Refresh recommended"
      : tokens >= available * 0.65 || repeats > 1 || drift
        ? "Monitor"
        : "Stable";
  return {
    messages: messages.length,
    repeats,
    drift,
    tokens,
    available,
    state,
  };
}
