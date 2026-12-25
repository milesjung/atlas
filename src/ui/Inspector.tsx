import type { Preview } from "../contracts";
export default function Inspector({
  value,
  confirm,
}: {
  value: Preview;
  confirm?: () => void;
}) {
  return (
    <>
      <p>
        {value.route === "mock"
          ? "Offline only"
          : "Sends to OpenAI under your ChatGPT plan"}{" "}
        · {value.model}
      </p>
      <strong>≈ {value.tokens.toLocaleString()} input tokens</strong>
      <p>
        Atlas estimates tokens from text size. Expand each entry to see its
        exact content in request order.
      </p>
      {value.files.map((f) => (
        <p key={f.id}>
          {f.name} · v{f.version} · {f.mode}
        </p>
      ))}
      {value.input.map((m, i) => (
        <details key={i}>
          <summary>
            {m.role} · {m.content.slice(0, 44)} · ≈{" "}
            {Math.ceil(new TextEncoder().encode(m.content).length / 3) + 5}
          </summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {m.content}
          </pre>
        </details>
      ))}
      {confirm && (
        <button className="primary" onClick={confirm}>
          Send this context
        </button>
      )}
    </>
  );
}
