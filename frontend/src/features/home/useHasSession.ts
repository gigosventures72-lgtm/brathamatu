import { useEffect, useState } from "react";
import { hasAuthSession } from "../../lib/api/client";

/**
 * True once hydrated in a browser that holds a BrathaMatu session token.
 * Reads storage after mount so the server-rendered homepage and the first
 * client render match.
 */
export function useHasSession(): boolean {
  const [hasSession, setHasSession] = useState(false);
  useEffect(() => {
    try {
      setHasSession(hasAuthSession());
    } catch {
      setHasSession(false);
    }
  }, []);
  return hasSession;
}
