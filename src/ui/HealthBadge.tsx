import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { request } from "./client";
import type { Chat } from "../contracts";

type Summary = {
  active: string | null;
  health: { state: string; tokens: number };
  checkpoints: Array<{ id: string; before: number; after: number }>;
};
export function HealthBadge({
  chat,
  running,
  open,
}: {
  chat: Chat;
  running: boolean;
  open: () => void;
}) {
  const [report, setReport] = useState<Summary>();
  useEffect(() => {
    if (running) return;
    let live = true;
    request<Summary>("health", {
      op: "list",
      projectId: chat.projectId,
      chatId: chat.id,
    })
      .then((value) => {
        if (live) setReport(value);
      })
      .catch(() => {
        if (live) setReport(undefined);
      });
    return () => {
      live = false;
    };
  }, [chat, running]);
  const active = report?.checkpoints.find((c) => c.id === report.active);
  return (
    <button title="Context health" onClick={open}>
      <Activity />
      <span>
        {report?.health.state || "Health"}
        {active ? " · ≈ " + active.before + " → " + active.after : ""}
      </span>
    </button>
  );
}
