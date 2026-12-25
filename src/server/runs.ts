import { assemble } from "./assemble";
import { db, begin, append, finish, transaction } from "./store";
import { provider, type Usage } from "./provider";
import type { Selection, Input } from "../contracts";
const g = globalThis as typeof globalThis & {
  atlasRuns?: Map<string, AbortController>;
};
export const active = (g.atlasRuns ??= new Map<string, AbortController>());
export function journal() {
  const d = db();
  d.exec(`CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY REFERENCES turns ON DELETE CASCADE,model TEXT, input TEXT, usage TEXT,error TEXT);
 CREATE TABLE IF NOT EXISTS events(id TEXT REFERENCES turns ON DELETE CASCADE,seq INTEGER,data TEXT,PRIMARY KEY(id,seq));`);
  if (
    !d
      .prepare("PRAGMA table_info(snapshots)")
      .all()
      .some((c) => c.name === "projectId")
  )
    d.exec("ALTER TABLE snapshots ADD COLUMN projectId TEXT");
  return d;
}
export async function start(
  s: Selection,
  key: string,
  route: string,
  model: string,
) {
  const adapter = await provider(route, model);
  const d = journal();
  const { chat, assistant, input } = transaction(() => {
    const preview = assemble(s, model, route, true);
    if (route === "chatgpt" && (!s.digest || preview.digest !== s.digest))
      throw Error("Context changed. Review the new request.");
    const run = begin(s, key, route);
    run.input = preview.input;
    d.prepare(
      "INSERT INTO snapshots(id,model,input,projectId) VALUES (?,?,?,?)",
    ).run(run.assistant.id, model, JSON.stringify(run.input), s.projectId);
    return run;
  });
  const id = assistant.id;
  const ctl = new AbortController();
  active.set(id, ctl);
  void generate(input);
  return { chat, id };
  async function generate(input: Input[]) {
    let seq = 0,
      usage: Usage | undefined,
      error = "";
    const log = (event: object) =>
      d
        .prepare("INSERT INTO events VALUES (?,?,?)")
        .run(id, ++seq, JSON.stringify(event));
    try {
      for await (const delta of adapter.stream(
        input,
        model,
        ctl.signal,
        (u) => (usage = u),
      )) {
        if (ctl.signal.aborted) break;
        transaction(() => {
          if (!append(id, delta)) throw Error("Stream no longer active");
          log({ delta });
        });
      }
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 240) : "Stream failed";
    } finally {
      const status = ctl.signal.aborted
        ? "cancelled"
        : error
          ? "failed"
          : "completed";
      try {
        transaction(() => {
          if (!finish(id, status)) return;
          d.prepare("UPDATE snapshots SET usage=?,error=? WHERE id=?").run(
            JSON.stringify(usage ?? null),
            ctl.signal.aborted ? "" : error,
            id,
          );
          log({ status, error: ctl.signal.aborted ? "" : error });
        });
      } finally {
        active.delete(id);
      }
    }
  }
}
