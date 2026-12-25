import type { AgentSpec, WorkflowSpec, Resource } from "../../contracts";
export type Point = { x: number; y: number };
export type Frame = Point & {
  id: string;
  name: string;
  width: number;
  height: number;
  members: string[];
  collapsed: boolean;
  manualBounds?: Point & { width: number; height: number };
};
export type Draft = {
  title: string;
  spec: WorkflowSpec;
  positions: Record<string, Point>;
  frames: Frame[];
};
export type Link = { source: string; target: string };
export type Panel = "agent" | "frame" | "cable" | "settings" | "library" | null;
export type Tool = "select" | "connect" | "frame";
type Common = {
  d: Draft;
  selected: string[];
  cable: Link | null;
  commit: (d: Draft) => void;
  connect: (link: Link, old?: Link) => void;
  insert: (link: Link) => void;
  add: (preset?: AgentSpec, point?: Point, source?: string) => void;
  duplicate: () => void;
  remove: () => void;
  save: () => void;
  ungroup: () => void;
  disconnect: (link: Link) => void;
};
export type PanelProps = Common & {
  panel: Panel;
  close: () => void;
  models: string[];
  files: Resource[];
  presets: AgentSpec[];
  renamePreset: (id: string, name: string) => void;
  deletePreset: (id: string) => void;
  plan: () => void;
  review: () => void;
  current: string;
  planning: boolean;
};
export type SurfaceProps = Common & {
  tool: Tool;
  setTool: (tool: Tool) => void;
  select: (ids: string[], inspect?: boolean) => void;
  inspect: (link: Link) => void;
  menu: (point: Point, ids?: string[]) => void;
  frame: (rect: Point & { width: number; height: number }) => void;
  report: (message: string) => void;
  viewport?: Point & { zoom: number };
  onViewport: (v: Point & { zoom: number }) => void;
  panel: Panel;
};
