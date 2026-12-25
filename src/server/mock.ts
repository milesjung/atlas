import { setTimeout as delay } from "node:timers/promises";
import type { Input } from "../contracts";

const sample = `Here’s a **local formatting demo** with sample reading times.

| Chapter | Minutes |
| :--- | ---: |
| Introduction | 8 |
| Methods | 12 |
| Results | 16 |

The average is $\\frac{8+12+16}{3}=12$ minutes per chapter.

\`\`\`typescript
const minutes = [8, 12, 16];
const total = minutes.reduce((sum, value) => sum + value, 0);
const average = total / minutes.length;
\`\`\`

Try copying the code above. This example is built in and runs without an AI model.`;

function reply(input: Input[]) {
  const messages = input.filter((item) => item.role === "user");
  const prompt = messages.at(-1)?.content ?? "";
  if (
    /\b(markdown|formatting|format|demo|table[s]?|code|math|latex|equations?)\b/i.test(
      prompt,
    )
  ) {
    return sample;
  }
  const words = prompt.match(/\S+/g)?.length ?? 0;
  return `I received **${words} ${words === 1 ? "word" : "words"}** in your latest message. This local mock can test streaming and conversation history. It can’t answer questions with AI.

Type **show formatting** to try a table, an equation and a code block.`;
}

export async function* mock(input: Input[], signal: AbortSignal) {
  signal.throwIfAborted();
  const chunks = reply(input).match(/\S+\s*/g) ?? [];
  const interval = Math.round(1800 / Math.max(1, chunks.length - 1));
  for (const [index, chunk] of chunks.entries()) {
    if (index) await delay(interval, undefined, { signal });
    signal.throwIfAborted();
    yield chunk;
  }
}
