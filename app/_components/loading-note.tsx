"use client";

import { useEffect, useState } from "react";

/**
 * A quiet note for a slow load (TODO 101): nothing for the first second, so
 * quick loads don't flash it, then the text (while retrying, say).
 */
export function LoadingNote({ text }: { text: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), 1000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className="loading-note" role="status">
      {shown ? text : null}
    </p>
  );
}
