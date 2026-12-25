"use client";

import { useEffect, useState } from "react";
import type { Input } from "../contracts";
import { request, warn } from "./client";

type Props = {
  projectId: string;
  chatId: string;
  route: string;
  model: string;
};
type Fact = {
  id: string;
  version: number;
  question: string;
  answer: string;
  valid: number;
};
type View = {
  facts: Fact[];
  policy: { daily: number; interval: number; maxInput: number };
  recent: {
    question: string;
    created: number;
    status: string;
    version: number;
    model: string;
    route: string;
    estimated: number;
    usage: string | null;
  }[];
  used: number;
  preview: null | {
    factId: string;
    tokens: number;
    input: Input[];
    digest: string;
    blocked: string;
    due: boolean;
  };
};

export default function Diagnostics({
  projectId,
  chatId,
  model,
  route,
}: Props) {
  return (
    <Checks
      key={JSON.stringify([projectId, chatId, model, route])}
      {...{ projectId, chatId, model, route }}
    />
  );
}
function Checks(props: Props) {
  const { projectId, chatId, route, model } = props;
  const [view, setView] = useState<View>();
  const [edit, setEdit] = useState<Fact>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<View>("diagnostics", {
      op: "view",
      projectId,
      chatId,
      route,
      model,
    })
      .then((v) => {
        if (active) setView(v);
      })
      .catch(warn);
    return () => {
      active = false;
    };
  }, [projectId, chatId, route, model]);
  async function act(op: string, data: Record<string, string> = {}) {
    setBusy(true);
    try {
      const updated = await request<View>("diagnostics", {
        ...props,
        op,
        factId: view?.preview?.factId,
        ...data,
      });
      setView(updated);
      if (op === "save" || op === "invalidate") setEdit(undefined);
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  if (!view) return <p>Loading project checks…</p>;
  const { preview: p, policy, facts } = view;
  return (
    <fieldset disabled={busy} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
      <legend>Recall checks</legend>
      <p>
        Compare one short answer with a local reference. A mismatch can reflect
        wording or missing evidence. It does not prove context loss.
      </p>
      <details open={!facts.length || !!edit}>
        <summary>Project references</summary>
        {facts.map((f) => (
          <div key={f.id}>
            <strong>{f.question}</strong> · v{f.version}{" "}
            {f.valid ? "" : " · Invalidated"}
            <div>{f.answer}</div>
            {!!f.valid && (
              <div className="row">
                <button type="button" onClick={() => setEdit(f)}>
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    act("invalidate", {
                      factId: f.id,
                      version: String(f.version),
                    })
                  }
                >
                  Invalidate
                </button>
              </div>
            )}
          </div>
        ))}
        <form
          key={edit?.id || facts.length}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void act("save", {
              factId: edit?.id || "",
              version: String(edit?.version || 0),
              question: String(data.get("question")),
              answer: String(data.get("answer")),
            });
          }}
        >
          <label>
            Question
            <input
              name="question"
              required
              maxLength={1000}
              defaultValue={edit?.question}
            />
          </label>
          <label>
            Expected answer · compared locally
            <input
              name="answer"
              required
              maxLength={1000}
              defaultValue={edit?.answer}
            />
          </label>
          <div className="row">
            <button>{edit ? "Save new version" : "Add reference"}</button>
            {edit && (
              <button type="button" onClick={() => setEdit(undefined)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </details>
      <details>
        <summary>
          Reminders and limits · {view.used} of {policy.daily} checks in 24
          hours
        </summary>
        <p>
          Show a reminder here every N completed requests or sooner if the
          estimated input doubles. Zero disables reminders. Checks always
          require approval.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void act("policy", {
              interval: String(data.get("interval")),
              daily: String(data.get("daily")),
              maxInput: String(data.get("maxInput")),
            });
          }}
        >
          <label>
            Reminder interval
            <input
              required
              type="number"
              name="interval"
              min={0}
              max={100}
              defaultValue={policy.interval}
            />
          </label>
          <label>
            Maximum checks per project in 24 hours
            <input
              required
              type="number"
              name="daily"
              min={0}
              max={50}
              defaultValue={policy.daily}
            />
          </label>
          <label>
            Estimated input token limit per check
            <input
              required
              type="number"
              name="maxInput"
              min={1}
              max={1000000}
              defaultValue={policy.maxInput}
            />
          </label>
          <button>Save limits</button>
        </form>
      </details>
      {p ? (
        <>
          <label>
            Check a reference
            <select
              value={p.factId}
              onChange={(e) => act("view", { factId: e.target.value })}
            >
              {facts
                .filter((f) => f.valid)
                .map((f) => (
                  <option value={f.id} key={f.id}>
                    {f.question}
                  </option>
                ))}
            </select>
          </label>
          {p.due && <p>Recall check due</p>}
          <details>
            <summary>Review exact input · ~{p.tokens} tokens</summary>
            {p.input.map((m, i) => (
              <p style={{ whiteSpace: "pre-wrap" }} key={i}>
                <strong>{m.role}</strong> {m.content}
              </p>
            ))}
          </details>
          <p>
            {route === "mock"
              ? "Offline simulation. Mock replies cannot measure actual recall."
              : "Send a copy of the last request and this question to OpenAI via ChatGPT with " +
                model +
                ". Shared limits and enabled credits apply. Estimated limits cannot guarantee a spending cap."}
          </p>
          {p.blocked && <p>{p.blocked}</p>}
          <button
            type="button"
            className="primary"
            disabled={!model || !!p.blocked}
            onClick={() => act("run", { confirm: p.digest })}
          >
            {busy
              ? "Working…"
              : route === "mock"
                ? "Run one offline check"
                : "Send one ChatGPT check"}
          </button>
        </>
      ) : (
        <p>
          Add a valid reference and select a completed chat with a saved project
          snapshot.
        </p>
      )}
      {!!view.recent.length && <h3>Recent project checks</h3>}
      {view.recent.map((r, i) => {
        const u = r.usage && JSON.parse(r.usage);
        return (
          <p key={i}>
            <strong>{r.status}</strong> · {r.question} · v{r.version}
            <br />
            {new Date(r.created).toLocaleString()} · {r.route} · {r.model}
            <br />
            {u
              ? u.input +
                " input · " +
                u.output +
                " output · " +
                u.cached +
                " cached tokens"
              : "~" + r.estimated + " input tokens · usage unknown"}
          </p>
        );
      })}
    </fieldset>
  );
}
