"use client";
import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bookmark,
  Check,
  Ellipsis,
  GitBranch,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Plus,
  Paperclip,
  X,
} from "lucide-react";
import type { Chat, Turn, Navigation, Mark, Branch } from "../contracts";
import "./timeline.css";

type Props = {
  chat: Chat;
  turns: Turn[];
  all: Turn[];
  nav: Navigation;
  act: (data: Record<string, string>) => void;
  jump: (id: string) => void;
};
type Popup = {
  x: number;
  y: number;
  turn?: Turn;
  branch?: Branch;
  preview?: boolean;
};
const marks = {
  pin: "Pin",
  bookmark: "Bookmark",
  include: "Include in context",
};
const icons = { pin: Pin, bookmark: Bookmark, include: Paperclip };
const tabs = ["Timeline", "Branches", "Saved"] as const;
const compact = (t: Turn) =>
  t.text.slice(0, 140).trim().replace(/\s+/g, " ") || t.status;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));

function GraphNode({
  height,
  first,
  last,
  current,
  fork,
  user,
}: {
  height: number;
  first: boolean;
  last: boolean;
  current: boolean;
  fork: boolean;
  user: boolean;
}) {
  const y = height / 2;
  return (
    <svg
      aria-hidden="true"
      style={{ width: 26, height, strokeWidth: 1.5 }}
      fill="none"
    >
      <path
        d={`M10 ${first ? y : 0}V${last ? y : height}`}
        stroke="var(--line)"
      />
      {fork && (
        <path
          d={`M10 ${y}q12 0 12 10v4`}
          stroke="var(--accent)"
          strokeLinecap="round"
        />
      )}
      {current && <circle cx={10} cy={y} r={8} stroke="var(--accent)" />}
      <circle
        cx={10}
        cy={y}
        r={4}
        stroke={current || fork ? "var(--accent)" : "var(--muted)"}
        fill={current ? "var(--accent)" : user ? "var(--muted)" : "var(--bg)"}
      />
    </svg>
  );
}

export default function Timeline(props: Props) {
  return <TimelinePanel key={props.chat.id} {...props} />;
}
function TimelinePanel({
  chat,
  turns,
  all,
  nav: workspaceNav,
  act,
  jump,
}: Props) {
  const [open, setOpen] = useState(true),
    [width, setWidth] = useState(270);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Timeline");
  const [height, zoom] = useState(40),
    [scroll, setScroll] = useState(0),
    [viewport, setViewport] = useState(800);
  const [current, read] = useState(""),
    [popup, show] = useState<Popup | null>(null);
  const pane = useRef<HTMLDivElement>(null),
    pop = useRef<HTMLDivElement>(null),
    pending = useRef<string>("");
  const byId = useMemo(() => new Map(all.map((t) => [t.id, t])), [all]);
  const nav = useMemo(
    () => ({
      branches: workspaceNav.branches.filter((b) => b.chatId === chat.id),
      marks: workspaceNav.marks.filter((m) => byId.has(m.turnId)),
    }),
    [workspaceNav, chat.id, byId],
  );
  const active = nav.branches.find((b) => b.active);
  const path = useMemo(() => new Set(turns.map((t) => t.id)), [turns]);
  const forks = useMemo(
    () => new Set(nav.branches.map((b) => b.origin)),
    [nav.branches],
  );
  const saved = useMemo(() => {
    const index = new Map<string, Mark[]>();
    for (const m of nav.marks) {
      const list = index.get(m.turnId) ?? [];
      list.push(m);
      index.set(m.turnId, list);
    }
    return index;
  }, [nav.marks]);
  const currentIndex = useMemo(
    () => turns.findIndex((t) => t.id === current),
    [turns, current],
  );
  const first = Math.max(0, Math.floor(scroll / height) - 5);
  const visible = Math.ceil(viewport / height) + 10;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setOpen(
        localStorage.atlasTimeline
          ? localStorage.atlasTimeline === "open"
          : innerWidth >= 1060,
      );
      setWidth(clamp(Number(localStorage.atlasTimelineWidth) || 270, 230, 430));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!pending.current || !path.has(pending.current)) return;
    jump(pending.current);
    pending.current = "";
  }, [path, jump]);
  useEffect(() => {
    const feed = document.querySelector(".feed");
    if (!feed) return;
    let frame = 0;
    function update() {
      if (!feed) return;
      const top = feed.getBoundingClientRect().top;
      const target = top + Math.min(120, feed.clientHeight * 0.3);
      let id = "";
      for (const a of feed.querySelectorAll("article[id]")) {
        const rect = a.getBoundingClientRect();
        if (rect.bottom > top) {
          if (id && rect.top > target) break;
          id = a.id;
        }
      }
      if (id) read(id);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    const observer = new MutationObserver(schedule);
    observer.observe(feed, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const resize = new ResizeObserver(schedule);
    resize.observe(feed);
    feed.addEventListener("scroll", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resize.disconnect();
      feed.removeEventListener("scroll", schedule);
    };
  }, [chat.id]);
  useEffect(() => {
    const el = pane.current;
    if (!el || !open || tab !== "Timeline") return;
    const resize = new ResizeObserver(() => {
      setViewport(el.clientHeight);
      setScroll(el.scrollTop);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [open, tab]);
  useEffect(() => {
    const el = pane.current;
    if (!el || currentIndex < 0 || tab !== "Timeline") return;
    const y = currentIndex * height;
    if (y < el.scrollTop || y + height > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, y - el.clientHeight / 2);
      setScroll(el.scrollTop);
    }
  }, [currentIndex, height, open, tab]);
  useEffect(() => {
    if (!popup || popup.preview) return;
    const trigger = document.activeElement;
    function close(e: PointerEvent) {
      if (!pop.current?.contains(e.target as Node)) show(null);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        show(null);
        if (trigger instanceof HTMLElement) trigger.focus();
      }
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    pop.current?.querySelector("button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [popup]);
  function toggle() {
    localStorage.atlasTimeline = open ? "closed" : "open";
    setOpen(!open);
    show(null);
  }
  function resize(n: number) {
    const value = clamp(n, 230, 430);
    setWidth(value);
    localStorage.atlasTimelineWidth = value;
  }
  function moveFocus(index: number) {
    const el = pane.current;
    if (!el) return;
    const n = clamp(index, 0, turns.length - 1);
    const top = n * height;
    if (top < el.scrollTop || top + height > el.scrollTop + el.clientHeight) {
      el.scrollTop = top - (el.clientHeight - height) / 2;
      // Mount the destination before focusing across a virtual window boundary.
      flushSync(() => setScroll(el.scrollTop));
    }
    el.querySelector<HTMLButtonElement>(`button[data-index="${n}"]`)?.focus();
  }
  function go(id: string) {
    show(null);
    if (path.has(id)) {
      pending.current = "";
      jump(id);
      return;
    }
    for (const b of nav.branches.filter((b) => !b.archived)) {
      let cursor = b.head;
      while (cursor && !path.has(cursor)) {
        if (cursor === id) {
          pending.current = id;
          act({ op: "switch", branchId: b.id });
          return;
        }
        cursor = byId.get(cursor)?.parent ?? null;
      }
    }
    window.alert("Restore the archived branch to open this message.");
  }
  function send(data: Record<string, string>) {
    show(null);
    act(data);
  }
  function mark(turnId: string, kind: Mark["kind"]) {
    const exists = saved.get(turnId)?.some((m) => m.kind === kind);
    const label = exists
      ? ""
      : window.prompt(
          marks[kind] + " label",
          compact(byId.get(turnId)!).slice(0, 56),
        );
    if (label !== null) send({ op: "mark", turnId, kind, label });
  }
  function more(data: { turn?: Turn; branch?: Branch }) {
    return (
      <button
        aria-label="More actions"
        title={data.branch?.name ?? (data.turn && compact(data.turn))}
        className="tl-more"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          show({ ...data, x: r.left, y: r.top });
        }}
      >
        <Ellipsis />
      </button>
    );
  }
  function preview(t: Turn, y: number) {
    if (!popup || popup.preview)
      show({
        turn: t,
        preview: true,
        x: pane.current?.getBoundingClientRect().left ?? 0,
        y,
      });
  }
  function clearPreview() {
    show((p) => (p?.preview ? null : p));
  }
  function menu(): ReactNode {
    const b = popup?.branch,
      t = popup?.turn;
    if (b)
      return (
        <>
          <button
            onClick={() => {
              const name = prompt("Branch name", b.name);
              if (name?.trim()) send({ op: "rename", branchId: b.id, name });
            }}
          >
            Rename branch
          </button>
          {b.origin && (
            <button onClick={() => go(b.origin!)}>Jump to branch point</button>
          )}
          {!b.active && !b.archived && b.head && (
            <button onClick={() => go(b.head!)}>Open latest message</button>
          )}
          {!b.active && b.head && byId.get(b.head)?.status === "completed" && (
            <button
              onClick={() => {
                const text = prompt(
                  "Merge a summary into the current branch",
                  byId.get(b.head!)?.text,
                );
                if (text?.trim()) send({ op: "merge", turnId: b.head!, text });
              }}
            >
              Merge into current branch
            </button>
          )}
          {!b.active && (
            <button onClick={() => send({ op: "archive", branchId: b.id })}>
              {b.archived ? "Restore branch" : "Archive branch"}
            </button>
          )}
        </>
      );
    if (!t) return null;
    return (
      <>
        <button onClick={() => go(t.id)}>Jump to message</button>
        <button
          onClick={() => {
            const name = prompt("Branch name", "");
            if (name?.trim()) send({ op: "fork", turnId: t.id, name });
          }}
        >
          Branch from here
        </button>
        {t.status === "completed" && (
          <button
            onClick={() => {
              const text = prompt(
                "Add this finding to the current branch",
                t.text,
              );
              if (text?.trim()) send({ op: "merge", turnId: t.id, text });
            }}
          >
            Add finding to current branch
          </button>
        )}
        {(Object.keys(marks) as Mark["kind"][]).map((kind) => (
          <button key={kind} onClick={() => mark(t.id, kind)}>
            {saved.get(t.id)?.some((m) => m.kind === kind)
              ? {
                  pin: "Unpin",
                  bookmark: "Remove bookmark",
                  include: "Exclude from context",
                }[kind]
              : marks[kind]}
          </button>
        ))}
      </>
    );
  }
  if (!open)
    return (
      <button
        className="tl-open"
        title="Open timeline"
        aria-label="Open timeline"
        aria-expanded={false}
        onClick={toggle}
      >
        <PanelRightOpen />
      </button>
    );
  return (
    <div
      className="tl"
      role="complementary"
      aria-label="Conversation navigation"
      style={{ width }}
    >
      <div
        className="tl-drag"
        role="separator"
        aria-label="Timeline width"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={230}
        aria-valuemax={430}
        tabIndex={0}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(innerWidth - e.clientX);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(width + (e.key === "ArrowLeft" ? 10 : -10));
          }
        }}
      />
      <div className="tl-head">
        <button
          title="Collapse timeline"
          aria-label="Collapse timeline"
          aria-expanded={true}
          onClick={toggle}
        >
          <PanelRightClose />
        </button>
        {tabs.map((label) => (
          <button
            key={label}
            aria-pressed={tab === label}
            onClick={() => {
              setTab(label);
              setScroll(0);
              show(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "Timeline" ? (
        <>
          <div className="tl-toolbar">
            <button onClick={() => setTab("Branches")}>
              <GitBranch />
              <span>{active?.name || "Main"}</span>
            </button>
            <button
              title="Zoom out"
              disabled={height <= 28}
              onClick={() => zoom(height - 6)}
            >
              <Minus />
            </button>
            <button
              title="Zoom in"
              disabled={height >= 64}
              onClick={() => zoom(height + 6)}
            >
              <Plus />
            </button>
          </div>
          <div
            className="tl-scroll"
            ref={pane}
            role="region"
            aria-label="Message timeline"
            aria-describedby="timeline-keys"
            onScroll={(e) => {
              setScroll(e.currentTarget.scrollTop);
              clearPreview();
            }}
          >
            <span className="sr-only" id="timeline-keys">
              Use Up and Down to move through messages, Home or End to reach the
              first or last message, and Enter to jump.
            </span>
            <div
              style={{ height: turns.length * height, position: "relative" }}
            >
              {turns.slice(first, first + visible).map((t, i) => {
                const n = first + i;
                return (
                  <div
                    key={t.id}
                    className="tl-row tl-point"
                    style={{ top: n * height, height }}
                    onMouseLeave={clearPreview}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      show({ turn: t, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <button
                      data-index={n}
                      aria-describedby={`tl-description-${n}`}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") return clearPreview();
                        const next = {
                          Home: 0,
                          End: turns.length - 1,
                          ArrowUp: n - 1,
                          ArrowDown: n + 1,
                          PageUp: n - Math.floor(viewport / height),
                          PageDown: n + Math.floor(viewport / height),
                        }[e.key];
                        if (next === undefined) return;
                        e.preventDefault();
                        moveFocus(next);
                      }}
                      aria-current={current === t.id ? "location" : undefined}
                      onClick={() => go(t.id)}
                      onMouseEnter={(e) => preview(t, e.clientY)}
                      onBlur={clearPreview}
                      onFocus={(e) =>
                        preview(t, e.currentTarget.getBoundingClientRect().top)
                      }
                    >
                      <GraphNode
                        height={height}
                        current={t.id === current}
                        first={n === 0}
                        last={n === turns.length - 1}
                        fork={forks.has(t.id)}
                        user={t.role === "user"}
                      />
                      <span>{compact(t)}</span>
                      {saved.get(t.id)?.map((m) => {
                        const Icon = icons[m.kind];
                        return <Icon key={m.kind} aria-label={marks[m.kind]} />;
                      })}
                    </button>
                    {more({ turn: t })}
                    <span className="sr-only" id={`tl-description-${n}`}>
                      {t.role}, message {n + 1} of {turns.length}
                      {forks.has(t.id) && ", branch origin"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="tl-scroll" key={tab}>
          {tab === "Branches"
            ? nav.branches.map((b) => (
                <div key={b.id} className="tl-row">
                  <button
                    aria-current={b.active}
                    disabled={b.active || b.archived}
                    onClick={() => send({ op: "switch", branchId: b.id })}
                  >
                    {b.active ? <Check /> : <GitBranch />}
                    <span>
                      {b.name}
                      {b.archived ? " · Archived" : ""}
                    </span>
                  </button>
                  {more({ branch: b })}
                </div>
              ))
            : (Object.keys(marks) as Mark["kind"][]).map((kind) => (
                <div key={kind}>
                  <h3>
                    {
                      {
                        pin: "Pinned references",
                        bookmark: "Bookmarks",
                        include: "Included in context",
                      }[kind]
                    }
                  </h3>
                  {!nav.marks.some((m) => m.kind === kind) && <p>None yet</p>}
                  {nav.marks
                    .filter((m) => m.kind === kind)
                    .map((m) => {
                      const t = byId.get(m.turnId);
                      return (
                        t && (
                          <div className="tl-row" key={m.turnId}>
                            <button
                              title={compact(t)}
                              data-turn={m.turnId}
                              onClick={(event) =>
                                go(event.currentTarget.dataset.turn!)
                              }
                            >
                              <span>{m.label || compact(t)}</span>
                            </button>
                            {more({ turn: t })}
                            <button
                              title="Remove"
                              onClick={() => mark(t.id, kind)}
                            >
                              <X />
                            </button>
                          </div>
                        )
                      );
                    })}
                </div>
              ))}
        </div>
      )}
      {popup && (
        <div
          ref={pop}
          className={"tl-popup" + (popup.preview ? " tl-preview" : "")}
          style={{
            left: clamp(popup.x - 290, 8, innerWidth - 292),
            top: clamp(popup.y - 28, 8, innerHeight - 280),
          }}
        >
          {popup.preview && popup.turn ? (
            <>
              <strong>
                {popup.turn.role === "user" ? "You" : "Assistant"}
              </strong>
              <p>{popup.turn.text.slice(0, 380)}</p>
            </>
          ) : (
            menu()
          )}
        </div>
      )}
    </div>
  );
}
