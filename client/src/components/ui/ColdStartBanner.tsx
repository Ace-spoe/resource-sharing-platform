import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { subscribeSlowRequests } from "../../api/client";

/**
 * Appears calmly at the top of the shell only when an API request has been
 * in flight past the cold-start threshold (4s) — helpful on Render free tier.
 */
export function ColdStartBanner() {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    return subscribeSlowRequests(setIsSlow);
  }, []);

  if (!isSlow) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-accent-border bg-accent-soft px-4 py-2 text-sm text-accent"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-2">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={1.6} aria-hidden="true" />
        <span>Waking up the archive server. This can take a few seconds on the first request.</span>
      </div>
    </div>
  );
}

export default ColdStartBanner;
