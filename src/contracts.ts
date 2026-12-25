export type Project = {
  id: string;
  name: string;
  instructions: string;
  defaultModel?: string;
  archived: boolean;
};
export type Chat = {
  id: string;
  projectId: string;
  title: string;
  updated: number;
  head: string | null;
};
export type Turn = {
  id: string;
  chatId: string;
  parent: string | null;
  role: "user" | "assistant";
  text: string;
  status: "streaming" | "completed" | "cancelled" | "failed" | "interrupted";
  created: number;
  route: string;
};
export type Workspace = {
  projects: Project[];
  chats: Chat[];
  turns: Turn[];
  nav?: Navigation;
};
export type Input = {
  role: "user" | "assistant" | "developer";
  content: string;
};
export type Selection = {
  files?: string[];
  digest?: string;
  projectId: string;
  chatId: string | null;
  head: string | null;
  text: string;
};
export type Branch = {
  id: string;
  chatId: string;
  name: string;
  head: string | null;
  origin: string | null;
  active: boolean;
  archived: boolean;
  excerpt: string;
};
export type Mark = {
  turnId: string;
  kind: "pin" | "bookmark" | "include";
  label: string;
};
export type Navigation = { branches: Branch[]; marks: Mark[] };
export type FileMode = "always" | "auto" | "manual" | "excluded";
export type Resource = {
  id: string;
  projectId: string;
  name: string;
  mode: FileMode;
  tag: string;
  source: string;
  version: number;
  size: number;
  mime: string;
  created: number;
};
export type Evidence = {
  id: string;
  version: number;
  name: string;
  excerpt: string;
  mode: FileMode;
};
export type Preview = {
  input: Input[];
  tokens: number;
  digest: string;
  files: Evidence[];
  model: string;
  route: string;
};
export type AgentSpec = {
  id: string;
  name: string;
  role: string;
  objective: string;
  instructions: string;
  model: string;
  files: string[];
  depends: string[];
  budget: number;
};
export type WorkflowSpec = {
  projectId: string;
  objective: string;
  route: string;
  agents: AgentSpec[];
  concurrency: number;
  budget: number;
  timeout: number;
  retries: number;
};
export type Activity = {
  seq: number;
  time: number;
  agent: string;
  kind: string;
  data: Record<string, unknown>;
};
export type Workflow = {
  id: string;
  created: number;
  status: string;
  spec: WorkflowSpec;
  events: Activity[];
};
