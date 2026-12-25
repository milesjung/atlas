import { useEffect, useReducer, useState } from "react";
import { history, step, restore, type Saved, type Viewport } from "./history";
export function useCanvas(projectId: string, route: string) {
  const key = "atlas:canvas:" + JSON.stringify([projectId, route]);
  const [initial] = useState(() => {
    try {
      return {
        ...restore(localStorage.getItem(key), projectId, route),
        failed: false,
      };
    } catch {
      return { ...restore(null, projectId, route), failed: true };
    }
  });
  const [blocked, unblock] = useState(initial.failed);
  const [warning, setWarning] = useState("");
  const [state, dispatch] = useReducer(step, initial.draft, history);
  const [presets, setPresets] = useState(initial.presets);
  const [viewport, onViewport] = useState<Viewport | undefined>(
    initial.viewport,
  );
  const d = state.present;
  useEffect(() => {
    if (blocked) return;
    const value: Saved = { version: 1, draft: d, presets, viewport };
    try {
      localStorage.setItem(key, JSON.stringify(value));
      queueMicrotask(() => setWarning(""));
    } catch {
      queueMicrotask(() =>
        setWarning(
          "Could not save this canvas. Check browser storage before leaving.",
        ),
      );
    }
  }, [key, d, presets, viewport, blocked]);
  return {
    d,
    commit: dispatch,
    canUndo: !!state.past.length,
    canRedo: !!state.future.length,
    presets,
    setPresets,
    viewport,
    onViewport,
    warning,
    blocked,
    unblock,
  };
}
