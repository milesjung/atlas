"use client";
import { useState } from "react";
import type { auditAction } from "../server/audit";
import { request, warn } from "./client";
type Props = {
  projectId: string;
  chatId: string;
  route: string;
  model: string;
  models: string[];
};
type View = Awaited<ReturnType<typeof auditAction>>;
export default function Audit(props: Props) {
  return <Reviewer key={JSON.stringify(props)} {...props} />;
}
function Reviewer({ projectId, chatId, route, models }: Props) {
  const [model, choose] = useState("");
  const [view, show] = useState<View>();
  const [busy, setBusy] = useState(false);
  const p = view?.preview;
  async function load(op: "view" | "run") {
    setBusy(true);
    try {
      show(
        await request<View>("audit", {
          op,
          projectId,
          chatId,
          route,
          model,
          confirm: p?.digest,
        }),
      );
    } catch (e) {
      show(undefined);
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Independent review</summary>
      <fieldset
        disabled={busy}
        style={{ minWidth: 0, overflowWrap: "anywhere" }}
      >
        <p>
          Review the latest reply against its saved context. Findings are
          suggestions and never change the chat.
        </p>
        {route === "chatgpt" ? (
          <label>
            Reviewer{" "}
            <select
              value={model}
              onChange={(e) => {
                choose(e.target.value);
                show(undefined);
              }}
            >
              <option value="">Choose a second model</option>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        ) : (
          <p>
            Select ChatGPT in the composer to run a review. The local mock
            cannot assess reasoning.
          </p>
        )}
        <button type="button" onClick={() => load("view")}>
          {busy ? "Working…" : "Preview and history"}
        </button>
        {view && (
          <>
            <p>{view.used} of 3 project reviews used in 24 hours.</p>
            {p ? (
              <>
                <p>
                  Reply {p.head.slice(0, 8)} · {p.original} · ≈ {p.tokens} of{" "}
                  {p.limit} input tokens
                </p>
                <details>
                  <summary>Exact review input</summary>
                  {p.input.map((m) => (
                    <pre key={m.role} style={{ whiteSpace: "pre-wrap" }}>
                      {m.role}
                      {"\n"}
                      {m.content}
                    </pre>
                  ))}
                </details>
                {route === "chatgpt" &&
                  (p.blocked ? (
                    <p>{p.blocked}</p>
                  ) : (
                    <>
                      <p>
                        Sends the displayed context, including any file
                        excerpts, and reply to OpenAI using {model}. Uses your
                        ChatGPT plan allowance and any enabled credits. No API
                        key billing.
                      </p>
                      <button type="button" onClick={() => load("run")}>
                        Send for independent review
                      </button>
                    </>
                  ))}
              </>
            ) : (
              <p>Complete a reply with a saved snapshot first.</p>
            )}
            <h4>Recent reviews in this chat</h4>
            {!view.recent.length && <p>No reviews yet.</p>}
            {view.recent.map((r) => (
              <details key={r.id}>
                <summary>
                  {new Date(r.created).toLocaleString()} · {r.head.slice(0, 8)}{" "}
                  · {r.route} / {r.model} ·{" "}
                  {r.status === "completed"
                    ? r.findings.length + " observations"
                    : r.status}
                </summary>
                <p>
                  {r.usage
                    ? `${r.usage.input} input · ${r.usage.cached} cached · ${r.usage.output} output tokens`
                    : `≈ ${r.estimated} input tokens · usage unavailable`}
                </p>
                {r.findings.map((f, i) => (
                  <p key={i}>
                    <strong>{f.kind}</strong> · {f.note}
                    <br />
                    Snapshot message {f.source} “{f.evidence}”<br />
                    Reply “{f.reply}”
                  </p>
                ))}
              </details>
            ))}
          </>
        )}
      </fieldset>
    </details>
  );
}
