import type { Input } from "../contracts";
import { mock } from "./mock";
import * as plan from "./chatgpt";
export type Usage = { input: number; output: number; cached: number };
export interface Provider {
  stream: (
    input: Input[],
    model: string,
    signal: AbortSignal,
    usage: (u: Usage) => void,
  ) => AsyncGenerator<string>;
}
export async function provider(
  route: string,
  model: string,
): Promise<Provider> {
  if (route === "mock")
    return { stream: (input, _model, signal) => mock(input, signal) };
  if (route !== "chatgpt") throw Error("Unknown provider");
  const initial = plan.generation();
  const connection = await plan.status();
  if (!connection.connected || !connection.models.includes(model))
    throw Error("Reconnect ChatGPT and choose an available model.");
  return {
    stream(...args) {
      if (plan.generation() !== initial)
        throw Error("Reconnect ChatGPT and review again.");
      return plan.stream(...args);
    },
  };
}
