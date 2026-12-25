import type { AgentSpec } from "../../contracts";
import { fromSpec, serialize } from "./operations";
import type { Draft, Point } from "./types";

type History = { past: Draft[]; present: Draft; future: Draft[] };
export type Viewport = Point & { zoom: number };
export type Saved = {
  version: 1;
  draft: Draft;
  presets: AgentSpec[];
  viewport?: Viewport;
};

export function empty(projectId: string, route: string) {
  return fromSpec({
    projectId,
    route,
    objective: "",
    concurrency: 2,
    budget: 20000,
    timeout: 120,
    retries: 0,
    agents: [],
  });
}
export function history(present: Draft): History {
  return { past: [], present, future: [] };
}
export function step(state: History, action: Draft | "undo" | "redo"): History {
  const { past, present, future } = state;
  if (action === "undo")
    return past.length
      ? {
          past: past.slice(0, -1),
          present: past.at(-1)!,
          future: [present, ...future],
        }
      : state;
  if (action === "redo")
    return future.length
      ? {
          past: [...past, present],
          present: future[0],
          future: future.slice(1),
        }
      : state;
  return action === present
    ? state
    : { past: [...past.slice(-79), present], present: action, future: [] };
}
// Explicit projection prevents grants and graph identifiers travelling with a preset.
export function configuration(
  a: Partial<AgentSpec>,
  id: string,
  model: string,
): AgentSpec {
  return {
    id,
    name: a.name ?? "",
    role: a.role ?? "",
    objective: a.objective ?? "",
    instructions: a.instructions ?? "",
    model: a.model ?? model,
    budget: a.budget ?? 5000,
    depends: [],
    files: [],
  };
}
export function validAgent(a: AgentSpec) {
  return (
    [a.name, a.id, a.model, a.role, a.instructions, a.objective].every(
      (v) => typeof v === "string",
    ) &&
    Number.isFinite(a.budget) &&
    [a.files, a.depends].every(
      (l) => Array.isArray(l) && l.every((id) => typeof id === "string"),
    )
  );
}
function point(p: Point) {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}
export function restore(
  raw: string | null,
  projectId: string,
  route: string,
): Saved {
  if (!raw) return { version: 1, draft: empty(projectId, route), presets: [] };
  const { version, draft, presets, viewport }: Saved = JSON.parse(raw);
  const { spec, positions, frames } = draft;
  if (
    version !== 1 ||
    spec.projectId !== projectId ||
    spec.route !== route ||
    typeof draft.title !== "string" ||
    typeof spec.objective !== "string" ||
    ![spec.budget, spec.timeout, spec.concurrency, spec.retries].every(
      Number.isFinite,
    ) ||
    !spec.agents.every((a) => validAgent(a) && point(positions[a.id])) ||
    !frames.every(
      (f) =>
        point(f) &&
        (f.manualBounds === undefined ||
          (point(f.manualBounds) &&
            Number.isFinite(f.manualBounds.width) &&
            Number.isFinite(f.manualBounds.height))) &&
        Number.isFinite(f.width) &&
        Number.isFinite(f.height) &&
        typeof f.name === "string" &&
        f.members.every((id) => spec.agents.some((a) => a.id === id)),
    ) ||
    !presets.every(validAgent) ||
    (viewport && (!point(viewport) || !(viewport.zoom > 0)))
  )
    throw Error("Invalid canvas");
  serialize(draft);
  return {
    version,
    draft,
    presets: presets.map((a) => configuration(a, a.id, a.model)),
    viewport,
  };
}
