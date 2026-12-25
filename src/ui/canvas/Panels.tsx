import { useId, useState, type ReactNode } from "react";
import {
  Bot,
  ChevronRight,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
  ArrowRight,
} from "lucide-react";
import type { AgentSpec, Resource, WorkflowSpec } from "../../contracts";
import type { Draft, Frame, Link, PanelProps } from "./types";
import { configuration } from "./history";
import {
  minFrameSize,
  resizeFrame,
  withMembers,
  fitMembers,
} from "./operations";
import "./panels.css";

const ranges = {
  concurrency: ["Concurrent agents", 1, 3],
  budget: ["Total token estimate", 1000, 100000],
  timeout: ["Timeout in seconds", 10, 600],
  retries: ["Retries", 0, 2],
} as const;
type Numeric = keyof typeof ranges;
const numbers = Object.keys(ranges) as Numeric[];
const pretty = (n: number) => n.toLocaleString();
const allocation = (spec: WorkflowSpec) =>
  spec.agents.reduce((sum, a) => sum + Math.max(a.budget, 0), 0);
const eligible = (spec: WorkflowSpec, files: Resource[]) =>
  files.filter((f) => f.projectId === spec.projectId && f.mode !== "excluded");
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
const display = (agents: AgentSpec[], id: string) => {
  const i = agents.findIndex((a) => a.id === id),
    name = agents[i]?.name.trim();
  return name
    ? agents.some((a) => a.id !== id && a.name.trim() === name)
      ? name + " (#" + (i + 1) + ")"
      : name
    : "Agent " + (i + 1);
};
function numberError(value: number, k: Numeric) {
  const [, min, max] = ranges[k];
  return Number.isInteger(value) && value >= min && value <= max
    ? undefined
    : "Enter a whole number from " + pretty(min) + " to " + pretty(max) + ".";
}
function required(value: string, max: number, label: string) {
  if (!value.trim()) return "Enter " + label + ".";
  if (value.length > max || value.includes("\0"))
    return "Use up to " + pretty(max) + " characters without nulls.";
}
function settingsErrors(spec: WorkflowSpec) {
  return {
    objective: required(spec.objective, 4000, "a workflow objective"),
    concurrency: numberError(spec.concurrency, "concurrency"),
    budget:
      numberError(spec.budget, "budget") ||
      (allocation(spec) > spec.budget
        ? "Increase the total or lower agent budgets."
        : undefined),
    timeout: numberError(spec.timeout, "timeout"),
    retries: numberError(spec.retries, "retries"),
  };
}
function agentErrors(a: AgentSpec, models: string[], allowed: Resource[]) {
  return {
    name: required(a.name, 120, "a name"),
    role: required(a.role, 500, "a role"),
    objective: required(a.objective, 4000, "an objective"),
    instructions:
      a.instructions.length > 8000 ? "Use up to 8,000 characters." : undefined,
    model: !models.length
      ? "Connect ChatGPT in Settings to load models."
      : !models.includes(a.model)
        ? "Select an available model."
        : undefined,
    budget: numberError(a.budget, "budget"),
    files: a.files.some((id) => !allowed.some((f) => f.id === id))
      ? "Remove unavailable files before continuing."
      : a.files.length > 32
        ? "Choose up to 32 files."
        : undefined,
  };
}
export function issue(
  d: Draft,
  models: string[],
  files: Resource[],
): { id?: string; field: string; message: string } | undefined {
  for (const [field, message] of Object.entries(settingsErrors(d.spec)))
    if (message) return { field, message };
  const allowed = eligible(d.spec, files);
  for (const a of d.spec.agents) {
    for (const [field, message] of Object.entries(
      agentErrors(a, models, allowed),
    ))
      if (message) return { id: a.id, field, message };
  }
}

type FieldProps = {
  label: string;
  field: string;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  rows?: number;
  range?: Numeric;
  children?: ReactNode;
};
function Field({
  label,
  field,
  error,
  value,
  onChange,
  max,
  rows,
  range,
  children,
}: FieldProps) {
  const id = useId();
  const [visited, setVisited] = useState(false);
  const invalid = !!error && (visited || !!children || !!range);
  const props = {
    id,
    value,
    "data-field": field,
    "aria-invalid": invalid,
    "aria-describedby": invalid ? id + "-error" : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onBlur: () => setVisited(true),
  };
  return (
    <div className="ac-field">
      <label htmlFor={id}>{label}</label>
      {children ? (
        <select {...props}>{children}</select>
      ) : rows ? (
        <textarea rows={rows} maxLength={max} {...props} />
      ) : range ? (
        <input
          type="number"
          min={ranges[range][1]}
          max={ranges[range][2]}
          {...props}
        />
      ) : (
        <input maxLength={max} {...props} />
      )}
      {invalid && <small id={id + "-error"}>{error}</small>}
    </div>
  );
}

function numberValue(n: number) {
  return n === -1 ? "" : String(n);
}
function parse(value: string) {
  return value === "" ? -1 : Number(value);
}

function Settings({
  d,
  commit,
  review,
  plan,
  planning,
  current,
  models,
}: PanelProps) {
  const { spec } = d,
    errors = settingsErrors(spec),
    total = allocation(spec),
    mock = spec.route === "mock";
  const patch = (updates: Partial<WorkflowSpec>) =>
    commit({ ...d, spec: { ...spec, ...updates } });
  return (
    <>
      <Field
        label="Workflow objective"
        field="objective"
        error={errors.objective}
        value={spec.objective}
        rows={2}
        max={4000}
        onChange={(objective) => patch({ objective })}
      />
      {numbers.map((k) => (
        <Field
          key={k}
          label={ranges[k][0]}
          field={k}
          error={errors[k]}
          range={k}
          value={numberValue(spec[k])}
          onChange={(v) => patch({ [k]: parse(v) })}
        />
      ))}
      <div className="ac-allocation">
        {pretty(total)} of {pretty(Math.max(0, spec.budget))} tokens allocated
        <progress
          max={Math.max(1, spec.budget)}
          value={total}
          aria-label="Token allocation"
        />
      </div>
      <button
        className="ac-review-action"
        disabled={!spec.agents.length || planning}
        onClick={review}
      >
        Review workflow <ArrowRight />
      </button>
      <details>
        <summary>
          Planner
          <ChevronRight />
        </summary>
        <p>
          {mock
            ? "Preview a fixed offline sample. No model request or charges."
            : "Send the objective and planning instructions to OpenAI using " +
              current +
              " on your ChatGPT subscription. One request may use allowance or credits. The planner has 60 seconds and separate limits of 4,096 estimated tokens each for input and output."}{" "}
          The draft replaces the team and clears file selections. Running
          requires separate approval.
        </p>
        <button
          className="ac-outlined"
          disabled={
            planning ||
            !!errors.objective ||
            !!numberError(spec.budget, "budget") ||
            !models.includes(current) ||
            (!mock && spec.route !== "chatgpt")
          }
          onClick={plan}
        >
          {planning
            ? "Drafting…"
            : mock
              ? "Draft sample plan"
              : "Draft with ChatGPT"}
        </button>
      </details>
    </>
  );
}

function Handoffs({
  p,
  a,
  incoming,
}: {
  p: PanelProps;
  a: AgentSpec;
  incoming: boolean;
}) {
  const { agents } = p.d.spec;
  const others = agents.filter((b) => b.id !== a.id);
  const has = (b: AgentSpec) =>
    incoming ? a.depends.includes(b.id) : b.depends.includes(a.id);
  const names = others
    .filter(has)
    .map((b) => display(agents, b.id))
    .join(", ");
  return (
    <details data-field={incoming ? "inputs" : "outputs"}>
      <summary>
        {incoming ? "Inputs" : "Outputs"}{" "}
        <span title={names}>{names || "None"}</span>
        <ChevronRight />
      </summary>
      <p>
        {!others.length
          ? "Add another agent to connect."
          : incoming
            ? "Receive outputs from"
            : "Send output to"}
      </p>
      {others.map((b) => {
        const link = incoming
          ? { source: b.id, target: a.id }
          : { source: a.id, target: b.id };
        return (
          <label key={b.id}>
            <input
              type="checkbox"
              checked={has(b)}
              onChange={(e) =>
                e.target.checked ? p.connect(link) : p.disconnect(link)
              }
            />
            {display(agents, b.id)}
          </label>
        );
      })}
    </details>
  );
}

function Inspector({ p, a }: { p: PanelProps; a: AgentSpec }) {
  const { d, models, save, commit } = p,
    { spec } = d,
    allowed = eligible(spec, p.files);
  const errors = agentErrors(a, models, allowed);
  const patch = (updates: Partial<AgentSpec>) =>
    commit({
      ...d,
      spec: {
        ...spec,
        agents: spec.agents.map((b) =>
          b.id === a.id ? { ...a, ...updates } : b,
        ),
      },
    });
  const changeFile = (id: string) => patch({ files: toggle(a.files, id) });
  return (
    <>
      <Field
        label="Name"
        field="name"
        value={a.name}
        error={errors.name}
        onChange={(name) => patch({ name })}
        max={120}
      />
      <Field
        label="Role"
        field="role"
        value={a.role}
        error={errors.role}
        onChange={(role) => patch({ role })}
        max={500}
      />
      <Field
        label="Objective"
        field="objective"
        value={a.objective}
        error={errors.objective}
        onChange={(objective) => patch({ objective })}
        rows={2}
        max={4000}
      />
      <Field
        label="Instructions"
        field="instructions"
        value={a.instructions}
        error={errors.instructions}
        onChange={(instructions) => patch({ instructions })}
        rows={1}
        max={8000}
      />
      <Field
        label="Model"
        field="model"
        value={a.model}
        error={errors.model}
        onChange={(model) => patch({ model })}
      >
        {!models.includes(a.model) && (
          <option value={a.model} disabled>
            {a.model ? a.model + " (unavailable)" : "Select an available model"}
          </option>
        )}
        {models.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </Field>
      <Field
        label="Token budget"
        field="budget"
        value={numberValue(a.budget)}
        error={errors.budget}
        onChange={(value) => patch({ budget: parse(value) })}
        range="budget"
      />
      <details open={errors.files ? true : undefined}>
        <summary data-field="files">
          Allowed files <span>{a.files.length || "None"}</span>
          <ChevronRight />
        </summary>
        {!allowed.length && <p>No available project files.</p>}
        {errors.files && <small>{errors.files}</small>}
        {a.files
          .filter((id) => !allowed.some((f) => f.id === id))
          .map((id) => (
            <button
              className="ac-negative"
              key={id}
              onClick={() => changeFile(id)}
            >
              Remove unavailable file
            </button>
          ))}
        {allowed.map((f) => (
          <label key={f.id}>
            <input
              type="checkbox"
              checked={a.files.includes(f.id)}
              disabled={a.files.length >= 32 && !a.files.includes(f.id)}
              onChange={() => changeFile(f.id)}
            />
            {f.name} · v{f.version}
          </label>
        ))}
      </details>
      <Handoffs p={p} a={a} incoming />
      <Handoffs p={p} a={a} incoming={false} />
      <button className="ac-outlined" onClick={save}>
        Save to library
      </button>
      <button className="ac-negative" onClick={p.remove}>
        Delete agent
      </button>
    </>
  );
}

function Cable({ p, link }: { p: PanelProps; link: Link }) {
  const { agents } = p.d.spec;
  const { source, target } = link;
  return (
    <>
      <div className="ac-kicker">Handoff</div>
      <div>
        {display(agents, target)} waits for {display(agents, source)} to finish
        and receives its output text and agent ID.
      </div>
      {(["source", "target"] as const).map((k) => (
        <Field
          key={k}
          field={k}
          label={k === "source" ? "From · output" : "To · input"}
          value={link[k]}
          onChange={(id) => p.connect({ ...link, [k]: id }, link)}
        >
          {agents.map((a) => (
            <option
              key={a.id}
              value={a.id}
              disabled={a.id === (k === "source" ? target : source)}
            >
              {display(agents, a.id)}
            </option>
          ))}
        </Field>
      ))}
      <p>
        Output may contain file excerpts. This cable does not grant access to
        the source agent’s files.
      </p>
      <div className="ac-group">
        <button disabled={agents.length >= 8} onClick={() => p.insert(link)}>
          Insert agent <Plus />
        </button>
        <button
          onClick={() => p.connect({ source: target, target: source }, link)}
        >
          Reverse direction
        </button>
      </div>
      <button className="ac-negative" onClick={() => p.disconnect(link)}>
        Disconnect
      </button>
    </>
  );
}
function FramePanel({ p, f }: { p: PanelProps; f: Frame }) {
  const { d, commit } = p,
    { agents } = d.spec;
  const patch = (updates: Partial<Frame>) =>
    commit({
      ...d,
      frames: d.frames.map((b) => (b.id === f.id ? { ...f, ...updates } : b)),
    });
  function dimension(axis: "width" | "height") {
    const value = Math.round(f[axis]);
    return (
      <div className="ac-field">
        <label htmlFor={"ac-frame-" + axis}>
          {axis === "width" ? "Width" : "Height"}
        </label>
        <input
          id={"ac-frame-" + axis}
          key={value}
          type="number"
          min={minFrameSize[axis]}
          max={100000}
          defaultValue={value}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.value = String(value);
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const input = e.currentTarget;
            const next = input.valueAsNumber;
            if (
              !Number.isSafeInteger(next) ||
              next === value ||
              input.validity.rangeOverflow
            ) {
              input.value = String(value);
              return;
            }
            const size = Math.max(minFrameSize[axis], next);
            input.value = String(size);
            commit(
              resizeFrame(
                d,
                f,
                axis === "width" ? size : f.width,
                axis === "height" ? size : f.height,
              ),
            );
          }}
        />
      </div>
    );
  }
  return (
    <>
      <Field
        field="frame"
        label="Frame name"
        value={f.name}
        max={120}
        onChange={(name) => patch({ name })}
      />
      {!f.collapsed && (
        <div className="ac-frame-size">
          {dimension("width")}
          {dimension("height")}
        </div>
      )}
      <fieldset>
        <legend>Members</legend>
        <p>
          Choose agents explicitly. Moving a card never changes membership or
          handoffs.
        </p>
        {agents.map((a) => {
          const other = d.frames.find(
            (b) => b.id !== f.id && b.members.includes(a.id),
          );
          return (
            <label key={a.id}>
              <input
                type="checkbox"
                checked={f.members.includes(a.id)}
                disabled={!!other}
                onChange={() =>
                  patch(withMembers(f, toggle(f.members, a.id), d.positions))
                }
              />
              {display(agents, a.id)}{" "}
              {other && " · In " + (other.name || "another frame")}
            </label>
          );
        })}
      </fieldset>
      <div className="ac-group">
        {!f.collapsed && f.members.length > 0 && (
          <button onClick={() => patch(fitMembers(d, f))}>
            Fit to members
          </button>
        )}
        <button onClick={() => patch({ collapsed: !f.collapsed })}>
          {f.collapsed ? "Expand" : "Collapse"} frame
        </button>
        <button
          disabled={agents.length + f.members.length > 8}
          onClick={p.duplicate}
        >
          Duplicate frame
        </button>
        {agents.length + f.members.length > 8 && (
          <p>Duplicating this frame would exceed eight agents.</p>
        )}
        <button onClick={p.ungroup}>Ungroup</button>
      </div>
    </>
  );
}
const roles = [
  [
    "Evidence",
    "Research analyst",
    "Identify relevant evidence, separate documented facts from assumptions and cite sources.",
  ],
  [
    "Challenge",
    "Independent reviewer",
    "Test the objective against alternative explanations, risks and missing information.",
  ],
  [
    "Synthesis",
    "Editor",
    "Reconcile the evidence and critique. Answer the overall objective and explain uncertainties.",
  ],
];
function Library(p: PanelProps) {
  const full = p.d.spec.agents.length >= 8;
  function place(a?: AgentSpec, idea = false) {
    return (
      <button
        className={a ? "ac-place" : "ac-place ac-blank"}
        disabled={full}
        draggable={!full}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "copy";
          e.dataTransfer.setData(
            "application/atlas-agent",
            JSON.stringify(a ?? {}),
          );
        }}
        onClick={() => p.add(a)}
      >
        {!a && <Bot />}
        <span>{a?.name || "Blank agent"}</span>
        {idea ? <Plus /> : <GripVertical />}
      </button>
    );
  }
  return (
    <>
      {full && (
        <p>The canvas has eight agents. Remove an agent to add another.</p>
      )}
      {place()}
      <div className="ac-group">
        <div className="ac-kicker">My agents</div>
        {!p.presets.length && (
          <p>Save a configuration from an agent’s inspector.</p>
        )}
        {p.presets.map((a) => (
          <div key={a.id} className="ac-preset">
            {place(a)}
            <button
              aria-label={"Rename " + a.name}
              onClick={() => {
                const name = prompt("Rename saved agent", a.name)?.trim();
                if (name && name !== a.name)
                  p.renamePreset(a.id, name.slice(0, 120));
              }}
            >
              <Pencil />
            </button>
            <button
              aria-label={"Delete " + a.name}
              onClick={() => {
                if (
                  confirm(
                    "Delete " +
                      a.name +
                      " from your library? Placed agents stay on the canvas.",
                  )
                )
                  p.deletePreset(a.id);
              }}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
      <details open>
        <summary>
          Role ideas <ChevronRight />
        </summary>
        {roles.map(([name, role, objective]) => (
          <div key={name}>
            {place(
              configuration(
                { name, role, objective },
                name.toLowerCase(),
                p.models.includes(p.current) ? p.current : "",
              ),
              true,
            )}
          </div>
        ))}
        <p>Drag a role onto the canvas to create one editable agent.</p>
      </details>
    </>
  );
}

export default function Panels(p: PanelProps) {
  const { panel, d, selected, cable } = p,
    { agents } = d.spec;
  const a = agents.find((a) => a.id === selected[0]),
    f = d.frames.find((f) => f.id === selected[0]);
  let title: string, content: ReactNode;
  if (panel === "agent" && a) {
    title = a.name.trim() || "New agent";
    content = <Inspector p={p} a={a} />;
  } else if (panel === "frame" && f) {
    title = f.name.trim() || "Frame";
    content = <FramePanel p={p} f={f} />;
  } else if (panel === "library") {
    title = "Agent library";
    content = <Library {...p} />;
  } else if (panel === "settings") {
    title = "Run settings";
    content = <Settings {...p} />;
  } else if (panel === "cable" && cable) {
    title =
      display(agents, cable.source) + " → " + display(agents, cable.target);
    content = <Cable p={p} link={cable} />;
  } else return null;
  return (
    <aside
      key={panel + "-" + selected[0]}
      className={"ac-panel" + (panel === "library" ? " ac-library" : "")}
      aria-label={title}
    >
      <div className="ac-panel-head">
        <h2>{title}</h2>
        <button aria-label="Close panel" onClick={p.close}>
          <X />
        </button>
      </div>
      {content}
    </aside>
  );
}
