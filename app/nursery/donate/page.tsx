import type { Metadata } from "next";
import { SiteHeader } from "../../_components/site-header";
import { InventoryView } from "../../_inventory/inventory-view";

export const metadata: Metadata = {
  title: "Donate a plant",
  description: "Choose one of your own plants to donate to the Nursery.",
};

/** Donate, from the Nursery: your inventory, ready to pick one of your own plants. */
export default function DonatePage() {
  return (
    <main className="garden-home">
      {/* Still part of the Nursery: Cancel goes back to it. */}
      <SiteHeader current="Nursery" />
      <InventoryView mode="donate" />
    </main>
  );
}
