"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useAccount } from "../_account/account";
import { BackButton } from "../_account/me-view";
import { GardenCanvas } from "./garden-canvas";
import { useVisitedGarden, visiting } from "./visit";

/** "Adith's Garden" (or "James' Garden"). */
function gardenTitle(username: string) {
  return `${username}${/s$/i.test(username) ? "'" : "'s"} Garden`;
}

/**
 * Another player's garden, look only, with their name over it. The back
 * arrow is the one way to your own garden; until then Home (on the other
 * pages) leads back here.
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

  // Remembered while you look around the other pages, so Home comes back here.
  const username = visit.status === "ready" ? visit.garden.username : null;
  useEffect(() => {
    if (username) visiting.set(username);
  }, [username]);

  function backHome() {
    visiting.set(null);
    router.push("/");
  }

  return (
    <div className="garden-visit">
      <div className="garden-visit-bar">
        <BackButton onClick={backHome} />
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
