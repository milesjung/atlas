"use client";
import Canvas from "./canvas/Canvas";
import { useCanvas } from "./canvas/useCanvas";
import { fromSpec, serialize } from "./canvas/operations";
import Graph from "./Graph";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  History,
  Pause,
  Play,
  RotateCcw,
  Square,
} from "lucide-react";
import type { AgentSpec, Resource, Workflow } from "../contracts";
import { request, warn } from "./client";
import "./agents.css";

type Props = {
  header: HTMLDivElement | null;
  projectId: string;
  route: string;
  model: string;
  models: string[];
};
type Page = "edit" | "review" | "history" | "detail";
const running = (w: Workflow) =>
  w.status === "running" || w.status === "paused";
const pretty = (value: number) => value.toLocaleString();
function WorkflowOutput({ run }: { run: Workflow }) {
  return (
    <div className="ag-events">
      <h3>Activity</h3>
      {!run.events.length && <p>Waiting for recorded activity…</p>}
      {run.events.map((event) => (
        <details key={event.seq}>
          <summary>
            <time>{new Date(event.time).toLocaleTimeString()}</time>{" "}
            {run.spec.agents.find((a) => a.id === event.agent)?.name ||
              "Workflow"}{" "}
            · {event.kind}
          </summary>
          <pre>
            {Object.entries(event.data)
              .map(
                ([key, value]) =>
                  key +
                  " · " +
                  (typeof value === "string"
                    ? value
                    : JSON.stringify(value, null, 2)),
              )
              .join("\n")}
          </pre>
        </details>
      ))}
    </div>
  );
}

export default function Agents(props: Props) {
  return <ProjectAgents key={props.projectId + "-" + props.route} {...props} />;
}
function ProjectAgents({ header, projectId, route, model, models }: Props) {
  const mock = route === "mock";
  const options = mock ? ["Local mock"] : models;
  const current = mock ? "Local mock" : model;
  const [page, setPage] = useState<Page>("edit");
  const canvas = useCanvas(projectId, route);
  const [draft, setDraft] = useState("");
  const [planning, setPlanning] = useState(false);
  const spec = page === "review" ? serialize(canvas.d) : canvas.d.spec;
  const [files, setFiles] = useState<Resource[]>([]);
  const [runs, setRuns] = useState<Workflow[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const container = useRef<HTMLDivElement>(null);
  const run = runs.find((w) => w.id === selected);
  const poll = runs.some(running);
  const allowed = files.filter(
    (f) => f.projectId === projectId && f.mode !== "excluded",
  );
  const total = spec.agents.reduce((n, a) => n + a.budget, 0);
  const authorized = route === "mock" || route === "chatgpt";
  const invalid =
    !authorized ||
    !options.length ||
    spec.agents.some((a) => !options.includes(a.model));
  const stale = spec.agents.some((a) =>
    a.files.some((id) => !allowed.some((f) => f.id === id)),
  );
  useEffect(() => {
    let live = true;
    request<Resource[]>("files", { op: "list", projectId })
      .then((rows) => {
        if (live) setFiles(rows);
      })
      .catch((e) => {
        if (live) warn(e);
      });
    return () => {
      live = false;
    };
  }, [projectId]);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function list() {
      const token = ++sequence.current;
      let retry = false;
      try {
        const items = await request<Workflow[]>("agents", {
          op: "list",
          projectId,
        });
        if (live && token === sequence.current) {
          setRuns(items.filter((w) => w.spec.projectId === projectId));
          setError("");
        }
      } catch {
        retry = true;
        if (live && token === sequence.current)
          setError("Could not refresh history. Retrying…");
      } finally {
        if (live) {
          setLoading(false);
          if (poll || retry) timer = setTimeout(list, 1500);
        }
      }
    }
    if (!busy) void list();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [projectId, poll, page, busy]);
  function view(next: Page) {
    setPage(next);
    container.current?.scrollTo(0, 0);
  }
  async function plan() {
    if (planning || busy) return;
    if (
      !confirm(
        (mock
          ? "Generate a deterministic local sample? No data leaves Atlas."
          : `Send the workflow objective and planning instructions to OpenAI using ${current} on your ChatGPT subscription? One request may consume allowance or credits. Local limits cannot guarantee a spending cap.`) +
          "\n\nA valid draft replaces the current agents and clears file selections. You can edit it before approving a separate run.",
      )
    )
      return;
    setPlanning(true);
    try {
      const result = await request<{
        agents: AgentSpec[];
        estimated: number;
        usage: { input: number; output: number } | null;
      }>("planner", {
        op: "run",
        projectId,
        route,
        model: current,
        objective: spec.objective,
        budget: String(spec.budget),
        confirm: "draft",
      });
      canvas.commit({
        ...fromSpec({ ...spec, agents: result.agents }),
        title: canvas.d.title,
      });
      canvas.onViewport(undefined);
      setDraft(
        mock
          ? "Offline sample · No model request"
          : `Draft from ${current} · ${result.usage ? pretty(result.usage.input + result.usage.output) + " reported tokens" : pretty(result.estimated) + " estimated tokens"}`,
      );
    } catch (e) {
      warn(e);
    } finally {
      setPlanning(false);
    }
  }
  async function action(op: "run" | "pause" | "resume" | "cancel") {
    if (busy) return;
    if (
      op === "cancel" &&
      !confirm(
        "Cancel remaining work? This cannot reverse usage already incurred.",
      )
    )
      return;
    sequence.current++;
    setBusy(true);
    try {
      if (op === "run" && spec.agents.some((a) => a.files.length)) {
        const latest = await request<Resource[]>("files", {
          op: "list",
          projectId,
        });
        const changed = spec.agents.some((a) =>
          a.files.some((id) => {
            const before = allowed.find((f) => f.id === id);
            const after = latest.find(
              (f) => f.id === id && f.projectId === projectId,
            );
            return (
              !before ||
              !after ||
              before.version !== after.version ||
              before.mode !== after.mode ||
              before.source !== after.source
            );
          }),
        );
        setFiles(latest);
        if (changed) {
          view("edit");
          throw Error(
            "Project files changed. Review the selected versions again.",
          );
        }
      }
      const results = await request<Workflow[]>("agents", {
        op,
        projectId,
        ...(op === "run"
          ? {
              spec,
              reviewed: Object.fromEntries(
                allowed.map((f) => [
                  f.id,
                  JSON.stringify([f.version, f.mode, f.source]),
                ]),
              ),
            }
          : { id: selected }),
      });
      const next = results.filter((w) => w.spec.projectId === projectId);
      setRuns(next);
      setError("");
      if (op === "run") {
        const created = next.find((w) => !runs.some((x) => x.id === w.id));
        setSelected(created?.id ?? "");
        view(created ? "detail" : "history");
      }
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  function rerun(w: Workflow) {
    if (
      !confirm(
        "Open an editable copy in place of your draft? You can undo this change.",
      )
    )
      return;
    const copy = structuredClone(w.spec);
    copy.route = route;
    for (const a of copy.agents)
      if (w.spec.route !== route || !options.includes(a.model)) a.model = "";
    setDraft("");
    canvas.commit(fromSpec(copy));
    canvas.onViewport(undefined);
    view("edit");
  }
  if (page === "edit")
    return (
      <Canvas
        header={header}
        canvas={canvas}
        current={current}
        models={authorized ? options : []}
        files={allowed}
        planning={planning}
        plan={plan}
        notice={error || draft}
        review={() => view("review")}
        history={() => view("history")}
      />
    );
  return (
    <div className="agents" ref={container}>
      <div className="ag-wrap">
        <div className="ag-line">
          <h2>
            {page === "review"
              ? "Review workflow"
              : page === "history"
                ? "Workflow history"
                : page === "detail"
                  ? "Workflow activity"
                  : "Agents"}
          </h2>
          {page === "history" ? (
            <button onClick={() => view("edit")}>
              <ArrowLeft />
              Editor
            </button>
          ) : (
            page !== "review" && (
              <button disabled={planning} onClick={() => view("history")}>
                <History />
                History
              </button>
            )
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {page === "history" && (
          <>
            {!runs.length && (
              <p>
                {loading
                  ? "Loading history…"
                  : "This project has no recorded workflows."}
              </p>
            )}
            {runs.map((w) => (
              <button
                key={w.id}
                className="ag-history"
                onClick={() => {
                  setSelected(w.id);
                  view("detail");
                }}
              >
                <span>
                  {w.spec.objective}
                  <small>
                    {new Date(w.created).toLocaleString()} ·{" "}
                    {w.spec.agents.length} agents · {w.spec.route}
                  </small>
                </span>
                <span>{w.status}</span>
                <ArrowRight />
              </button>
            ))}
          </>
        )}
        {page === "detail" && run && (
          <>
            <h3>{run.spec.objective}</h3>
            <p>
              {new Date(run.created).toLocaleString()} · {run.spec.route} ·{" "}
              {run.status}
            </p>
            <div className="ag-tools">
              {running(run) ? (
                <>
                  {run.status === "paused" ? (
                    <button
                      disabled={busy || run.spec.route !== route}
                      onClick={() => action("resume")}
                    >
                      <Play />
                      Resume
                    </button>
                  ) : (
                    <button disabled={busy} onClick={() => action("pause")}>
                      <Pause />
                      Pause
                    </button>
                  )}
                  <button disabled={busy} onClick={() => action("cancel")}>
                    <Square />
                    Cancel
                  </button>
                </>
              ) : (
                <button disabled={busy} onClick={() => rerun(run)}>
                  <RotateCcw />
                  Prepare rerun
                </button>
              )}
            </div>
            {running(run) && (
              <p>
                Pausing holds future tasks. Active requests can still finish.
              </p>
            )}
            <Graph key={run.id} run={run} />
            <WorkflowOutput run={run} />
          </>
        )}
        {page === "review" && (
          <>
            <h3>{spec.objective}</h3>
            <p>
              {spec.concurrency} concurrent · {spec.timeout}s timeout ·{" "}
              {spec.retries} retries · {pretty(spec.budget)} estimated tokens
            </p>
            {spec.agents.map((a) => (
              <div key={a.id} className="ag-review">
                <strong>
                  {a.name} · {a.role} <small>({a.id})</small>
                </strong>
                <p>
                  {a.model} · {pretty(a.budget)} estimated tokens
                </p>
                <div>{a.objective}</div>
                {a.instructions && <div>{a.instructions}</div>}
                <p>
                  Receives the full output and agent ID from{" "}
                  {a.depends
                    .map(
                      (id) =>
                        spec.agents.find((d) => d.id === id)?.name +
                        " (" +
                        id +
                        ")",
                    )
                    .join(", ") || "no other agents"}
                </p>
                <p>
                  Files ·{" "}
                  {a.files
                    .map((id) => allowed.find((f) => f.id === id))
                    .map((f) => (f ? f.name + " v" + f.version : "Unavailable"))
                    .join(", ") || "None"}
                </p>
              </div>
            ))}
            <div className="ag-consent">
              <strong>{mock ? "Local mock" : "ChatGPT subscription"}</strong>
              <p>
                {mock
                  ? "Local simulation. No model requests or charges."
                  : "Running sends objectives, instructions, selected file excerpts and assigned upstream outputs to OpenAI. Outputs can carry file content to downstream agents. Each request and retry can consume plan allowance or credits. Local estimates and cancellation cannot guarantee a spending limit."}
              </p>
            </div>
            <div className="ag-tools">
              <button disabled={busy} onClick={() => view("edit")}>
                <ArrowLeft />
                Edit
              </button>
              <button
                className="primary"
                disabled={busy || invalid || stale || total > spec.budget}
                onClick={() => action("run")}
              >
                <Check />
                {busy
                  ? "Starting…"
                  : mock
                    ? "Run local mock"
                    : "Send to ChatGPT"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
