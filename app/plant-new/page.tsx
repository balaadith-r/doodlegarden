import type { Metadata } from "next";
import { SiteHeader } from "../_components/site-header";
import { PlantNew } from "../_drawing/plant-new";

export const metadata: Metadata = {
  title: "Plant New",
  description: "Draw and name a new plant for your garden.",
};

export default function PlantNewPage() {
  return (
    <main className="garden-home">
      {/* Discard, or Proceed after the rarity reveal, is the way out. */}
      <SiteHeader locked />
      <PlantNew />
    </main>
  );
}
