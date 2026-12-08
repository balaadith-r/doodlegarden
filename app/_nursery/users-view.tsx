"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "../_account/account";
import { gardenHref } from "../_garden/visit";
import { SEARCH_DELAY_MS, SearchBox, VisitBackButton } from "../_inventory/card-grid";
import { supabaseBrowser } from "../_lib/supabase/browser";
import { NurseryTabs } from "./nursery-tabs";

// The most names one search shows.
const MOST_RESULTS = 50;

/** Names containing `text` (as plain text: % and _ are just letters), A to Z. Profiles are public. */
async function findUsers(text: string): Promise<string[] | null> {
  const term = text.replace(/[\\%_]/g, (letter) => `\\${letter}`);
  const { data, error } = await supabaseBrowser().from("profiles").select("username").ilike("username", `%${term}%`).order("username_key").limit(MOST_RESULTS);
  if (error) return null;
  return (data ?? []).map((row) => String(row.username));
}

/**
 * The Nursery's Users tab (TODO 81): find a gardener by name. Nothing shows
 * until you type; each name is a box that visits their garden.
 */
export function UsersView() {
  const account = useAccount();
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ search: string; names: string[] | null } | null>(null);

  // The search runs once typing pauses.
  useEffect(() => {
    if (text === search) return;
    const timer = window.setTimeout(() => setSearch(text), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, search]);

  useEffect(() => {
    const term = search.trim();
    if (!term) return;
    let cancelled = false;
    void findUsers(term).then((names) => {
      if (!cancelled) setFound({ search: term, names });
    });
    return () => {
      cancelled = true;
    };
  }, [search]);

  const term = search.trim();
  const result = term && found?.search === term ? found.names : undefined;

  return (
    <div className="inventory nursery-users">
      <NurseryTabs current="Users" />
      {/* As wide as the Leaderboards board button, centred. */}
      <div className="board-bar">
        <SearchBox disabled={false} label="Search users" onChange={setText} onSubmit={() => setSearch(text)} value={text} />
        <VisitBackButton />
      </div>
      {result ? (
        <ul className="users-list">
          {result.map((name) => (
            <li key={name}>
              <Link className="users-name" href={name === account?.username ? "/" : gardenHref(name)}>
                {name}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {result?.length === 0 ? <p className="board-empty">No one called “{term}”</p> : null}
      {result === null ? <p className="board-empty">Couldn&apos;t search, try again</p> : null}
    </div>
  );
}
