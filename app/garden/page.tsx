import type { Metadata } from "next";
import { Suspense } from "react";
import { SiteHeader } from "../_components/site-header";
import { GardenVisit } from "../_garden/garden-visit";

export const metadata: Metadata = {
  title: "Garden",
  description: "Another player's garden.",
};

/**
 * Someone else's garden: /garden?name=<username>. One static page for every
 * player; the browser reads the name and loads their garden, so a visit costs
 * no server function.
 */
export default function VisitPage() {
  return (
    <main className="garden-home">
      <SiteHeader />
      <Suspense fallback={null}>
        <GardenVisit />
      </Suspense>
    </main>
  );
}
