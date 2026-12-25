"use client";
import { useState, useEffect, useEffectEvent, useRef, useMemo } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowUp,
  ChevronDown,
  Settings,
  Folder,
  Plus,
  Search,
  SquarePen,
  PanelLeft,
  Ellipsis,
  Copy,
  Square,
  Sun,
  Moon,
  X,
  Orbit,
  Trash2,
  RotateCcw,
} from "lucide-react";
import type { Project, Chat, Workspace, Turn } from "../contracts";
import { Paperclip, ScanText, Files as FilesIcon } from "lucide-react";
import Files from "../ui/Files";
import Analytics from "../ui/Analytics";
import dynamic from "next/dynamic";
const Agents = dynamic(() => import("../ui/Agents"), { ssr: false });
import { HealthBadge } from "../ui/HealthBadge";
import Health from "../ui/Health";
import { Activity } from "lucide-react";
import Inspector from "../ui/Inspector";
import type { Preview } from "../contracts";
import Timeline from "../ui/Timeline";
import SearchPanel from "../ui/Search";
import { Pin, Bookmark, GitBranch, AtSign, Pencil } from "lucide-react";
import Markdown from "../ui/Markdown";
import { useUI, warn, request } from "../ui/client";

type Connection = { connected: boolean; models: string[]; error?: string };
const empty: Workspace = { projects: [], chats: [], turns: [] };
function Logo() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden
    >
      <circle cx="16" cy="16" r="14" />
      <ellipse cx="16" cy="16" rx="7" ry="14" transform="rotate(32 16 16)" />
      <path d="M4 9q8 12 24 14M2 16q7 9 21 12M10 4q5 9 20 12" />
    </svg>
  );
}
function lineage(turns: Turn[], head?: string | null) {
  const map = new Map(turns.map((t) => [t.id, t])),
    out: Turn[] = [];
  while (head) {
    const t = map.get(head);
    if (!t) break;
    out.push(t);
    head = t.parent;
  }
  return out.reverse();
}
export default function Home() {
  const [canvasHeader, setCanvasHeader] = useState<HTMLDivElement | null>(null);
  const [tab, setTab] = useState("Chat"),
    [files, setFiles] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null),
    [pending, setPending] = useState<{
      text: string;
      head: string | null;
    } | null>(null);
  const [loaded, ready] = useState(false);
  const [w, setW] = useState(empty),
    [pid, setPid] = useState("personal"),
    [cid, setCid] = useState("");
  const [connection, setConnection] = useState<Connection>({
      connected: false,
      models: [],
    }),
    [modelOverride, setModel] = useState("");
  const [modal, open] = useState(""),
    [windowEnd, setEnd] = useState<number | null>(null),
    [draft, setDraft] = useState(""),
    [mock, setMock] = useState(false);
  const [dark, setDark] = useState(false),
    [side, setSide] = useState(true),
    [sending, setSending] = useState(false);
  const [edit, setEdit] = useState<Project | null>(null),
    [rename, setRename] = useState<Chat | null>(null);
  const { notice, notify } = useUI();
  const activeProjects = w.projects.filter((p) => !p.archived);
  const project = activeProjects.find((p) => p.id === pid);
  const preferred =
    modelOverride || project?.defaultModel || connection.models[0] || "";
  const model = connection.models.includes(preferred) ? preferred : "";
  const chat = w.chats.find((c) => c.id === cid && c.projectId === project?.id);
  const allTurns = useMemo(
    () => w.turns.filter((t) => t.chatId === chat?.id),
    [w.turns, chat?.id],
  );
  const visibleIds = useMemo(
    () => new Set(allTurns.map((t) => t.id)),
    [allTurns],
  );
  const turns = useMemo(
    () => lineage(allTurns, chat?.head),
    [allTurns, chat?.head],
  );
  const end = windowEnd ?? turns.length;
  const nav = {
    branches: w.nav?.branches.filter((b) => b.chatId === chat?.id) ?? [],
    marks: w.nav?.marks.filter((m) => visibleIds.has(m.turnId)) ?? [],
  };
  const current = nav.branches.find((b) => b.chatId === chat?.id && b.active);
  async function refresh() {
    setW(await request());
  }
  async function act(data: Record<string, string>) {
    try {
      const next = await request("navigate", { ...data, chatId: chat?.id });
      setW(next);
      if (data.op === "switch" || data.op === "fork") setEnd(null);
      return next;
    } catch (e) {
      warn(e);
    }
  }
  function jump(id: string) {
    setTarget(id);
    setTimeout(
      () => document.getElementById(id)?.scrollIntoView({ block: "center" }),
      80,
    );
  }
  const [target, setTarget] = useState("");
  useEffect(() => {
    if (!target) return;
    const index = turns.findIndex((t) => t.id === target);
    if (index < 0) return;
    const timer = setTimeout(() => {
      setEnd(index + 35 >= turns.length ? null : index + 35);
      setTarget("");
      setTimeout(
        () =>
          document.getElementById(target)?.scrollIntoView({ block: "center" }),
        60,
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [target, turns]);
  const running =
    turns.at(-1)?.status === "streaming" ? turns.at(-1)?.id : undefined;
  const box = useRef<HTMLTextAreaElement>(null),
    feed = useRef<HTMLDivElement>(null);
  function choose(p: string, c = "") {
    setPending(null);
    setPreview(null);
    setFiles([]);
    setTab("Chat");
    setEnd(null);
    if (p !== project?.id || !c) setModel("");
    setPid(p);
    setCid(c);
    setDraft("");
    open("");
    localStorage.setItem("last", JSON.stringify([p, c]));
    if (innerWidth < 760) setSide(false);
  }
  function startChat() {
    if (!loaded || sending || modal) return;
    if (!project) {
      setTab("Chat");
      open("");
      return;
    }
    choose(project.id);
    requestAnimationFrame(() => box.current?.focus());
  }
  const shortcutChat = useEffectEvent(startChat);
  function newProject() {
    setEdit({
      id: crypto.randomUUID(),
      name: "",
      instructions: "",
      archived: false,
    });
    open("Project");
  }
  async function update(action: string, data: object) {
    const next = await request(action, data);
    setW(next);
    if (
      project &&
      !next.projects.some((p) => p.id === project.id && !p.archived)
    )
      choose("");
    else if (project && chat && !next.chats.some((c) => c.id === chat.id))
      choose(project.id);
    open("");
  }
  useEffect(() => {
    function init() {
      const [p, c] = JSON.parse(
        localStorage.getItem("last") || '["personal",""]',
      );
      setPid(p);
      setCid(c);
      setSide(innerWidth >= 760);
      setDark(localStorage.theme === "dark");
      request()
        .then((value) => {
          setW(value);
          ready(true);
        })
        .catch(warn);
      request<Connection>(undefined, {}, "/api/auth")
        .then((a) => {
          setConnection(a);
          setModel("");
        })
        .catch(warn);
    }
    init();
    function keys(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey) {
        if (e.key === "k") {
          e.preventDefault();
          open("Search");
        }
        if (e.key.toLowerCase() === "o" && e.shiftKey) {
          e.preventDefault();
          shortcutChat();
        }
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  useEffect(() => {
    if (!running) return;
    const es = new EventSource("/api?stream=" + running);
    let text = "";
    es.onmessage = (e) => {
      const row = JSON.parse(e.data);
      if (row.error) notify(row.error);
      if (row.delta) {
        text += row.delta;
        const value = text;
        setW((prev) => ({
          ...prev,
          turns: prev.turns.map((t) =>
            t.id === running ? { ...t, text: value } : t,
          ),
        }));
      }
    };
    es.addEventListener("end", () => {
      es.close();
      request().then(setW).catch(warn);
    });
    return () => es.close();
  }, [running, notify]);
  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [cid, turns.length]);
  useEffect(() => {
    const el = feed.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160)
      el.scrollTop = el.scrollHeight;
  }, [w]);
  async function inspect(
    text = draft,
    head = chat?.head ?? null,
    dispatch = false,
  ) {
    if (!project) return;
    try {
      const info = await request<Preview>("preview", {
        selection: {
          text,
          chatId: chat?.id ?? null,
          head,
          projectId: project.id,
          files,
        },
        model: mock ? "Local mock" : model,
        route: mock ? "mock" : "chatgpt",
      });
      setPreview(info);
      setPending(dispatch ? { text, head } : null);
      open("Context");
    } catch (e) {
      warn(e);
    }
  }
  async function send(
    text = draft,
    head = chat?.head ?? null,
    digest?: string,
  ) {
    if (!project) {
      newProject();
      return;
    }
    if (!text.trim() || running || sending) return;
    if (!mock && connection.connected && !model) {
      notify("Choose an available OpenAI model in the composer.");
      return;
    }
    if (!mock && (!connection.connected || !model)) {
      open("Settings");
      return;
    }
    if (!mock && !digest) {
      await inspect(text, head, true);
      return;
    }
    open("");
    setSending(true);
    try {
      const result = await request<{ chat: Chat; id: string }>("send", {
        key: crypto.randomUUID(),
        selection: {
          text,
          chatId: chat?.id ?? null,
          head,
          projectId: project.id,
          files,
          digest,
        },
        model: mock ? "Local mock" : model,
        route: mock ? "mock" : "chatgpt",
      });
      choose(project.id, result.chat.id);
      setW(await request());
    } catch (e) {
      warn(e);
    } finally {
      setSending(false);
    }
  }
  const menu = (
    <button title="Toggle sidebar" onClick={() => setSide(!side)}>
      <PanelLeft />
    </button>
  );
  const composer = (
    <div className="compose">
      <div className="box">
        <textarea
          ref={box}
          placeholder={"Message " + project?.name + "…"}
          aria-label="Message"
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="row">
          <button title="Attach project files" onClick={() => setTab("Files")}>
            <Paperclip />
            {files.length || ""}
          </button>
          <button onClick={() => open("Settings")}>
            <Orbit />
            {mock
              ? "Local mock"
              : connection.connected
                ? "ChatGPT"
                : "Connect ChatGPT"}
            <ChevronDown size={14} />
          </button>
          {!mock && connection.connected && (
            <select
              aria-label="OpenAI model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              {!model && (
                <option value="" disabled>
                  Choose an available model
                </option>
              )}
              {connection.models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
          <span className="grow" />
          {chat && (
            <HealthBadge
              key={chat.id}
              chat={chat}
              running={!!running}
              open={() => open("Context health")}
            />
          )}
          <button title="Inspect context" onClick={() => inspect().catch(warn)}>
            <ScanText />
            Context
          </button>
          {running ? (
            <button
              className="send"
              title="Stop generation"
              onClick={() => request("stop", { id: running }).catch(warn)}
            >
              <Square fill="currentColor" />
            </button>
          ) : (
            <button
              className="send"
              title="Send"
              disabled={!draft.trim() || sending}
              onClick={() => send()}
            >
              <ArrowUp />
            </button>
          )}
        </div>
      </div>
      <small>
        {mock
          ? "Offline simulation · No data leaves this device"
          : connection.connected
            ? "Sends context to OpenAI · ChatGPT plan limits and enabled credits apply"
            : "Connect your ChatGPT plan to start · No API key required"}
      </small>
    </div>
  );
  return (
    <div className="shell" data-theme={dark ? "dark" : "light"}>
      {side && (
        <aside>
          <header>
            <Logo />
            <b>Atlas</b>
            <span className="grow" />
            {menu}
          </header>
          <button onClick={() => open("Search")}>
            <Search />
            Search<kbd>⌘ K</kbd>
          </button>
          <div className="label">
            Projects
            <button disabled={!loaded} title="New project" onClick={newProject}>
              <Plus />
            </button>
          </div>
          <div className="grow scroll project-tree">
            {activeProjects.map((p) => (
              <div
                key={p.id}
                role="group"
                aria-label={p.name}
                className="project-bucket"
              >
                <div className={"item " + (project === p ? "chosen" : "")}>
                  <button
                    aria-current={p === project ? "true" : undefined}
                    onClick={() => {
                      if (p !== project) choose(p.id);
                      else {
                        setTab("Chat");
                        if (innerWidth < 760) setSide(false);
                      }
                    }}
                  >
                    <Folder />
                    <span>{p.name}</span>
                  </button>
                  <button
                    title="Edit project"
                    onClick={() => {
                      setEdit(p);
                      open("Project");
                    }}
                  >
                    <Ellipsis />
                  </button>
                </div>
                {project === p && (
                  <div className="project-chats">
                    <button
                      className="bucket-new"
                      title={"New chat in " + p.name + " (⌘/Ctrl Shift O)"}
                      aria-keyshortcuts="Meta+Shift+O Control+Shift+O"
                      aria-label={"New chat in " + p.name}
                      disabled={sending}
                      onClick={startChat}
                    >
                      <SquarePen /> New chat
                    </button>
                    {w.chats
                      .filter((c) => c.projectId === p.id)
                      .map((c) => (
                        <div
                          className={"item " + (c === chat ? "chosen" : "")}
                          key={c.id}
                        >
                          <button
                            onClick={() => choose(p.id, c.id)}
                            aria-current={chat === c ? "page" : undefined}
                            title={c.title}
                          >
                            <span>{c.title}</span>
                          </button>
                          <button
                            title="Edit chat"
                            onClick={() => {
                              setRename(c);
                              open("Conversation");
                            }}
                          >
                            <Ellipsis />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button disabled={!project} onClick={() => open("Analytics")}>
            <Activity />
            Analytics
          </button>
          <button onClick={() => open("Settings")}>
            <Settings />
            Settings
          </button>
        </aside>
      )}
      <main className={tab === "Agents" ? "agents-main" : undefined}>
        <header>
          {!side && menu}
          <Folder />
          <strong>{project?.name || "Atlas"}</strong>
          <span className="dim">/</span>
          {tab === "Agents" ? (
            <div id="canvas-actions" ref={setCanvasHeader} />
          ) : (
            <span className="truncate">
              {project ? chat?.title || "New chat" : "Projects"}
              {current && " / " + current.name}
            </span>
          )}
          <span className="grow" />
          <button
            className={tab === "Chat" ? "chosen" : ""}
            onClick={() => setTab("Chat")}
          >
            Chat
          </button>
          <button
            disabled={!project}
            className={tab === "Files" ? "chosen" : ""}
            onClick={() => setTab("Files")}
          >
            <FilesIcon />
            Files
          </button>
          <button
            disabled={!project}
            className={tab === "Agents" ? "chosen" : ""}
            onClick={() => setTab("Agents")}
          >
            Agents
          </button>
          <button
            title="Change theme"
            onClick={() => {
              localStorage.theme = dark ? "light" : "dark";
              setDark(!dark);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        {!project ? (
          <section className="welcome project-picker">
            {!loaded ? (
              <p>Loading projects…</p>
            ) : (
              <>
                <Logo />
                <h1>
                  {activeProjects.length
                    ? "Choose a project"
                    : "Create a project to start"}
                </h1>
                {activeProjects.map((p) => (
                  <button key={p.id} onClick={() => choose(p.id)}>
                    <Folder />
                    {p.name}
                  </button>
                ))}
                <button className="primary" onClick={newProject}>
                  <Plus />
                  Create project
                </button>
              </>
            )}
          </section>
        ) : tab === "Agents" && project ? (
          <Agents
            header={canvasHeader}
            projectId={project.id}
            route={mock ? "mock" : "chatgpt"}
            model={model}
            models={connection.models}
          />
        ) : tab === "Files" && project ? (
          <Files
            key={project.id}
            projectId={project.id}
            selected={files}
            select={setFiles}
            close={() => setTab("Chat")}
          />
        ) : !chat ? (
          <section className="welcome">
            <Logo />
            <h1>New chat in {project.name}</h1>
            {composer}
          </section>
        ) : (
          <>
            <div className="feed" ref={feed}>
              <section>
                {end > 80 && (
                  <button onClick={() => setEnd(end - 70)}>
                    Previous messages
                  </button>
                )}
                {turns.slice(Math.max(end - 80, 0), end).map((t) => (
                  <article key={t.id} id={t.id} className={t.role}>
                    {t.role === "assistant" ? (
                      <>
                        <div className="by">
                          <Logo />
                          {t.route === "mock"
                            ? "Local mock"
                            : t.route === "import"
                              ? "Imported"
                              : "ChatGPT"}
                        </div>
                        <Markdown
                          text={
                            t.text ||
                            (t.status === "streaming" ? "Thinking…" : "")
                          }
                        />
                      </>
                    ) : (
                      <div className="bubble">{t.text}</div>
                    )}
                    <div className="actions">
                      {t.role === "assistant" && t.route !== "import" && (
                        <button
                          title="View sent context"
                          onClick={async () => {
                            try {
                              setPending(null);
                              setPreview(
                                await request<Preview>("snapshot", {
                                  id: t.id,
                                }),
                              );
                              open("Context");
                            } catch (e) {
                              warn(e);
                            }
                          }}
                        >
                          <ScanText />
                        </button>
                      )}
                      {t.status !== "completed" && t.status}
                      <button
                        title="Copy"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(t.text)
                            .then(() => notify("Copied"))
                            .catch(warn)
                        }
                      >
                        <Copy />
                      </button>
                      {!running && (
                        <>
                          <button
                            title="Branch from here"
                            onClick={() => {
                              const excerpt =
                                window.getSelection()?.toString() || "";
                              const name = prompt(
                                "Branch name",
                                "Side conversation",
                              );
                              if (name)
                                void act({
                                  op: "fork",
                                  turnId: t.id,
                                  name,
                                  excerpt: t.text.includes(excerpt)
                                    ? excerpt
                                    : "",
                                });
                            }}
                          >
                            <GitBranch />
                          </button>
                          {(["bookmark", "pin", "include"] as const).map(
                            (kind, i) => {
                              const on = nav.marks.some(
                                (m) => m.kind === kind && m.turnId === t.id,
                              );
                              return (
                                <button
                                  key={kind}
                                  aria-pressed={on}
                                  title={
                                    ["Bookmark", "Pin", "Include in context"][i]
                                  }
                                  onClick={() => {
                                    const label =
                                      kind === "bookmark" && !on
                                        ? prompt(
                                            "Bookmark label",
                                            t.text.slice(0, 36),
                                          )
                                        : "";
                                    if (label !== null)
                                      void act({
                                        op: "mark",
                                        kind,
                                        label,
                                        turnId: t.id,
                                      });
                                  }}
                                >
                                  {
                                    [
                                      <Bookmark key="b" />,
                                      <Pin key="p" />,
                                      <AtSign key="a" />,
                                    ][i]
                                  }
                                </button>
                              );
                            },
                          )}
                          {t.role === "user" ? (
                            <button
                              title="Edit on a new branch"
                              onClick={async () => {
                                if (
                                  await act({
                                    op: "fork",
                                    turnId: t.parent || "",
                                    name: "Edit",
                                  })
                                ) {
                                  setDraft(t.text);
                                  box.current?.focus();
                                }
                              }}
                            >
                              <Pencil />
                            </button>
                          ) : (
                            <button
                              title="Retry"
                              onClick={async () => {
                                const old = turns.find(
                                  (m) => m.id === t.parent,
                                );
                                if (!old) return;
                                if (!mock && !connection.connected) {
                                  open("Settings");
                                  return;
                                }
                                if (
                                  await act({
                                    op: "fork",
                                    turnId: old.parent || "",
                                    name: "Regeneration",
                                  })
                                )
                                  await send(old.text, old.parent);
                              }}
                            >
                              <RotateCcw />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                ))}
                {end < turns.length && (
                  <button
                    onClick={() =>
                      setEnd(end + 70 >= turns.length ? null : end + 70)
                    }
                  >
                    Next messages
                  </button>
                )}
              </section>
            </div>
            <section>{composer}</section>
          </>
        )}
      </main>
      {tab === "Chat" && chat && (
        <Timeline
          chat={chat}
          turns={turns}
          all={allTurns}
          nav={nav}
          act={act}
          jump={jump}
        />
      )}
      <Dialog.Root
        open={!!modal}
        onOpenChange={(v) => {
          if (!v) open("");
        }}
      >
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby={undefined} className="dialog">
          <div className="row">
            <Dialog.Title>{modal}</Dialog.Title>
            <span className="grow" />
            <Dialog.Close title="Close">
              <X />
            </Dialog.Close>
          </div>
          {modal === "Analytics" && project && (
            <Analytics projectId={project.id} />
          )}
          {modal === "Context health" && chat && (
            <Health
              models={connection.models}
              chat={chat}
              model={mock ? "Local mock" : model}
              route={mock ? "mock" : "chatgpt"}
              refresh={refresh}
            />
          )}
          {modal === "Context" && preview && (
            <Inspector
              value={preview}
              confirm={
                pending
                  ? () => send(pending.text, pending.head, preview.digest)
                  : undefined
              }
            />
          )}
          {modal === "Settings" && (
            <>
              <h3>ChatGPT subscription</h3>
              <p>
                Use your ChatGPT plan in Atlas. Sending shares your message,
                selected history and project instructions with OpenAI. Plan
                limits and any credits you enabled apply. Atlas never uses a
                paid API key.
              </p>
              {connection.error && <p>{connection.error}</p>}
              {!connection.connected && connection.error && (
                <button
                  onClick={async () => {
                    try {
                      const a = await request<{ url: string }>(
                        "login",
                        {},
                        "/api/auth?new=1",
                      );
                      location.assign(a.url);
                    } catch (e) {
                      warn(e);
                    }
                  }}
                >
                  Register a new connection
                </button>
              )}
              <button
                className="primary"
                onClick={async () => {
                  try {
                    if (connection.connected) {
                      const result = await fetch("/api/auth", {
                        method: "DELETE",
                      });
                      if (!result.ok)
                        throw Error(
                          "Could not disconnect. Reload Atlas and try again.",
                        );
                      setConnection({ connected: false, models: [] });
                      setModel("");
                    } else {
                      const a = await request<{ url: string }>(
                        "login",
                        {},
                        "/api/auth",
                      );
                      location.assign(a.url);
                    }
                  } catch (e) {
                    warn(e);
                  }
                }}
              >
                {connection.connected
                  ? "Disconnect ChatGPT"
                  : "Continue with ChatGPT"}
              </button>
              <p>
                Sign-in lasts for this server session. Manage access and credits
                in ChatGPT settings.
              </p>
              <details>
                <summary>Developer tools</summary>
                <label>
                  <input
                    type="checkbox"
                    checked={mock}
                    onChange={(e) => setMock(e.target.checked)}
                  />{" "}
                  Use offline mock for testing
                </label>
              </details>
              {w.projects
                .filter((p) => p.archived)
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() =>
                      update("project", {
                        project: { ...p, archived: false },
                      }).catch(warn)
                    }
                  >
                    Restore {p.name}
                  </button>
                ))}
            </>
          )}
          {modal === "Search" && (
            <SearchPanel
              jumpIfVisible={(id) => {
                if (!turns.some((t) => t.id === id)) return false;
                setTab("Chat");
                open("");
                jump(id);
                return true;
              }}
              projectId={project?.id || ""}
              choose={choose}
              refresh={refresh}
              jump={jump}
            />
          )}
          {modal === "Project" && edit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                update("project", { project: edit })
                  .then(() => choose(edit.id))
                  .catch(warn);
              }}
            >
              <label>
                Name
                <input
                  required
                  value={edit.name}
                  onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                />
              </label>
              <label>
                Default ChatGPT model
                <select
                  value={edit.defaultModel || ""}
                  onChange={(e) =>
                    setEdit({ ...edit, defaultModel: e.target.value })
                  }
                >
                  <option value="">First available model</option>
                  {edit.defaultModel &&
                    !connection.models.includes(edit.defaultModel) && (
                      <option value={edit.defaultModel}>
                        {edit.defaultModel} · unavailable
                      </option>
                    )}
                  {connection.models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              {!connection.connected && (
                <p>Connect ChatGPT to choose a default from your account.</p>
              )}
              <label>
                Instructions
                <textarea
                  rows={5}
                  value={edit.instructions}
                  onChange={(e) =>
                    setEdit({ ...edit, instructions: e.target.value })
                  }
                />
              </label>
              <div className="row">
                {w.projects.some((p) => p.id === edit.id) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm("Delete project and all conversations?"))
                          update("deleteProject", { id: edit.id }).catch(warn);
                      }}
                    >
                      <Trash2 />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        update("project", {
                          project: { ...edit, archived: true },
                        }).catch(warn)
                      }
                    >
                      Archive
                    </button>
                  </>
                )}
                <span className="grow" />
                <button className="primary">Save project</button>
              </div>
            </form>
          )}
          {modal === "Conversation" && rename && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  rename.projectId !==
                    w.chats.find((c) => c.id === rename.id)?.projectId &&
                  !confirm(
                    "Move this conversation, its history, branches and saved context to the selected project? Files and instructions stay in their original project.",
                  )
                )
                  return;
                update("chat", { chat: rename })
                  .then(() => choose(rename.projectId, rename.id))
                  .catch(warn);
              }}
            >
              <label>
                Title
                <input
                  required
                  value={rename.title}
                  onChange={(e) =>
                    setRename({ ...rename, title: e.target.value })
                  }
                />
              </label>
              <label>
                Project
                <select
                  value={rename.projectId}
                  onChange={(e) =>
                    setRename({ ...rename, projectId: e.target.value })
                  }
                >
                  {w.projects
                    .filter((p) => !p.archived)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="row">
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("Delete conversation?"))
                      update("deleteChat", { id: rename.id }).catch(warn);
                  }}
                >
                  <Trash2 />
                  Delete
                </button>
                <span className="grow" />
                <button className="primary">Save</button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Root>
      {notice && (
        <button role="alert" className="notice" onClick={() => notify("")}>
          {notice}
          <X />
        </button>
      )}
    </div>
  );
}
