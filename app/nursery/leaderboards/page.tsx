import type { Metadata } from "next";
import { SiteHeader } from "../../_components/site-header";
import { LeaderboardView } from "../../_nursery/leaderboard-view";

export const metadata: Metadata = {
  title: "Leaderboards",
  description: "The top gardeners: rarest gardens, most popular, most planted and most generous.",
};

export default function LeaderboardsPage() {
  return (
    <main className="garden-home">
      <SiteHeader current="Nursery" />
      <LeaderboardView />
    </main>
  );
}
