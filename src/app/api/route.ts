import { plannerAction } from "../../server/planner";
import { auditAction } from "../../server/audit";
import { agentAction } from "../../server/agents";
import { analytics } from "../../server/analytics";
import { generation } from "../../server/chatgpt";
import { transaction, db } from "../../server/store";
import { budget, health } from "../../server/health";
import { checkpointAction } from "../../server/checkpoints";
import { diagnosticAction } from "../../server/diagnostics";
import { assemble } from "../../server/assemble";
import { fileAction, removeProject } from "../../server/files";
import { navigate, navigation } from "../../server/navigation";
import { searchAction } from "../../server/search";
import { allowed, sessionHeaders } from "../../server/guard";
import {
  saveChat,
  saveProject,
  workspace,
  deleteChat,
} from "../../server/store";
import { active, journal, start } from "../../server/runs";
export const dynamic = "force-dynamic";
function view() {
  return { ...workspace(), nav: navigation() };
}
const json = Response.json.bind(Response);
export function GET(r: Request) {
  if (!allowed(r)) return new Response(null, { status: 403 });
  const url = new URL(r.url);
  const id = url.searchParams.get("stream");
  if (!id) return json(view(), { headers: sessionHeaders() });
  const d = journal();
  let seq = Number(r.headers.get("last-event-id") || 0),
    closed = false;
  return new Response(
    new ReadableStream({
      async start(out) {
        const enc = new TextEncoder();
        while (!closed && !r.signal.aborted) {
          const rows = d
            .prepare(
              "SELECT seq,data FROM events WHERE id=? AND seq>? ORDER BY seq LIMIT 256",
            )
            .all(id, seq);
          for (const row of rows) {
            seq = Number(row.seq);
            out.enqueue(
              enc.encode("id: " + seq + "\ndata: " + row.data + "\n\n"),
            );
          }
          if (!active.has(id) && rows.length < 256) {
            out.enqueue(enc.encode("event: end\ndata: {}\n\n"));
            out.close();
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
      },
      cancel() {
        closed = true;
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
      },
    },
  );
}
export async function POST(r: Request) {
  if (!allowed(r)) return new Response(null, { status: 403 });
  try {
    const b = await r.json();
    if (
      (b.action === "send" || b.op === "run") &&
      (b.route === "chatgpt" || b.spec?.route === "chatgpt") &&
      (!generation() || b.generation !== generation())
    )
      throw Error(
        "ChatGPT connection changed. Reload and review before sending.",
      );
    switch (b.action) {
      case "planner":
        return json(await plannerAction(b));
      case "audit":
        return json(await auditAction(b));
      case "analytics":
        return json(analytics(b.projectId));
      case "agents": {
        if (b.op === "run") {
          const files = (await fileAction({
            op: "list",
            projectId: b.projectId,
          })) as import("../../contracts").Resource[];
          for (const a of b.spec.agents)
            for (const id of a.files) {
              const f = files.find((r) => r.id === id);
              if (
                !f ||
                JSON.stringify([f.version, f.mode, f.source]) !==
                  b.reviewed?.[id]
              )
                throw Error("File changed. Review again.");
            }
          if (b.spec.route === "chatgpt" && b.generation !== generation())
            throw Error("Review the new ChatGPT connection.");
        }
        return json(await agentAction(b));
      }
      case "diagnostics":
        journal();
        return json(await diagnosticAction(b));
      case "health":
        return json(
          transaction(() => {
            const state = checkpointAction(b);
            const limits =
              b.op === "settings"
                ? budget(b.projectId, Number(b.cap), Number(b.reserve))
                : budget(b.projectId);
            const head = db()
              .prepare("SELECT head FROM chats WHERE id=?")
              .get(b.chatId)?.head;
            let report;
            try {
              report = assemble(
                {
                  chatId: b.chatId,
                  projectId: b.projectId,
                  text: "",
                  head: String(head || "") || null,
                },
                "",
                "mock",
              ).health;
            } catch {
              const texts = db()
                .prepare(
                  "SELECT role,text AS content FROM turns WHERE chatId=? AND status='completed'",
                )
                .all(b.chatId) as import("../../contracts").Input[];
              report = health(
                texts,
                texts.reduce(
                  (n, t) => n + Math.ceil(Buffer.byteLength(t.content) / 3) + 5,
                  0,
                ),
                limits.cap - limits.reserve,
              );
              report.state = "Refresh recommended";
            }
            return { ...state, ...limits, health: report };
          }),
        );
      case "files":
        return json(await fileAction(b));
      case "preview":
        return json(assemble(b.selection, b.model, b.route));
      case "snapshot": {
        const row = journal()
          .prepare("SELECT * FROM snapshots WHERE id=?")
          .get(b.id);
        if (!row) throw Error("No snapshot for this message.");
        const input = JSON.parse(String(row.input));
        return json({
          input,
          model: row.model,
          files: [],
          tokens: input.reduce(
            (n: number, i: { content: string }) =>
              n + Math.ceil(Buffer.byteLength(i.content) / 3) + 5,
            0,
          ),
          route: row.model === "Local mock" ? "mock" : "chatgpt",
        });
      }
      case "search":
        return json(searchAction(b));
      case "navigate":
        navigate(b);
        break;
      case "project":
        saveProject(b.project);
        break;
      case "chat":
        saveChat(b.chat);
        break;
      case "deleteChat":
        deleteChat(b.id);
        break;
      case "deleteProject":
        removeProject(b.id);
        break;
      case "send":
        return json(await start(b.selection, b.key, b.route, b.model));
      case "stop":
        active.get(b.id)?.abort();
        break;
      default:
        throw Error("Invalid action");
    }
    return json(view());
  } catch (e) {
    return json(
      { error: e instanceof Error ? e.message : "Request failed" },
      { status: 400 },
    );
  }
}
