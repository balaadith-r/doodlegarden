import type { Metadata } from "next";
import { SiteHeader } from "../../_components/site-header";
import { InventoryView } from "../../_inventory/inventory-view";

export const metadata: Metadata = {
  title: "Pin a plant",
  description: "Choose one of your own plants to pin on your profile.",
};

/** Pinning, from the profile's + or Replace: your inventory, ready to pick one of your own plants. */
export default function PinPage() {
  return (
    <main className="garden-home">
      {/* Still part of the Me page: Cancel goes back to it. */}
      <SiteHeader current="Me" />
      <InventoryView mode="pin" />
    </main>
  );
}
