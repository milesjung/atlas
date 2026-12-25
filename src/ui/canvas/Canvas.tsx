import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import {
  ArrowRight,
  Bot,
  ChevronDown,
  Clock3,
  Frame,
  MousePointer2,
  PanelLeft,
  Redo2,
  SlidersHorizontal,
  Spline,
  Undo2,
  X,
} from "lucide-react";
import type { AgentSpec, Resource } from "../../contracts";
import type { Draft, Link, Panel, Point, Tool } from "./types";
import type { useCanvas } from "./useCanvas";
import { configuration, empty } from "./history";
import * as ops from "./operations";
import Panels, { issue } from "./Panels";
import Surface, { canvasFit } from "./Surface";
import { Commands, type Command } from "./Commands";
import "./canvas.css";

type Props = {
  header: HTMLDivElement | null;
  canvas: ReturnType<typeof useCanvas>;
  models: string[];
  files: Resource[];
  current: string;
  review: () => void;
  history: () => void;
  planning: boolean;
  plan: () => Promise<void>;
  notice: string;
};
const uid = () => crypto.randomUUID();
const count = (v: number) =>
  v >= 1000 && v % 100 === 0 ? v / 1000 + "k" : Math.max(v, 0).toLocaleString();
export default function Canvas(props: Props) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}
function Editor({
  header,
  canvas,
  models,
  files,
  current,
  review,
  history,
  planning,
  plan,
  notice,
}: Props) {
  const { d, canUndo, canRedo, presets, setPresets, onViewport, viewport } =
    canvas;
  const { spec } = d,
    agents = spec.agents;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const pointer = useRef<Point | null>(null);
  const previous = useRef<HTMLElement | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [panel, setPanel] = useState<Panel>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [cable, setCable] = useState<Link | null>(null);
  const [palette, setPalette] = useState<Point | null>(null);
  const [message, report] = useState("");
  const [dismissed, dismiss] = useState("");
  const [options, toggleOptions] = useState(false);
  const flow = useReactFlow();
  const agent =
    selected.length === 1
      ? agents.find((a) => a.id === selected[0])
      : undefined;
  const frame =
    selected.length === 1
      ? d.frames.find((f) => f.id === selected[0])
      : undefined;
  const allocated = agents.reduce((sum, a) => sum + Math.max(a.budget, 0), 0);

  const mac = /Mac|iPhone|iPad/.test(navigator.platform),
    mod = mac ? "⌘" : "Ctrl+";
  const full = agents.length >= 8;
  function commit(next: Draft) {
    report("");
    canvas.commit(next);
  }
  function attempt(run: () => void) {
    try {
      run();
    } catch (e) {
      report(e instanceof Error ? e.message : "Could not edit canvas.");
    }
  }
  function select(ids: string[], inspect = true) {
    setSelected(ids);
    setCable(null);
    toggleOptions(false);
    setPanel(
      inspect && ids.length === 1
        ? d.frames.some((f) => f.id === ids[0])
          ? "frame"
          : "agent"
        : null,
    );
  }
  function inspect(link: Link) {
    setSelected([]);
    setCable(link);
    setPanel("cable");
  }
  function close() {
    setPanel(null);
    root?.focus({ preventScroll: true });
  }
  function focus(field: string) {
    requestAnimationFrame(() => {
      const el = root?.querySelector<HTMLElement>(
        '[data-field="' + field + '"]',
      );
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.querySelector("summary")?.focus();
      } else {
        if (el?.parentElement instanceof HTMLDetailsElement)
          el.parentElement.open = true;
        el?.focus();
      }
    });
  }
  function validate() {
    const problem = issue(d, models, files);
    if (problem) {
      if (problem.id) {
        if (
          d.frames.some((f) => f.collapsed && f.members.includes(problem.id!))
        )
          commit({
            ...d,
            frames: d.frames.map((f) =>
              f.members.includes(problem.id!) ? { ...f, collapsed: false } : f,
            ),
          });
        select([problem.id]);
      } else setPanel("settings");
      report(problem.message);
      focus(problem.field);
      return;
    }
    if (agents.length)
      attempt(() => {
        ops.serialize(d);
        review();
      });
  }
  function fit() {
    requestAnimationFrame(() => void flow.fitView(canvasFit));
  }
  function center() {
    const rect = root!.querySelector(".ac-stage")!.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  function free(p: Point) {
    const result = { ...p };
    while (
      Object.values(d.positions).some(
        (v) => Math.abs(v.x - result.x) < 222 && Math.abs(v.y - result.y) < 126,
      )
    )
      result.y += 144;
    return result;
  }
  function add(
    preset?: AgentSpec,
    point?: Point,
    source?: string,
    insert?: Link,
  ) {
    attempt(() => {
      const a = configuration(
        preset || {},
        uid(),
        models.includes(current) ? current : "",
      );
      const c = flow.screenToFlowPosition(center());
      let next = ops.add(
        d,
        a,
        point ?? free({ x: c.x - 104, y: c.y - 56 }),
        insert,
      );
      if (source) next = ops.connect(next, { source, target: a.id });
      commit(next);
      select([a.id]);
      setTool("select");
      focus("name");
    });
  }
  function insert(link: Link) {
    const a = d.positions[link.source],
      b = d.positions[link.target];
    add(
      undefined,
      free({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      undefined,
      link,
    );
  }
  function connect(link: Link, old?: Link) {
    attempt(() => {
      commit(ops.connect(d, link, old));
      if (old) inspect(link);
      setTool("select");
    });
  }
  function disconnect(link: Link) {
    attempt(() => {
      commit(ops.disconnect(d, link));
      if (cable) select([]);
    });
  }
  function remove() {
    if (cable) return disconnect(cable);
    if (selected.length)
      attempt(() => {
        commit(ops.remove(d, selected));
        select([]);
      });
  }
  function duplicate() {
    attempt(() => {
      const next = ops.duplicate(d, selected, uid);
      const copies = next.frames.slice(d.frames.length);
      const members = new Set(copies.flatMap((f) => f.members));
      commit(next);
      fit();
      select(
        [
          ...copies,
          ...next.spec.agents
            .slice(agents.length)
            .filter((a) => !members.has(a.id)),
        ].map((v) => v.id),
        false,
      );
    });
  }
  function save() {
    if (!agent) return;
    const name = agent.name.trim() || prompt("Library name")?.trim();
    if (!name) return;
    setPresets([
      ...presets,
      configuration({ ...agent, name: name.slice(0, 120) }, uid(), current),
    ]);
    report("Saved to agent library.");
  }
  function group() {
    if (!selected.length) {
      setTool("frame");
      close();
      return;
    }
    attempt(() => {
      const id = uid();
      commit(ops.group(d, selected, id));
      select([id], false);
      setPanel("frame");
      focus("frame");
    });
  }
  function ungroup() {
    if (frame) {
      commit(ops.ungroup(d, frame.id));
      select([], false);
    }
  }
  function draw(rect: Point & { width: number; height: number }) {
    const id = uid();
    commit({
      ...d,
      frames: [
        ...d.frames,
        { ...rect, id, name: "Frame", members: [], collapsed: false },
      ],
    });
    select([id], false);
    setPanel("frame");
    setTool("select");
    focus("frame");
  }
  function travel(action: "undo" | "redo") {
    if (action === "undo" ? !canUndo : !canRedo) return;
    canvas.commit(action);
    select([]);
    setTool("select");
    report("");
  }
  function tidy() {
    commit(ops.tidy(d));
    select([]);
    fit();
  }
  function menu(p: Point, ids?: string[]) {
    if (ids) select(ids, false);
    else setPanel(null);
    previous.current = document.activeElement as HTMLElement;
    setPalette(p);
    toggleOptions(false);
  }
  function closeMenu() {
    setPalette(null);
    (previous.current?.isConnected ? previous.current : root)?.focus({
      preventScroll: true,
    });
  }
  function toggle(p: Panel) {
    select([]);
    setPanel(p === panel ? null : p);
    setTool("select");
  }
  function newCanvas() {
    if (
      !confirm(
        "Start an empty canvas? This replaces your saved draft. You can undo until you leave the editor.",
      )
    )
      return;
    if (canvas.blocked) canvas.unblock(false);
    commit(empty(spec.projectId, spec.route));
    select([]);
    setTool("select");
    void flow.setViewport({ x: 0, y: 0, zoom: 1 });
  }
  function rename() {
    const title = prompt("Canvas name", d.title)?.trim();
    if (title) commit({ ...d, title: title.slice(0, 100) });
    toggleOptions(false);
  }
  const actions: Command[] = [];
  function command(label: string, run: () => void, shortcut?: string) {
    actions.push({ label, run, shortcut });
  }
  const copies = new Set([
    ...selected.filter((id) => agents.some((a) => a.id === id)),
    ...d.frames
      .filter((f) => selected.includes(f.id))
      .flatMap((f) => f.members),
  ]);
  const duplicable = !!selected.length && agents.length + copies.size <= 8;
  if (duplicable)
    command(
      "Duplicate " + (agent?.name || frame?.name || "selection"),
      duplicate,
      mod + "D",
    );
  if (agent) {
    command("Save to agent library", save);
    if (agents.length > 1)
      command("Connect to…", () => {
        setPanel("agent");
        focus("outputs");
      });
    for (const l of ops
      .links(d)
      .filter((l) => [l.source, l.target].includes(agent.id))) {
      const label = [l.source, l.target]
        .map((id) => agents.find((a) => a.id === id)?.name || id)
        .join(" → ");
      command("Disconnect " + label, () => disconnect(l));
      command("Inspect " + label, () => inspect(l));
    }
  }
  if (cable) {
    if (!full) command("Insert agent on cable", () => insert(cable));
    command("Reverse direction", () =>
      connect({ source: cable.target, target: cable.source }, cable),
    );
    command("Disconnect", remove, "⌫");
  }
  if (selected.length && !d.frames.some((f) => selected.includes(f.id)))
    command("Group in frame", group, mod + "G");
  if (frame) command("Ungroup frame", ungroup, mod + "⇧G");
  if (selected.length) command("Delete selection", remove, "⌫");
  if (!full) command("Add agent", () => add());
  if (!selected.length) command("Draw frame", group);
  command("Agent library", () => toggle("library"));
  command("Run settings", () => toggle("settings"));
  if (agents.length || d.frames.length) {
    command("Fit view", fit, "F");
    command("Tidy layout", tidy);
  }
  if (canUndo) command("Undo", () => travel("undo"), mod + "Z");
  if (canRedo) command("Redo", () => travel("redo"), mod + "⇧Z");
  command("Rename canvas", rename);
  command("New canvas", newCanvas);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (
        planning ||
        palette ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector("[role=dialog]") ||
        !(e.target instanceof Element) ||
        e.target.closest("input,textarea,select,[contenteditable=true]")
      )
        return;
      const key = e.key.toLowerCase();
      const cmd = mac ? e.metaKey : e.ctrlKey;
      if (e.target !== document.body && !e.target.closest(".agents-main"))
        return;
      if (cmd && key === "z") travel(e.shiftKey ? "redo" : "undo");
      else if (cmd && key === "y") travel("redo");
      else if (cmd && key === "d" && selected.length) duplicate();
      else if (cmd && key === "g" && selected.length) {
        if (e.shiftKey) ungroup();
        else group();
      } else if (cmd || e.altKey) return;
      else if (key === "/") menu(pointer.current ?? center());
      else if (key === "escape") {
        select([]);
        setTool("select");
        close();
      } else if (key === "delete" || key === "backspace") remove();
      else if (key === "f") fit();
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const common = {
    d,
    selected,
    cable,
    commit,
    connect,
    insert,
    add,
    duplicate,
    remove,
    save,
    ungroup,
    disconnect,
    panel,
  };
  const alert =
    canvas.warning || message || (notice !== dismissed ? notice : "");
  return (
    <div
      className="ac"
      ref={setRoot}
      tabIndex={-1}
      onPointerMove={(e) => {
        pointer.current = { x: e.clientX, y: e.clientY };
      }}
    >
      {header &&
        createPortal(
          <div className="ac-bar" inert={planning}>
            <button
              className="ac-title"
              onClick={() => toggleOptions(!options)}
              aria-expanded={options}
            >
              <span>{d.title}</span>
              <ChevronDown />
            </button>
            {options && (
              <div className="ac-dropdown">
                <button onClick={rename}>Rename canvas</button>
                <button onClick={newCanvas}>New canvas</button>
                <button
                  onClick={() => {
                    toggleOptions(false);
                    tidy();
                  }}
                >
                  Tidy layout
                </button>
              </div>
            )}
            <div className="ac-totals">
              <span>
                {agents.length} agent{agents.length !== 1 ? "s" : ""}　·　
              </span>
              {count(allocated)} / {count(spec.budget)} tokens
            </div>
            <button aria-label="History" title="History" onClick={history}>
              <Clock3 />
              <span>History</span>
            </button>
            <button
              className="ac-settings"
              aria-label="Run settings"
              title="Run settings"
              onClick={() => toggle("settings")}
            >
              <SlidersHorizontal />
              <span>Run settings</span>
            </button>
            <button
              className="ac-primary"
              aria-label="Review workflow"
              onClick={validate}
              disabled={!agents.length}
            >
              Review <ArrowRight />
            </button>
          </div>,
          header,
        )}
      <div className="ac-body" inert={planning}>
        <div className="ac-stage">
          <Surface
            {...common}
            report={report}
            tool={tool}
            setTool={setTool}
            select={select}
            inspect={inspect}
            menu={menu}
            frame={draw}
            viewport={viewport}
            onViewport={onViewport}
          />
          <div className="ac-toolbar" role="group" aria-label="Canvas tools">
            <button
              aria-pressed={tool === "select"}
              title="Select"
              onClick={() => setTool("select")}
            >
              <MousePointer2 />
            </button>
            <button
              className="ac-primary"
              disabled={full}
              title={full ? "Limit of 8 agents reached" : "Add agent"}
              onClick={() => add()}
            >
              <Bot />
              Agent
            </button>
            <button
              aria-pressed={tool === "connect"}
              title="Connect agents"
              onClick={() => {
                select([]);
                setTool(tool === "connect" ? "select" : "connect");
              }}
            >
              <Spline />
            </button>
            <button
              aria-pressed={tool === "frame"}
              title={selected.length ? "Group in frame" : "Draw frame"}
              onClick={() => (tool === "frame" ? setTool("select") : group())}
            >
              <Frame />
            </button>
            <button
              aria-pressed={panel === "library"}
              title="Agent library"
              onClick={() => toggle("library")}
            >
              <PanelLeft />
            </button>
            <button
              title="Undo"
              disabled={!canUndo}
              onClick={() => travel("undo")}
            >
              <Undo2 />
            </button>
            {canRedo && (
              <button title="Redo" onClick={() => travel("redo")}>
                <Redo2 />
              </button>
            )}
            <button
              title="Commands"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                menu({ x: r.right - 300, y: r.top - 300 });
              }}
            >
              <kbd>/</kbd>
            </button>
          </div>
        </div>
        <Panels
          {...common}
          close={close}
          models={models}
          files={files}
          presets={presets}
          current={current}
          planning={planning}
          review={validate}
          plan={async () => {
            await plan();
            select([]);
            fit();
          }}
          renamePreset={(id, name) =>
            setPresets(presets.map((a) => (a.id === id ? { ...a, name } : a)))
          }
          deletePreset={(id) => setPresets(presets.filter((a) => a.id !== id))}
        />
      </div>
      {canvas.blocked ? (
        <div className="ac-info" role="alert">
          Saved canvas could not be loaded. Changes are temporary.
          <button onClick={newCanvas}>New canvas</button>
        </div>
      ) : (
        (planning || alert) && (
          <div className="ac-info" role="alert">
            {planning ? "Drafting…" : alert}
            {!planning && (
              <button
                aria-label="Dismiss"
                onClick={() => {
                  dismiss(notice);
                  report("");
                }}
              >
                <X />
              </button>
            )}
          </div>
        )
      )}
      {palette && (
        <Commands items={actions} close={closeMenu} point={palette} />
      )}
    </div>
  );
}
