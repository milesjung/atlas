import { useEffect, useState } from "react";
import { request, warn } from "./client";
export default function Analytics({ projectId }: { projectId: string }) {
  const [data, show] = useState<
    Record<string, Record<string, number | string>>
  >({});
  useEffect(() => {
    request<typeof data>("analytics", { projectId }).then(show).catch(warn);
  }, [projectId]);
  return (
    <>
      <p>
        Project totals from local records. Token estimates are approximate.
        ChatGPT manages plan limits and any enabled credits.
      </p>
      {Object.entries(data).map(([title, rows]) => (
        <div key={title}>
          <h3>{title}</h3>
          {Object.entries(rows).map(([label, value]) => (
            <div
              key={label}
              className="row"
              style={{
                borderBottom: "1px solid var(--line)",
                padding: "6px 0",
              }}
            >
              <span className="grow">{label}</span>
              <strong>{value.toLocaleString()}</strong>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
