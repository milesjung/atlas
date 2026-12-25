import { useEffect, useState } from "react";
import type { Resource } from "../contracts";
import { request, warn } from "./client";
type Access = {
  workflow: string;
  agent: string;
  version: number;
  time: number;
  name: string;
};

export function FileDetails({
  file,
  version,
  preview,
}: {
  file: Resource;
  version: number;
  preview: { base64: string; mime: string; text: string };
}) {
  const [url, setUrl] = useState("");
  const [access, setAccess] = useState<Access[]>();
  useEffect(() => {
    const uri = URL.createObjectURL(
      new Blob(
        [Uint8Array.from(atob(preview.base64), (s) => s.charCodeAt(0))],
        { type: preview.mime },
      ),
    );
    const frame = requestAnimationFrame(() => setUrl(uri));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(uri);
    };
  }, [preview]);
  const lines = preview.text.split("\n", 100);
  return (
    <>
      <div className="row">
        {url && (
          <a download={file.name} href={url}>
            Download original · v{version}
          </a>
        )}
        <button
          type="button"
          onClick={() =>
            request<Access[]>("files", {
              op: "access",
              projectId: file.projectId,
              id: file.id,
            })
              .then(setAccess)
              .catch(warn)
          }
        >
          Agent access
        </button>
      </div>
      {access && (
        <div>
          {access.length === 0
            ? "No recorded agent reads."
            : access.map((a, i) => (
                <p key={i}>
                  {a.name} · v{a.version} · {new Date(a.time).toLocaleString()}
                </p>
              ))}
        </div>
      )}
      {url && preview.mime === "application/pdf" && (
        <object
          aria-label="PDF preview"
          data={url}
          type="application/pdf"
          style={{ width: "100%", height: "55vh" }}
        >
          Use the download to open the full PDF.
        </object>
      )}
      {(preview.mime.includes("spreadsheetml") ||
        preview.mime === "text/tab-separated-values") && (
        <details open>
          <summary>Spreadsheet preview · first 100 lines</summary>
          <div style={{ overflow: "auto", maxHeight: "42vh" }}>
            <table>
              {lines.map((line, i) => (
                <tbody key={i}>
                  <tr>
                    {line.split("\t", 60).map((cell, j) => (
                      <td
                        key={j}
                        style={{ border: "1px solid var(--line)", padding: 6 }}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                </tbody>
              ))}
            </table>
          </div>
        </details>
      )}
    </>
  );
}
