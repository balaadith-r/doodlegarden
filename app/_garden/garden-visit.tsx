"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useAccount } from "../_account/account";
import { BackButton } from "../_account/me-view";
import { GardenCanvas } from "./garden-canvas";
import { pageTrail, useVisitedGarden, visiting, visitReturn } from "./visit";

/** "Adith's Garden" (or "James' Garden"). */
function gardenTitle(username: string) {
  return `${username}${/s$/i.test(username) ? "'" : "'s"} Garden`;
}

/**
 * Another player's garden, look only, with their name over it. The back
 * arrow ends the visit and returns to the page it started from (the Users
 * tab, a leaderboard, a plant card...); until then the other pages' back
 * arrow leads back here.
 */
export function GardenVisit() {
  const router = useRouter();
  const name = useSearchParams().get("name")?.trim() ?? "";
  const account = useAccount();
  const visit = useVisitedGarden(name);
  const isMine = account !== null && name.toLowerCase() === account.username.toLowerCase();

  // Your own name: that's just your garden.
  useEffect(() => {
    if (isMine) router.replace("/");
  }, [isMine, router]);

  // Remembered while you look around the other pages, so their back arrow
  // comes back here. A new visit notes the page it started from; coming back
  // from those pages keeps it.
  const username = visit.status === "ready" ? visit.garden.username : null;
  useEffect(() => {
    if (!username) return;
    if (visiting.get() !== username) {
      const from = pageTrail.get().previous;
      visitReturn.set(from && from !== "/garden" ? from : "/");
    }
    visiting.set(username);
  }, [username]);

  function back() {
    visiting.set(null);
    router.push(visitReturn.get());
  }

  return (
    <div className="garden-visit">
      <div className="garden-visit-bar">
        <BackButton onClick={back} />
        {username ? <h2 className="garden-visit-title">{gardenTitle(username)}</h2> : null}
      </div>
      {visit.status === "ready" && !isMine ? <GardenCanvas visit={visit.garden} /> : null}
      {visit.status === "missing" || visit.status === "failed" ? (
        <div className="inventory-empty">
          <p>{visit.status === "missing" ? "Garden not found" : "Couldn't load this garden"}</p>
        </div>
      ) : null}
    </div>
  );
}
