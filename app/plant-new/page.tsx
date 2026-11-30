import type { Metadata } from "next";
import { PlantNew } from "../_drawing/plant-new";

export const metadata: Metadata = {
  title: "Plant New",
  description: "Draw and name a new plant for your garden.",
};

export default function PlantNewPage() {
  return (
    <main className="garden-home">
      {/* The nav bar is part of PlantNew, which locks it during the rarity reveal. */}
      <PlantNew />
    </main>
  );
}
