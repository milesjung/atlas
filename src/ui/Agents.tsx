"use client";
import Graph from "./Graph";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  History,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react";
import type { AgentSpec, Resource, Workflow, WorkflowSpec } from "../contracts";
import { request, warn } from "./client";
import "./agents.css";

type Props = {
  projectId: string;
  route: string;
  model: string;
  models: string[];
};
type Page = "edit" | "review" | "history" | "detail";
const running = (w: Workflow) =>
  w.status === "running" || w.status === "paused";
const pretty = (value: number) => value.toLocaleString();
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];
function agent(
  id: string,
  model: string,
  name = "",
  role = "",
  objective = "",
  depends: string[] = [],
): AgentSpec {
  return {
    id,
    name,
    role,
    objective,
    instructions: "",
    model,
    files: [],
    depends,
    budget: 5000,
  };
}
function automatic(model: string) {
  return [
    agent(
      "research",
      model,
      "Evidence",
      "Research analyst",
      "Identify relevant evidence in the supplied material. Separate documented facts from assumptions and cite available sources.",
    ),
    agent(
      "critique",
      model,
      "Challenge",
      "Independent reviewer",
      "Test the objective against alternative explanations, risks and missing information.",
    ),
    agent(
      "synthesis",
      model,
      "Synthesis",
      "Editor",
      "Reconcile the evidence and critique. Answer the overall objective, explain uncertainties and recommend next steps.",
      ["research", "critique"],
    ),
  ];
}
const ranges = {
  concurrency: ["Concurrent agents", 1, 3],
  budget: ["Total token estimate", 1000, 100000],
  timeout: ["Timeout in seconds", 10, 600],
  retries: ["Retries", 0, 2],
} as const;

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
function ProjectAgents({ projectId, route, model, models }: Props) {
  const mock = route === "mock";
  const options = mock ? ["Local mock"] : models;
  const current = mock ? "Local mock" : model;
  const [page, setPage] = useState<Page>("edit");
  const [manual, setManual] = useState(false);
  const [draft, setDraft] = useState("");
  const [planning, setPlanning] = useState(false);
  const [spec, setSpec] = useState<WorkflowSpec>(() => ({
    projectId,
    route,
    objective: "",
    concurrency: 2,
    budget: 20000,
    timeout: 120,
    retries: 0,
    agents: automatic(current),
  }));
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
  function edit(id: string, patch: Partial<AgentSpec>) {
    setSpec((old) => ({
      ...old,
      agents: old.agents.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
  }
  function changePlan(custom: boolean) {
    if (custom === manual && !draft) return;
    if (
      !confirm(
        "Replace the current agents? Your objective and limits will stay.",
      )
    )
      return;
    setDraft("");
    setManual(custom);
    setSpec({
      ...spec,
      agents: custom ? [agent("agent-1", current)] : automatic(current),
    });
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
      setSpec({ ...spec, agents: result.agents });
      setManual(true);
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
  function remove(id: string) {
    setSpec({
      ...spec,
      agents: spec.agents
        .filter((a) => a.id !== id)
        .map((a) => ({ ...a, depends: a.depends.filter((d) => d !== id) })),
    });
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
    const copy = structuredClone(w.spec);
    copy.route = route;
    for (const a of copy.agents)
      if (w.spec.route !== route || !options.includes(a.model)) a.model = "";
    setDraft("");
    setSpec(copy);
    setManual(true);
    view("edit");
  }
  function review() {
    if (
      spec.agents.some(
        (a) => !a.name.trim() || !a.role.trim() || !a.objective.trim(),
      ) ||
      !spec.objective.trim()
    )
      return warn(Error("Enter the objective, names and roles."));
    if (total > spec.budget || invalid || stale) return;
    view("review");
  }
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
        {page === "edit" && (
          <form
            inert={planning}
            onSubmit={(e) => {
              e.preventDefault();
              review();
            }}
          >
            <div className="ag-tools">
              <button
                type="button"
                aria-pressed={!manual}
                onClick={() => changePlan(false)}
              >
                Built-in template
              </button>
              <button
                type="button"
                aria-pressed={manual && !draft}
                onClick={() => changePlan(true)}
              >
                Manual
              </button>
            </div>
            <p>
              {draft
                ? draft +
                  ". Review the assignments and choose files before running."
                : manual
                  ? "Configure each agent and choose which earlier outputs it receives."
                  : "Start with two independent analyses and an editor that combines their results. You can edit this built-in plan."}
            </p>
            <label>
              Workflow objective
              <textarea
                required
                maxLength={4000}
                rows={3}
                placeholder="What should the team deliver?"
                value={spec.objective}
                onChange={(e) =>
                  setSpec({ ...spec, objective: e.target.value })
                }
              />
            </label>
            <div className="ag-grid">
              {(Object.keys(ranges) as (keyof typeof ranges)[]).map((k) => {
                const [label, min, max] = ranges[k];
                return (
                  <label key={k}>
                    {label}
                    <input
                      required
                      type="number"
                      min={min}
                      max={max}
                      value={spec[k]}
                      placeholder={k === "retries" ? "0" : undefined}
                      onChange={(e) =>
                        setSpec({ ...spec, [k]: Number(e.target.value) })
                      }
                    />
                  </label>
                );
              })}
            </div>
            <div className="ag-consent ag-planner">
              <strong>
                {mock
                  ? "Offline planner sample"
                  : "ChatGPT planner · " + current}
              </strong>
              <p>
                {mock
                  ? "Preview a fixed sample locally. No model request or charges."
                  : "One ChatGPT subscription request sends only the objective and planning instructions to OpenAI. It may use allowance or credits. The planner has 60 seconds and separate limits of 4,096 estimated tokens each for input and output."}{" "}
                A draft replaces the agents below. No files are granted and no
                agents start.
              </p>
              <button
                type="button"
                disabled={
                  busy ||
                  planning ||
                  !authorized ||
                  !options.includes(current) ||
                  !spec.objective.trim() ||
                  !Number.isInteger(spec.budget) ||
                  spec.budget < 1000 ||
                  spec.budget > 100000
                }
                onClick={plan}
              >
                {planning
                  ? "Drafting…"
                  : mock
                    ? "Draft sample plan"
                    : "Draft with ChatGPT"}
              </button>
            </div>
            {spec.agents.map((a, i) => (
              <details key={a.id} open={manual || i === 0}>
                <summary>
                  {i + 1}. {a.name || "New agent"}{" "}
                  <span>{pretty(a.budget)} tokens</span>
                </summary>
                <div className="ag-grid">
                  <label>
                    Name
                    <input
                      required
                      maxLength={120}
                      value={a.name}
                      onChange={(e) => edit(a.id, { name: e.target.value })}
                    />
                  </label>
                  <label>
                    Role
                    <input
                      required
                      maxLength={500}
                      value={a.role}
                      onChange={(e) => edit(a.id, { role: e.target.value })}
                    />
                  </label>
                  <label>
                    Model
                    <select
                      required
                      value={options.includes(a.model) ? a.model : ""}
                      onChange={(e) => edit(a.id, { model: e.target.value })}
                    >
                      <option value="" disabled>
                        Select an available model
                      </option>
                      {options.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Estimated budget
                    <input
                      required
                      type="number"
                      min={1000}
                      max={100000}
                      value={a.budget || ""}
                      onChange={(e) =>
                        edit(a.id, { budget: Number(e.target.value) })
                      }
                    />
                  </label>
                </div>
                <label>
                  Agent objective
                  <textarea
                    required
                    maxLength={4000}
                    value={a.objective}
                    onChange={(e) => edit(a.id, { objective: e.target.value })}
                  />
                </label>
                <label>
                  Additional instructions
                  <textarea
                    maxLength={8000}
                    value={a.instructions}
                    onChange={(e) =>
                      edit(a.id, { instructions: e.target.value })
                    }
                  />
                </label>
                {i > 0 && (
                  <fieldset>
                    <legend>Receive outputs from</legend>
                    {spec.agents.slice(0, i).map((d) => (
                      <label key={d.id}>
                        <input
                          type="checkbox"
                          checked={a.depends.includes(d.id)}
                          onChange={() =>
                            edit(a.id, { depends: toggle(a.depends, d.id) })
                          }
                        />
                        {d.name || d.id}
                      </label>
                    ))}
                  </fieldset>
                )}
                <fieldset>
                  <legend>Allowed project files</legend>
                  {!allowed.length && <p>No available files.</p>}
                  {allowed.map((f) => (
                    <label key={f.id}>
                      <input
                        type="checkbox"
                        checked={a.files.includes(f.id)}
                        disabled={
                          a.files.length >= 32 && !a.files.includes(f.id)
                        }
                        onChange={() =>
                          edit(a.id, { files: toggle(a.files, f.id) })
                        }
                      />
                      {f.name} · v{f.version}
                    </label>
                  ))}
                  {a.files
                    .filter((id) => !allowed.some((f) => f.id === id))
                    .map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          edit(a.id, { files: toggle(a.files, id) })
                        }
                      >
                        Remove unavailable file
                      </button>
                    ))}
                </fieldset>
                {spec.agents.length > 1 && (
                  <button type="button" onClick={() => remove(a.id)}>
                    <Trash2 />
                    Remove agent
                  </button>
                )}
              </details>
            ))}
            <div className="ag-tools">
              <button
                type="button"
                disabled={spec.agents.length >= 8}
                onClick={() =>
                  setSpec({
                    ...spec,
                    agents: [
                      ...spec.agents,
                      agent(
                        "agent-" + crypto.randomUUID().slice(0, 8),
                        current,
                      ),
                    ],
                  })
                }
              >
                <Plus />
                Add agent
              </button>
            </div>
            <p>
              {pretty(total)} of {pretty(spec.budget)} estimated tokens
              allocated
            </p>
            {total > spec.budget && (
              <p role="alert">
                Reduce the agent allocations or increase the total.
              </p>
            )}
            {invalid && (
              <p role="alert">
                Choose an available model for each agent. Connect ChatGPT in
                Settings to load subscription models.
              </p>
            )}
            {stale && (
              <p role="alert">Remove unavailable files before continuing.</p>
            )}
            <button
              className="primary"
              disabled={total > spec.budget || invalid || stale || busy}
            >
              Review workflow
              <ArrowRight />
            </button>
          </form>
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
                  {a.name} · {a.role}
                </strong>
                <p>
                  {a.model} · {pretty(a.budget)} estimated tokens
                </p>
                <div>{a.objective}</div>
                {a.instructions && <div>{a.instructions}</div>}
                <p>
                  Inputs from{" "}
                  {a.depends
                    .map((id) => spec.agents.find((d) => d.id === id)?.name)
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
