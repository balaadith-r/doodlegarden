import type { Metadata } from "next";
import { SiteHeader } from "../../_components/site-header";
import { UsersView } from "../../_nursery/users-view";

export const metadata: Metadata = {
  title: "Users",
  description: "Find a gardener by name and visit their garden.",
};

export default function UsersPage() {
  return (
    <main className="garden-home">
      <SiteHeader current="Nursery" />
      <UsersView />
    </main>
  );
}
