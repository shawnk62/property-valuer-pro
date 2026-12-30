import { useEffect, useRef } from "react";

/**
 * Text fields that hold keystrokes briefly before committing them to the draft
 * register here, so a refresh, tab switch or screen change can commit them first.
 */
const flushers = new Set<() => void>();

export function registerPendingText(flush: () => void): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export function flushPendingText() {
  for (const flush of Array.from(flushers)) {
    try {
      flush();
    } catch (err) {
      console.error("pending text flush failed", err);
    }
  }
}

/**
 * Commit buffered text on pagehide, when the tab is hidden, and on unmount.
 * hasPending says whether the field holds text not yet committed.
 */
export function useFlushPendingText(commit: () => void, hasPending: () => boolean) {
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const pendingRef = useRef(hasPending);
  pendingRef.current = hasPending;
  useEffect(() => {
    const flush = () => {
      if (pendingRef.current()) commitRef.current();
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const unregister = registerPendingText(flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      unregister();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVis);
      flush();
    };
  }, []);
}
