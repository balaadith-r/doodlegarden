import type { Metadata } from "next";
import { SiteHeader } from "../_components/site-header";
import { NurseryView } from "../_nursery/nursery-view";

export const metadata: Metadata = {
  title: "Nursery",
  description: "Plants donated by other players, ready to add to your inventory.",
};

export default function NurseryPage() {
  return (
    <main className="garden-home">
      <SiteHeader current="Nursery" />
      <NurseryView />
    </main>
  );
}
