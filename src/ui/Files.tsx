"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { FileDetails } from "./FileDetails";
import Image from "next/image";
import {
  ArrowLeft,
  Check,
  FilePlus2,
  FileText,
  FolderOpen,
  Paperclip,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { request, warn } from "./client";
import type { FileMode, Resource } from "../contracts";
import "./files.css";

type Props = {
  projectId: string;
  selected: string[];
  select: (ids: string[]) => void;
  close: () => void;
};
type Preview = { text: string; base64: string; mime: string };
const modes: Record<FileMode, string> = {
  manual: "Manual",
  auto: "Automatic",
  always: "Always include",
  excluded: "Excluded",
};
const help: Record<FileMode, string> = {
  manual: "Attach the latest version when you want to use it.",
  auto: "Atlas can include matching excerpts when you send a message.",
  always:
    "Atlas will include text from this file in every message in the project.",
  excluded:
    "This file cannot be attached or retrieved until you change its mode.",
};
const formats =
  ".txt,.md,.csv,.tsv,.json,.pdf,.docx,.xlsx,.jpg,.jpeg,.png,.webp";
const size = (bytes: number) =>
  bytes < 1024
    ? bytes + " B"
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + " KiB"
      : (bytes / 1048576).toFixed(1) + " MiB";
function encode(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

function Content({ file, version }: { file: Resource; version: number }) {
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    request<Preview>("files", {
      op: "preview",
      projectId: file.projectId,
      id: file.id,
      version,
    })
      .then((value) => {
        if (live) setPreview(value);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [file.id, file.projectId, version]);
  if (failed) return <p role="alert">Could not load this version.</p>;
  if (!preview) return <p role="status">Loading preview…</p>;
  return (
    <div className="bank-preview">
      {/^image\/(jpeg|png|webp)$/.test(preview.mime) && (
        <Image
          unoptimized
          width={800}
          height={600}
          alt={file.name}
          src={"data:" + preview.mime + ";base64," + preview.base64}
        />
      )}
      <FileDetails file={file} version={version} preview={preview} />
      <pre>
        {preview.text.slice(0, 50000) ||
          "No extracted text. For images, supply a description when uploading a new version."}
      </pre>
      {preview.text.length > 50000 && (
        <p>Showing the first 50,000 characters.</p>
      )}
    </div>
  );
}

export default function Files(props: Props) {
  return <Bank key={props.projectId} {...props} />;
}
function Bank({ projectId, selected, select, close }: Props) {
  const [files, setFiles] = useState<Resource[]>();
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState(""),
    [id, open] = useState("");
  const [version, setVersion] = useState(0);
  const [create, setCreate] = useState<"note" | "web" | "file" | null>(null);
  const [replacement, setReplacement] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const [mode, setMode] = useState<FileMode>();
  const file = files?.find((f) => f.id === id);
  const matching = files?.filter((f) =>
    [f.tag, f.name, f.source]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const attached = files?.filter((f) => selected.includes(f.id)) ?? [];
  useEffect(() => {
    mounted.current = true;
    let live = true;
    request<Resource[]>("files", { op: "list", projectId })
      .then((value) => {
        if (live) setFiles(value);
      })
      .catch((e) => {
        if (live) {
          setFailed(true);
          warn(e);
        }
      });
    return () => {
      live = false;
      mounted.current = false;
    };
  }, [projectId]);
  function list() {
    setMode(undefined);
    open("");
    setCreate(null);
    setReplacement(undefined);
    setVersion(0);
  }
  async function save(
    op: string,
    fields: Record<string, string>,
    upload?: Blob,
  ) {
    setBusy(true);
    try {
      if (upload) {
        if (!upload.size || upload.size > 8 * 1024 * 1024)
          throw Error("Choose a nonempty file up to 8 MiB.");
        fields.base64 = await encode(upload);
      }
      const next = await request<Resource[]>("files", {
        op,
        projectId,
        id,
        ...fields,
      });
      if (!mounted.current) return;
      setFiles(next);
      select(
        selected.filter((key) =>
          next.some(
            (f) => key === f.id && f.mode !== "excluded" && f.mode !== "always",
          ),
        ),
      );
      list();
      if (op === "upload") {
        setFilter("");
        open(id || next[0]?.id || "");
      }
    } catch (e) {
      warn(e);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "").trim();
    const meta = { source: value("source"), tag: value("tag") };
    if (replacement)
      return void save(
        "upload",
        {
          ...meta,
          name: replacement.name,
          description: value("description"),
          ocr: value("ocr"),
        },
        replacement,
      );
    if (create) {
      const name = value("name").replace(/\.md$/i, "");
      if (!name || !value("body"))
        return warn(Error("Enter a title and text."));
      return void save(
        "upload",
        { ...meta, name: name + ".md" },
        new Blob([String(data.get("body"))]),
      );
    }
    void save("edit", { ...meta, mode: value("mode") });
  }
  function attach(f: Resource) {
    const on = selected.includes(f.id);
    if (f.mode === "always" || f.mode === "excluded")
      return <span className="bank-mode">{modes[f.mode]}</span>;
    return (
      <button
        className="bank-attach"
        aria-pressed={on}
        aria-label={(on ? "Detach " : "Attach ") + f.name}
        onClick={() =>
          select(on ? selected.filter((k) => k !== f.id) : [...selected, f.id])
        }
      >
        {on ? <Check /> : <Paperclip />}
        {on ? "Attached" : "Attach"}
      </button>
    );
  }
  return (
    <div className="bank">
      <div className="bank-wrap">
        <div className="bank-top">
          {file || create ? (
            <button
              disabled={busy}
              onClick={() =>
                create && file
                  ? (setCreate(null), setReplacement(undefined))
                  : list()
              }
            >
              <ArrowLeft />
              {file && create ? "Cancel" : "All files"}
            </button>
          ) : (
            <h2>Project files</h2>
          )}
          <button disabled={busy} onClick={close}>
            Back to chat
            {attached.length > 0 ? " (" + attached.length + ")" : ""}
            <X />
          </button>
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept={formats}
          aria-label="Choose local file"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            if (!picked) return;
            if (!picked.size || picked.size > 8 * 1024 * 1024)
              return warn(Error("Choose a nonempty file up to 8 MiB."));
            setReplacement(picked);
            setCreate("file");
          }}
        />
        {failed ? (
          <p role="alert">
            Unable to load files. Reopen this panel to try again.
          </p>
        ) : !files ? (
          <p role="status">Loading files…</p>
        ) : file || create ? (
          <>
            <div className="bank-top">
              <h2>
                {replacement?.name ||
                  (create === "note"
                    ? "New note"
                    : create === "web"
                      ? "Web reference"
                      : file?.name)}
              </h2>
              {file && !create && attach(file)}
            </div>
            {file && !create && (
              <p>
                {size(file.size)} · Updated{" "}
                {new Date(file.created).toLocaleDateString()} · Version{" "}
                {file.version}
              </p>
            )}
            <form key={create || id} onSubmit={submit}>
              <fieldset disabled={busy}>
                {create && !replacement && (
                  <>
                    <label>
                      Title
                      <input name="name" required maxLength={235} />
                    </label>
                    <label>
                      {create === "web" ? "Pasted excerpt" : "Note"}
                      <textarea
                        name="body"
                        required
                        rows={7}
                        maxLength={1000000}
                      />
                    </label>
                  </>
                )}
                {replacement &&
                  /\.(jpe?g|png|webp)$/i.test(replacement.name) && (
                    <>
                      <label>
                        <input type="checkbox" name="ocr" value="yes" /> Read
                        English text locally with OCR
                      </label>
                      <label>
                        Image description
                        <textarea
                          name="description"
                          rows={3}
                          maxLength={4000}
                          placeholder="Describe this image for the chat. Only text goes into context."
                        />
                      </label>
                    </>
                  )}
                <div className="bank-fields">
                  <label>
                    Tag
                    <input
                      name="tag"
                      defaultValue={file?.tag}
                      maxLength={120}
                      placeholder="Research"
                    />
                  </label>
                  <label>
                    {create === "web" ? "Source URL" : "Source"}
                    <input
                      name="source"
                      type={create === "web" ? "url" : "text"}
                      required={create === "web"}
                      defaultValue={file?.source}
                      maxLength={2000}
                      placeholder="Author or URL"
                    />
                  </label>
                </div>
                {file && !create && (
                  <label>
                    Context
                    <select
                      name="mode"
                      value={mode ?? file.mode}
                      onChange={(e) => setMode(e.target.value as FileMode)}
                    >
                      {Object.entries(modes).map(([mode, name]) => (
                        <option key={mode} value={mode}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p>
                  {create === "web"
                    ? "Paste the text to keep locally. Atlas won’t fetch the URL."
                    : file
                      ? help[create ? file.mode : (mode ?? file.mode)]
                      : "Saved locally with manual inclusion."}
                </p>
                <div className="bank-tools">
                  <button type="submit" className="primary">
                    {busy
                      ? "Saving…"
                      : create
                        ? file
                          ? "Save new version"
                          : "Save to project"
                        : "Save changes"}
                  </button>
                  {file && !create && (
                    <>
                      <button
                        type="button"
                        onClick={() => input.current?.click()}
                      >
                        <Upload />
                        New version
                      </button>
                      <button
                        type="button"
                        title="Delete all versions"
                        onClick={() => {
                          if (
                            confirm(
                              "Delete " +
                                file.name +
                                " and all its versions? Existing chat history will remain.",
                            )
                          )
                            void save("delete", {});
                        }}
                      >
                        <Trash2 />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </fieldset>
            </form>
            {file && !create && (
              <>
                <div className="bank-top">
                  <h3>Preview</h3>
                  <select
                    aria-label="Preview version"
                    value={version || file.version}
                    onChange={(e) => setVersion(Number(e.target.value))}
                  >
                    {Array.from({ length: file.version }, (_, n) => (
                      <option key={n} value={file.version - n}>
                        Version {file.version - n}
                        {!n ? " · Latest" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                {version > 0 && version !== file.version && (
                  <p>
                    Viewing an earlier version. Attachments always use the
                    latest version.
                  </p>
                )}
                <Content
                  file={file}
                  version={version || file.version}
                  key={version || file.version}
                />
              </>
            )}
          </>
        ) : (
          <>
            <p>
              Files stay local until you send a message that includes their
              text. Images use descriptions or local English OCR. Check
              recognized text before sending.
            </p>
            <div className="bank-tools">
              <button
                className="primary"
                onClick={() => input.current?.click()}
              >
                <Upload />
                Upload
              </button>
              <button onClick={() => setCreate("note")}>
                <FilePlus2 />
                New note
              </button>
              <button onClick={() => setCreate("web")}>Web reference</button>
            </div>
            <p>
              Up to 8 MiB each · Text, Markdown, CSV, TSV, JSON, PDF, DOCX,
              XLSX, PNG, JPEG or WebP
            </p>
            <label className="bank-filter">
              <Search />
              <input
                type="search"
                aria-label="Filter project files"
                placeholder="Filter by name, tag or source"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
            {!matching?.length && (
              <div className="bank-empty">
                <FolderOpen />
                {files.length
                  ? "No matching files"
                  : "No files in this project yet"}
              </div>
            )}
            {matching?.map((f) => (
              <div className="bank-row" key={f.id}>
                <button className="bank-name" onClick={() => open(f.id)}>
                  <FileText />
                  <span>
                    {f.name}
                    <small>
                      {[f.tag, size(f.size), "v" + f.version, modes[f.mode]]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
                {attach(f)}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
