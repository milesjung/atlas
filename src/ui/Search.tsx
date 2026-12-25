"use client";

import { useState, useEffect } from "react";
import { request, warn } from "./client";

type Props = {
  jumpIfVisible: (id: string) => boolean;
  projectId: string;
  choose: (p: string, c: string) => void;
  refresh: () => Promise<void>;
  jump: (id: string) => void;
};
type Hit = {
  projectId: string;
  project: string;
  chatId: string;
  title: string;
  turnId: string | null;
  excerpt: string;
};
type Preview = {
  digest: string;
  duplicates: number;
  empty: number;
  omitted: number;
  count: number;
  total: number;
  titles: string[];
};

export default function Search({
  projectId,
  choose,
  refresh,
  jump,
  jumpIfVisible,
}: Props) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState(projectId ? "project" : "all");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<(Preview & { file: string }) | null>(
    null,
  );
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      if (!query.trim()) return;
      request<Hit[]>("search", { op: "search", query, projectId, scope })
        .then((results) => {
          if (current) setHits(results);
        })
        .catch((e) => {
          if (current) {
            setHits([]);
            warn(e);
          }
        });
    }, 175);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, scope, projectId]);

  async function open(hit: Hit) {
    if (hit.turnId && jumpIfVisible(hit.turnId)) return;
    setBusy(true);
    try {
      if (hit.turnId)
        await request("search", {
          op: "open",
          chatId: hit.chatId,
          projectId: hit.projectId,
          turnId: hit.turnId,
        });
      await refresh();
      choose(hit.projectId, hit.chatId);
      if (hit.turnId) jump(hit.turnId);
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  async function load(source: File) {
    setPreview(null);
    setBusy(true);
    try {
      if (source.size > 32 * 1024 * 1024)
        throw Error("Select a JSON file up to 32 MiB.");
      const file = await source.text();
      const data = await request<Preview>("search", {
        projectId,
        op: "preview",
        file,
      });
      setPreview({ ...data, file });
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await request<{ first: string }>("search", {
        projectId,
        op: "commit",
        file: preview.file,
        digest: preview.digest,
      });
      setPreview(null);
      await refresh();
      choose(projectId, result.first);
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <input
        autoFocus
        aria-label="Search conversations"
        maxLength={256}
        placeholder="Search titles and messages"
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setHits(null);
        }}
      />
      <select
        aria-label="Search scope"
        value={scope}
        onChange={(e) => {
          setScope(e.target.value);
          setHits(null);
        }}
      >
        {projectId && <option value="project">This project</option>}
        <option value="all">All active projects</option>
      </select>
      {query.trim() && (
        <>
          <p role="status">
            {!hits
              ? "Searching…"
              : hits.length === 50
                ? "Top 50 matches"
                : hits.length
                  ? hits.length + " matches"
                  : "No matches"}
          </p>
          {hits?.map((hit) => (
            <button
              key={hit.chatId + ":" + hit.turnId}
              disabled={busy}
              style={{
                display: "block",
                width: "100%",
                overflowWrap: "anywhere",
              }}
              onClick={() => open(hit)}
            >
              <span className="dim">
                {hit.project} · {hit.turnId ? "Message" : "Title"}
              </span>
              <strong style={{ display: "block" }}>{hit.title}</strong>
              {hit.turnId && <span>{hit.excerpt}</span>}
            </button>
          ))}
        </>
      )}
      {projectId && (
        <details>
          <summary>Import conversations</summary>
          <p>
            Choose ChatGPT conversations.json, a JSON transcript, or JSON Lines
            (up to 32 MiB). Transcripts accept a messages array with role and
            text content fields, or one message per line. Preview and import run
            locally in this project.
          </p>
          <p>
            Only visible user and assistant text on each conversation’s current
            path is imported. Other branches, files, hidden messages and tool
            outputs are skipped.
          </p>
          <input
            type="file"
            aria-label="ChatGPT conversations.json"
            accept=".json,.jsonl,.ndjson"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }}
          />
          {preview && (
            <>
              <h3>
                {preview.total} new chats · {preview.count} messages
              </h3>
              <p>
                {preview.duplicates} duplicates · {preview.empty} without text ·{" "}
                {preview.omitted} nodes omitted from new chats
              </p>
              {preview.titles.map((title, i) => (
                <div style={{ overflowWrap: "anywhere" }} key={i}>
                  {title}
                </div>
              ))}
              {preview.total > 4 && <p>and {preview.total - 4} more</p>}
              <p>
                Continuing an imported chat can send its history to your
                selected provider.
              </p>
              <button
                className="primary"
                disabled={!preview.total || busy}
                onClick={commit}
              >
                Import into this project
              </button>
            </>
          )}
        </details>
      )}
    </>
  );
}
