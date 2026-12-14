import { useEffect, useState } from "react";

/** Current Unix time in seconds, updated every minute, for "3 minutes ago" labels. */
export function useNowSeconds(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now() / 1000);
    }, 60_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}
