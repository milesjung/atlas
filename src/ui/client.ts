import { create } from "zustand";
import type { Workspace } from "../contracts";
let generation: string | undefined;
let opening: Promise<Response> | undefined;
export async function request<T = Workspace>(
  action?: string,
  data: object = {},
  path = "/api",
): Promise<T> {
  if (action && opening) await opening;
  const response = fetch(
    path,
    action
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...data, generation }),
        }
      : { headers: { "x-atlas": "open" }, cache: "no-store" },
  );
  if (!action && path === "/api") opening = response;
  const r = await response;
  const value = await r.json().catch(() => null);
  if (!r.ok)
    throw Error(
      value?.error ||
        `Request failed (${r.status}). Reload Atlas and try again.`,
    );
  if (path === "/api/auth" && !action) generation = value.generation;
  return value;
}
export const useUI = create<{ notice: string; notify: (s: string) => void }>(
  (set) => ({ notice: "", notify: (s) => set({ notice: s }) }),
);
export function warn(e: unknown) {
  useUI
    .getState()
    .notify(e instanceof Error ? e.message : "Unable to complete request");
}
