import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  lstatSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import sharp from "sharp";
import type { Evidence, Resource } from "../contracts";
import { db, transaction, deleteProject } from "./store";

function schema() {
  const d = db();
  if (
    !d.prepare("SELECT 1 FROM sqlite_schema WHERE name='file_versions'").get()
  ) {
    transaction(() =>
      d.exec(`
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('always','auto','manual','excluded')),
      tag TEXT NOT NULL,source TEXT NOT NULL,version INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS project_files ON files(projectId);
    CREATE TABLE IF NOT EXISTS file_versions (
      fileId TEXT NOT NULL REFERENCES files ON DELETE CASCADE,version INTEGER NOT NULL,
      name TEXT NOT NULL,sha256 TEXT NOT NULL,size INTEGER NOT NULL,mime TEXT NOT NULL,
      created INTEGER NOT NULL,source TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(fileId,version)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS file_hashes ON file_versions(sha256);
    CREATE VIRTUAL TABLE IF NOT EXISTS file_index USING fts5(body);
    CREATE TRIGGER IF NOT EXISTS index_file AFTER INSERT ON file_versions BEGIN
      INSERT INTO file_index(rowid,body) VALUES(new.rowid,new.body);
    END;
    CREATE TRIGGER IF NOT EXISTS unindex_file AFTER DELETE ON file_versions BEGIN
      DELETE FROM file_index WHERE rowid=old.rowid;
    END;
  `),
    );
  }
  return d;
}

function scope(projectId: string) {
  const d = schema();
  if (
    !d
      .prepare("SELECT 1 FROM projects WHERE id=? AND archived=0")
      .get(projectId)
  )
    throw Error("Project unavailable");
  return d;
}

const current =
  "FROM files f JOIN file_versions v ON f.id=v.fileId AND f.version=v.version";
function list(projectId: string): Resource[] {
  return scope(projectId)
    .prepare(
      `SELECT f.id,f.projectId,v.name,f.mode,f.tag,f.source,f.version,v.size,v.mime,v.created
 ${current} WHERE f.projectId=? ORDER BY v.created DESC,f.rowid DESC`,
    )
    .all(projectId) as Resource[];
}

const maxBytes = 8 * 1024 * 1024;
const maxText = 1_000_000;
function digest(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}
function blob(hash: string) {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw Error("Invalid file hash");
  const root = join(
    process.env.ATLAS_DATA_DIR || join(homedir(), ".atlas"),
    "blobs",
  );
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!lstatSync(root).isDirectory()) throw Error("Invalid blob directory");
  return join(root, hash);
}
function verified(hash: string) {
  const path = blob(hash);
  const info = lstatSync(path);
  if (!info.isFile() || info.size > maxBytes) throw Error("Invalid blob");
  const bytes = readFileSync(path);
  if (digest(bytes) !== hash) throw Error("File integrity check failed");
  return bytes;
}
function persist(bytes: Buffer) {
  const hash = digest(bytes);
  try {
    writeFileSync(blob(hash), bytes, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST")
      throw Error("Could not save file");
    verified(hash);
  }
  return hash;
}

// Static worker source keeps parsers out of the request thread and the Next
// bundle. Only structured data crosses the worker boundary.
const parser = String.raw`
import {parentPort,workerData} from "node:worker_threads"
import {createRequire} from "node:module"
import {pathToFileURL} from "node:url"
const load=createRequire(process.cwd()+"/package.json")
const {bytes,ext,maxText}=workerData
const parts=[]
let length=0
function add(s){
 length+=s.length
 if(length>maxText)throw Error()
 parts.push(s)
}
let worker
async function recognize(png){
 if(!worker){
 const lang=load("@tesseract.js-data/eng")
 worker=await load("tesseract.js").createWorker("eng",1,{langPath:lang.langPath,cacheMethod:"none",gzip:true,errorHandler:()=>{}})
 }
 const result=await worker.recognize(Buffer.from(png))
 return result.data.text.trim()
}
async function pdf(){
 const {getDocument}=await import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)
 const task=getDocument({data:bytes,disableFontFace:true,useSystemFonts:false,verbosity:0,stopAtErrors:true})
 try{
  const doc=await task.promise
  if(doc.numPages>100)throw Error()
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n)
   const text=await page.getTextContent()
   for(const item of text.items)if("str" in item)add(item.str+(item.hasEOL?"\n":" "))
   if(!text.items.some(t=>t.str?.trim())){
    const base=page.getViewport({scale:1})
    const scale=Math.min(2.5,2400/Math.max(base.width,base.height))
    const viewport=page.getViewport({scale})
    const canvas=load("@napi-rs/canvas").createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
    await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise
    const words=await recognize(canvas.toBuffer("image/png"))
    if(words)add("[OCR page "+n+"] "+words)
   }
   add("\n")
   page.cleanup()
  }
 }finally{await task.destroy()}
}
function office(){
 const {unzipSync}=load("fflate")
 const {XMLParser}=load("fast-xml-parser")
 let size=0,count=0
 const files=unzipSync(bytes,{filter(entry){
  if(++count>2000||entry.name.includes("..")||/^[\/\\]|\\/.test(entry.name))throw Error()
  if(!/^(word\/document|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(entry.name))return false
  size+=entry.originalSize
  if(size>16777216)throw Error()
  return true
 }})
 const reader=new XMLParser({preserveOrder:true,ignoreAttributes:false,removeNSPrefix:true,
  parseTagValue:false,trimValues:false,maxNestedTags:64})
 function xml(name){
  const body=new TextDecoder("utf-8",{fatal:true}).decode(files[name])
  if(/<!DOCTYPE|<!ENTITY/i.test(body))throw Error()
  return reader.parse(body,true)
 }
 function* elements(nodes,tag){
  for(const n of nodes){
   if(Array.isArray(n[tag]))yield n
   else for(const value of Object.values(n))if(Array.isArray(value))yield* elements(value,tag)
  }
 }
 function text(nodes,tag){
  let value=""
  for(const n of elements(nodes,tag))for(const t of n[tag])value+=t["#text"]??""
  return value
 }
 if(ext==="docx"){
  for(const p of elements(xml("word/document.xml"),"p"))add(text(p.p,"t")+"\n")
 }else{
  const strings=[]
  if(files["xl/sharedStrings.xml"])for(const s of elements(xml("xl/sharedStrings.xml"),"si"))strings.push(text(s.si,"t"))
  for(const name of Object.keys(files).filter(n=>n.startsWith("xl/worksheets/")).sort()){
   for(const row of elements(xml(name),"row")){
    for(const cell of elements(row.row,"c")){
     const type=cell[":@"]?.["@_t"]
     const val=text(cell.c,"v")
     const content=type==="s"?strings[Number(val)]:type==="inlineStr"?text(cell.c,"t"):val
     if(typeof content!=="string")throw Error()
     add(content+"\t")
    }
    add("\n")
   }
  }
 }
}
try{if(ext==="pdf")await pdf()
else if(ext==="ocr")add(await recognize(bytes))
else office()}finally{await worker?.terminate()}
parentPort.postMessage(parts.join("").trim())
`;

let parsing = false;
async function extract(bytes: Buffer, ext: string): Promise<string> {
  if (parsing)
    throw Error("Another document is being processed. Try again shortly.");
  parsing = true;
  try {
    const worker = new Worker(
      new URL("data:text/javascript," + encodeURIComponent(parser)),
      {
        workerData: { bytes, ext, maxText },
        resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
      },
    );
    try {
      return await new Promise<string>((resolve, reject) => {
        const fail = () =>
          reject(
            Error(
              "Could not extract document. Check its format, encryption and size.",
            ),
          );
        const timer = setTimeout(fail, 30000);
        worker.once("message", (text) => {
          clearTimeout(timer);
          resolve(text);
        });
        worker.once("error", () => {
          clearTimeout(timer);
          fail();
        });
        worker.once("exit", () => {
          clearTimeout(timer);
          fail();
        });
      });
    } finally {
      await worker.terminate();
    }
  } finally {
    parsing = false;
  }
}

const formats: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
function field(value: string | undefined, max: number) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > max || value.includes("\0"))
    throw Error("Invalid file metadata");
  return value.trim();
}
async function upload(b: Record<string, string>) {
  const name = field(b.name, 240);
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (
    !name.includes(".") ||
    /[\\/\x00-\x1f]/.test(name) ||
    !Object.hasOwn(formats, ext)
  )
    throw Error("Unsupported filename or format");
  const mime = formats[ext];
  const data = b.base64;
  if (
    !data ||
    typeof data !== "string" ||
    data.length > Math.ceil(maxBytes / 3) * 4
  )
    throw Error("Choose a nonempty file up to 8 MiB");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > maxBytes || bytes.toString("base64") !== data)
    throw Error("Invalid file data");
  let body = "";
  if (mime.startsWith("image/")) {
    try {
      const image = sharp(bytes, {
        limitInputPixels: 20_000_000,
        failOn: "warning",
      });
      const info = await image.metadata();
      if (info.format !== mime.slice(6) || (info.pages || 1) > 1) throw Error();
      await image.resize(16, 16).raw().toBuffer();
    } catch {
      throw Error("Invalid or oversized raster image");
    }
    body = field(b.description, 4000) || field(b.source, 2000);
    if (b.ocr === "yes") {
      const png = await sharp(bytes)
        .rotate()
        .resize({
          width: 2400,
          height: 2400,
          fit: "inside",
          withoutEnlargement: true,
        })
        .png()
        .toBuffer();
      const words = await extract(png, "ocr");
      if (!words)
        throw Error(
          "OCR found no readable words. Add an image description instead.",
        );
      body = [body, "[OCR] " + words].filter(Boolean).join("\n");
    }
  } else if (["pdf", "docx", "xlsx"].includes(ext)) {
    if (ext === "pdf" && bytes.subarray(0, 5).toString() !== "%PDF-")
      throw Error("Invalid PDF");
    body = await extract(bytes, ext);
  } else {
    body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  if (body.length > maxText || body.includes("\0"))
    throw Error("Expected up to one million text characters");
  return { name, mime, bytes, body };
}

export async function fileAction(b: Record<string, string>): Promise<unknown> {
  const { projectId, op, id } = b;
  const d = scope(projectId);
  if (op === "list") return list(projectId);
  function resource() {
    const file = list(projectId).find((f) => f.id === id);
    if (!file) throw Error("File unavailable in this project");
    return file;
  }
  if (op === "access") {
    resource();
    if (
      !d.prepare("SELECT 1 FROM sqlite_schema WHERE name='agent_events'").get()
    )
      return [];
    return d
      .prepare(
        `SELECT e.time,e.agent,e.workflow,json_extract(e.data,'$.version') AS version,
     json_extract(a.definition,'$.name') AS name
     FROM agent_events e JOIN workflows w ON e.workflow=w.id
     JOIN agent_definitions a ON a.workflow=e.workflow AND a.agent=e.agent
     WHERE w.projectId=? AND e.kind='access' AND json_extract(e.data,'$.id')=?
     ORDER BY e.time DESC`,
      )
      .all(projectId, id);
  }
  if (op === "preview") {
    const version = Number(b.version || resource().version);
    const row = d
      .prepare(
        `SELECT v.body,v.sha256,v.mime FROM file_versions v JOIN files f ON f.id=v.fileId
      WHERE f.projectId=? AND f.id=? AND v.version=?`,
      )
      .get(projectId, id, version);
    if (!row) throw Error("File version unavailable");
    return {
      text: row.body,
      base64: verified(String(row.sha256)).toString("base64"),
      mime: row.mime,
    };
  }
  if (id) resource();
  const content = op === "upload" ? await upload(b) : null;
  const result = transaction(() => {
    scope(projectId);
    const previous = id ? resource() : null;
    const tag = field(b.tag ?? previous?.tag, 120);
    const source = field(b.source ?? previous?.source, 2000);
    if (content) {
      const fileId = previous?.id || randomUUID();
      const version = (previous?.version || 0) + 1;
      if (previous)
        d.prepare("UPDATE files SET version=?,tag=?,source=? WHERE id=?").run(
          version,
          tag,
          source,
          fileId,
        );
      else
        d.prepare(
          "INSERT INTO files(id,projectId,mode,tag,source,version) VALUES(?,?,'manual',?,?,?)",
        ).run(fileId, projectId, tag, source, version);
      const hash = persist(content.bytes);
      d.prepare(
        `INSERT INTO file_versions(fileId,version,name,sha256,size,mime,created,source,body)
      VALUES(?,?,?,?,?,?,?,?,?)`,
      ).run(
        fileId,
        version,
        content.name,
        hash,
        content.bytes.length,
        content.mime,
        Date.now(),
        source,
        content.body,
      );
    } else if (op === "edit" && previous) {
      const mode = b.mode ?? previous.mode;
      if (!["always", "manual", "auto", "excluded"].includes(mode))
        throw Error("Invalid inclusion mode");
      d.prepare("UPDATE files SET tag=?,source=?,mode=? WHERE id=?").run(
        tag,
        source,
        mode,
        id,
      );
    } else if (op === "delete" && previous) {
      const hashes = d
        .prepare("SELECT DISTINCT sha256 FROM file_versions WHERE fileId=?")
        .all(id);
      d.prepare("DELETE FROM files WHERE id=?").run(id);
      // Do not remove shared blobs, or remove data before an outer transaction commits.
      return { files: list(projectId), hashes };
    } else throw Error("Unknown file action or missing file");
    return { files: list(projectId), hashes: [] };
  });
  removeUnused(result.hashes);
  return result.files;
}
export function removeProject(id: string) {
  const hashes = schema()
    .prepare(
      "SELECT DISTINCT v.sha256 FROM file_versions v JOIN files f ON v.fileId=f.id WHERE f.projectId=?",
    )
    .all(id);
  deleteProject(id);
  removeUnused(hashes);
}
function removeUnused(hashes: Record<string, unknown>[]) {
  const d = db();
  if (!d.isTransaction)
    for (const { sha256 } of hashes) {
      if (
        !d
          .prepare("SELECT 1 FROM file_versions WHERE sha256=?")
          .get(String(sha256))
      ) {
        try {
          unlinkSync(blob(String(sha256)));
        } catch {
          /* already absent or inaccessible */
        }
      }
    }
}

export function evidence(
  projectId: string,
  query: string,
  selected: string[],
): Evidence[] {
  const d = scope(projectId);
  if (!Array.isArray(selected) || selected.some((id) => typeof id !== "string"))
    throw Error("Invalid file selection");
  const requested = new Set(selected);
  const required: Evidence[] = [];
  const files = list(projectId);
  const body = d.prepare(
    "SELECT substr(body,1,4000) AS excerpt FROM file_versions WHERE fileId=? AND version=?",
  );
  for (const f of files) {
    if (f.mode === "excluded" || (!requested.has(f.id) && f.mode !== "always"))
      continue;
    requested.delete(f.id);
    const text = String(body.get(f.id, f.version)?.excerpt || "");
    const excerpt = text.trim()
      ? text
      : f.mime.startsWith("image/")
        ? f.source
        : "";
    if (!excerpt)
      throw Error(
        "No readable text. Supply a description or remove the file from context.",
      );
    required.push({
      id: f.id,
      version: f.version,
      name: f.name,
      mode: f.mode,
      excerpt,
    });
  }
  if (requested.size)
    throw Error("Selected file excluded or unavailable in this project");
  const terms = query
    .slice(0, 4096)
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 24);
  if (!terms?.length) return required;
  const match = terms.map((t) => '"' + t + '"').join(" OR ");
  const hits = d
    .prepare(
      `SELECT f.id,f.version,v.name,f.mode,snippet(file_index,0,'','','…',48) AS excerpt
  ${current} JOIN file_index ON file_index.rowid=v.rowid
  WHERE f.projectId=? AND f.mode='auto' AND file_index MATCH ? ORDER BY rank,f.id LIMIT ?`,
    )
    .all(projectId, match, 5 + selected.length) as Evidence[];
  return [
    ...required,
    ...hits.filter((hit) => !selected.includes(hit.id)).slice(0, 5),
  ];
}
