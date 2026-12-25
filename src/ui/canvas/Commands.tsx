import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Point } from "./types";
export type Command = { label: string; run: () => void; shortcut?: string };
export function Commands({
  point,
  items,
  close,
}: {
  point: Point;
  items: Command[];
  close: () => void;
}) {
  const [query, filter] = useState("");
  const [index, highlight] = useState(0);
  const matches = items.filter((c) =>
    c.label.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, query]);
  function apply(c: Command) {
    close();
    c.run();
  }
  return (
    <div
      className="ac-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="ac-commands"
        role="dialog"
        aria-label="Canvas commands"
        style={{
          left: Math.max(8, Math.min(innerWidth - 336, point.x)),
          top: Math.max(8, Math.min(innerHeight - 300, point.y)),
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
          if (e.key === "Enter" && matches[index]) {
            e.preventDefault();
            apply(matches[index]);
          }
          if (["ArrowDown", "ArrowUp"].includes(e.key) && matches.length) {
            e.preventDefault();
            highlight(
              (index + matches.length + (e.key === "ArrowDown" ? 1 : -1)) %
                matches.length,
            );
          }
          if (e.key === "Tab") {
            e.preventDefault();
            close();
          }
          e.stopPropagation();
        }}
      >
        <div>
          <Search />
          <input
            autoFocus
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="ac-results"
            aria-activedescendant={
              matches.length ? "ac-option-" + index : undefined
            }
            placeholder="Search commands…"
            value={query}
            onChange={(e) => {
              filter(e.target.value);
              highlight(0);
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div id="ac-results" ref={list} role="listbox" aria-label="Actions">
          {matches.map((c, i) => (
            <button
              tabIndex={-1}
              role="option"
              id={"ac-option-" + i}
              aria-selected={index === i}
              key={i + "-" + c.label}
              onMouseMove={() => highlight(i)}
              onClick={() => apply(c)}
            >
              {c.label}
              {c.shortcut && <kbd>{c.shortcut}</kbd>}
            </button>
          ))}
          {!matches.length && <p>No matching commands</p>}
        </div>
      </div>
    </div>
  );
}
