"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { pageTrail } from "../_garden/visit";

/** Notes each page shown (in SiteHeader, so on every page), so a garden visit knows where it came from. */
export function PageTrail() {
  const path = usePathname();
  useEffect(() => {
    const trail = pageTrail.get();
    if (trail.current !== path) pageTrail.set({ current: path, previous: trail.current });
  }, [path]);
  return null;
}
