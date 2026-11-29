"use client";

import { useEffect } from "react";

/** Hands the browser on to the Portal with nothing on screen; the noscript refresh covers a blocked script. */
export function ContinueToPortal({ href }: { href: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return (
    <noscript>
      <meta httpEquiv="refresh" content={`0; url=${href}`} />
    </noscript>
  );
}
