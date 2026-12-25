import { useState, useEffect } from "react";
import type { Chat } from "../contracts";
import { request, warn } from "./client";
import Audit from "./Audit";
import Diagnostics from "./Diagnostics";
type Report = {
  mode: string;
  active: string | null;
  threshold: number;
  cooldown: number;
  cap: number;
  reserve: number;
  checkpoints: {
    id: string;
    version: number;
    summary: string;
    before: number;
    after: number;
    covered: number;
  }[];
  health: {
    messages: number;
    repeats: number;
    drift: boolean;
    tokens: number;
    available: number;
    state: string;
  };
};
export default function Health({
  chat,
  model,
  route,
  models,
  refresh,
}: {
  chat: Chat;
  model: string;
  route: string;
  models: string[];
  refresh: () => Promise<void>;
}) {
  const [data, show] = useState<Report>();
  const args = { projectId: chat.projectId, chatId: chat.id, head: chat.head };
  useEffect(() => {
    request<Report>("health", {
      projectId: chat.projectId,
      chatId: chat.id,
      op: "list",
    })
      .then(show)
      .catch(warn);
  }, [chat.id, chat.projectId]);
  async function run(op: string, fields: object = {}) {
    try {
      show(await request<Report>("health", { ...args, op, ...fields }));
      await refresh();
    } catch (e) {
      warn(e);
    }
  }
  if (!data) return <p>Loading context…</p>;
  const h = data.health;
  return (
    <>
      <h3>{h.state}</h3>
      <p>
        ≈ {h.tokens.toLocaleString()} of {h.available.toLocaleString()} input
        tokens · {h.messages} messages · {h.repeats} exact repeats.{" "}
        {h.drift
          ? "Recent turns share few words with the initial objective. "
          : ""}
        These are risk signals. The next request preview includes new file
        selections.
      </p>
      <details>
        <summary>Project budget and refresh settings</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              "settings",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
          }}
        >
          <label>
            Estimated total budget
            <input type="number" name="cap" defaultValue={data.cap} />
          </label>
          <label>
            Reserved for output
            <input type="number" name="reserve" defaultValue={data.reserve} />
          </label>
          <p>
            Local planning limits only. ChatGPT may stop earlier or generate
            more output.
          </p>
          <label>
            Refresh mode
            <select name="mode" defaultValue={data.mode}>
              <option value="disabled">Disabled</option>
              <option value="manual">Confirm manually</option>
              <option value="auto">Automatic</option>
            </select>
          </label>
          <label>
            Auto threshold (%)
            <input
              name="threshold"
              type="number"
              defaultValue={data.threshold}
            />
          </label>
          <label>
            Cooldown (seconds)
            <input name="cooldown" type="number" defaultValue={data.cooldown} />
          </label>
          <button className="primary">Save settings</button>
        </form>
      </details>
      <h3>Context history</h3>
      <p>
        Refresh uses local excerpts from the original conversation. Review
        before sending. Messages and bookmarks stay intact.
      </p>
      <div className="row">
        <button className="primary" onClick={() => run("compact")}>
          Refresh now
        </button>
        {data.active && (
          <button onClick={() => run("restore", { id: "" })}>
            Restore full history
          </button>
        )}
      </div>
      {data.checkpoints.map((c) => (
        <details key={c.id}>
          <summary>
            v{c.version} · ≈ {c.before} → {c.after} tokens{" "}
            {c.id === data.active ? "· Active" : ""}
          </summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {c.summary}
          </pre>
          <button onClick={() => run("restore", { id: c.id })}>
            Restore version
          </button>
        </details>
      ))}
      <Audit
        chatId={chat.id}
        projectId={chat.projectId}
        model={model}
        route={route}
        models={models}
      />
      <Diagnostics
        chatId={chat.id}
        projectId={chat.projectId}
        route={route}
        model={model}
      />
    </>
  );
}
