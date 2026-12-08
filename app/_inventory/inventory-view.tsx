"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pinSlot, PIN_SLOTS, setPinned, useAccount, useAccountKnown } from "../_account/account";
import { pendingPlant } from "../_garden/layout";
import { LoadingNote } from "../_components/loading-note";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { DonationLimitError, donatePlant, nurseryNotice, useDonatedPlantIds } from "../_nursery/nursery";
import { noticeConfetti } from "../_nursery/nursery-notice";
import { ArtistButton, edgeStyle, FilterFace, FilterMenu, gridStyle, VisitBackButton, Pager, SEARCH_DELAY_MS, SearchBox, toggled, useCardGrid, useSwipePages } from "./card-grid";
import { deletePlant, inventory, useInventory, type InventoryPlant } from "./inventory";
import { OwnedCard, PlantCard } from "./plant-card";
import { rarityRank } from "../_rarity/rarity";

type SortKey = "latest" | "oldest" | "rarity" | "ownership";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "latest", label: "Latest" },
  { key: "oldest", label: "Oldest" },
  { key: "rarity", label: "Rarity" },
  { key: "ownership", label: "Ownership" },
];

// Picking a plant to donate or pin only shows originals, so sorting by owner means nothing.
const DONATE_SORTS = SORTS.filter((option) => option.key !== "ownership");

type FilterKey = "all" | "original" | "bought";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "original", label: "Originals" },
  { key: "bought", label: "Bought" },
];

/** Originals are the player's own drawings; bought ones carry another artist's name. */
function matchesFilter(plant: InventoryPlant, filter: FilterKey) {
  return filter === "all" || (filter === "original") === (plant.artist === null);
}

/** A search matches the plant's name or, for bought plants, the artist's. */
function matchesSearch(plant: InventoryPlant, search: string) {
  if (!search) return true;
  return plant.name.toLowerCase().includes(search) || (plant.artist ?? "").toLowerCase().includes(search);
}

function sortPlants(plants: InventoryPlant[], sort: SortKey) {
  const newestFirst = (a: InventoryPlant, b: InventoryPlant) => b.createdAt - a.createdAt;
  const sorted = [...plants];
  switch (sort) {
    case "latest":
      return sorted.sort(newestFirst);
    case "oldest":
      return sorted.sort((a, b) => a.createdAt - b.createdAt);
    case "rarity":
      return sorted.sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity) || newestFirst(a, b));
    case "ownership":
      // The player's own plants first, then ones bought from other artists.
      return sorted.sort((a, b) => Number(a.artist !== null) - Number(b.artist !== null) || newestFirst(a, b));
  }
}

/** A picked card's step: its first choices, or asking to confirm (Delete, or Donate). */
type Selection = { id: string; confirming: boolean };

type InventoryViewProps =
  /** The Inventory page: picking a card offers Use or Delete. */
  | { mode: "browse" }
  /** Choosing a plant for a garden tile: picking a card chooses it straight away. */
  | { mode: "pick"; onPick: (plant: InventoryPlant) => void; onCancel: () => void }
  /** Choosing one of your originals to donate to the Nursery: Donate, then Confirm. */
  | { mode: "donate" }
  /** Choosing one of your originals to pin on your profile (the Me page): Pin. */
  | { mode: "pin" };

export function InventoryView(props: InventoryViewProps) {
  const router = useRouter();
  // Nothing is said (no empty message, count or filter) until the plants are in (TODO 101).
  const loaded = inventory.useLoaded();
  const allPlants = useInventory();
  const donated = useDonatedPlantIds();
  const areaRef = useRef<HTMLDivElement>(null);
  const grid = useCardGrid(areaRef);
  const account = useAccount();
  const accountKnown = useAccountKnown();
  const donating = props.mode === "donate";
  const pinning = props.mode === "pin";
  // Donating and pinning need an account: a guest who lands here (by link or
  // after signing out) goes to sign up / log in instead.
  const needsAccount = donating || pinning;
  useEffect(() => {
    if (accountKnown && needsAccount && !account) router.replace("/me");
  }, [accountKnown, needsAccount, account, router]);
  // Only your own drawings can be donated or pinned, so bought plants aren't offered.
  const originalsOnly = donating || pinning;
  const plants = useMemo(() => (originalsOnly ? allPlants.filter((plant) => plant.artist === null) : allPlants), [allPlants, originalsOnly]);
  // Pinning: plants already on the profile are greyed out, like ones already donated.
  const pinned = useMemo(() => new Set(account?.pinned.filter((id): id is string => id !== null)), [account]);
  const isTaken = (plant: InventoryPlant) => (donating ? donated.has(plant.id) : pinning && pinned.has(plant.id));

  const [sort, setSort] = useState<SortKey>("latest");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  // Donated cards tapped to show the owned card; tapping again flips them back.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");

  const shownFilter = originalsOnly ? "all" : filter;
  const shownSort = originalsOnly && sort === "ownership" ? "latest" : sort;
  const searchKey = search.trim().toLowerCase();
  const sorted = useMemo(
    () => sortPlants(plants.filter((plant) => matchesFilter(plant, shownFilter) && matchesSearch(plant, searchKey)), shownSort),
    [plants, shownSort, shownFilter, searchKey],
  );

  const perPage = grid.columns * grid.rows;
  const pageCount = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(currentPage * perPage, (currentPage + 1) * perPage);
  const selected = selection && visible.some((plant) => plant.id === selection.id) ? selection : null;
  // No plants at all, versus plants that the filter hides.
  const isEmpty = loaded && plants.length === 0;
  const noMatches = loaded && !isEmpty && sorted.length === 0;

  const onCancel = props.mode === "pick" ? props.onCancel : null;

  // Coming back starts on the first page with nothing selected or searched
  // and the menu shut. The sort and filter are kept.
  useResetOnLeave(() => {
    setSelection(null);
    setFlipped(new Set());
    setMenuOpen(false);
    setPage(0);
    setSearchText("");
    setSearch("");
  });

  // The search runs once typing pauses.
  useEffect(() => {
    if (searchText === search) return;
    const timer = window.setTimeout(() => runSearch(searchText), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText, search]);

  // Escape backs out one step: the menu, then the selection, then the picker.
  useEffect(() => {
    if (!menuOpen && !selected && !onCancel) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menuOpen) setMenuOpen(false);
      else if (selected) {
        if (!busy) setSelection(null);
      } else onCancel?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen, selected, onCancel, busy]);

  function runSearch(text: string) {
    setSearch(text);
    setPage(0);
    setSelection(null);
  }

  function chooseSort(key: SortKey) {
    setSort(key);
    setPage(0);
    setMenuOpen(false);
  }

  function chooseFilter(key: FilterKey) {
    setFilter(key);
    setPage(0);
    setSelection(null);
    setMenuOpen(false);
  }

  function goToPage(next: number) {
    if (busy) return;
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    setSelection(null);
  }

  const swipe = useSwipePages((step) => goToPage(currentPage + step));

  function choose(plant: InventoryPlant) {
    if (props.mode === "pick") {
      props.onPick(plant);
      return;
    }
    if (busy) return;
    if (isTaken(plant)) setFlipped((current) => toggled(current, plant.id));
    else setSelection({ id: plant.id, confirming: false });
  }

  // The pin picker is opened from the profile, which says which slot to fill;
  // both ways out go back to the profile.
  function backToProfile() {
    if (pinSlot.get() !== null) router.back();
    else router.replace("/me");
    pinSlot.set(null);
  }

  function pin(plant: InventoryPlant) {
    const empty = account?.pinned.findIndex((id) => id === null) ?? -1;
    const slot = pinSlot.get() ?? (empty >= 0 ? empty : 0);
    setPinned(Math.min(slot, PIN_SLOTS - 1), plant.id);
    backToProfile();
  }

  function use(plant: InventoryPlant) {
    pendingPlant.set(plant.id);
    router.push("/");
  }

  function remove(plant: InventoryPlant) {
    deletePlant(plant.id);
    setSelection(null);
  }

  // Donating sends the plant off, then shows the Nursery's first page with
  // the pop-up (and confetti) over it.
  async function donate(plant: InventoryPlant) {
    // Donating needs a signature: a guest goes to sign up first.
    if (!account) {
      router.push("/me");
      return;
    }
    setBusy(true);
    let kind: "donated" | "failed" | "limit" = "donated";
    try {
      await donatePlant(plant);
    } catch (error) {
      kind = error instanceof DonationLimitError ? "limit" : "failed";
    }
    setBusy(false);
    nurseryNotice.set({
      id: Date.now(),
      kind,
      name: kind === "limit" ? "" : plant.name,
      confetti: kind === "donated" ? noticeConfetti() : null,
    });
    // Today's donations used up: back to the Nursery, which says so.
    if (kind !== "failed") router.push("/nursery");
    else setSelection(null);
  }

  const onMenuOpenChange = useCallback((open: boolean) => setMenuOpen(open), []);
  const sortLabel = SORTS.find((option) => option.key === shownSort)?.label;
  const filterLabel = FILTERS.find((option) => option.key === shownFilter)?.label;
  const menuGroups = [
    { label: "Sort", options: originalsOnly ? DONATE_SORTS : SORTS, value: shownSort, onChoose: (key: string) => chooseSort(key as SortKey) },
    ...(originalsOnly ? [] : [{ label: "Show", options: FILTERS, value: filter, onChoose: (key: string) => chooseFilter(key as FilterKey) }]),
  ];

  return (
    <div className={props.mode === "pick" ? "inventory is-picking" : "inventory"} style={edgeStyle(grid)}>
      <div className="inventory-toolbar">
        {/* The Nursery's toolbar, less Donate: greyed out while there's nothing to sort or search. */}
        <FilterMenu
          button={<FilterFace changed={shownSort !== "latest" || shownFilter !== "all"} />}
          buttonClassName="inventory-filter-button icon-filter-button"
          disabled={!loaded || isEmpty}
          groups={menuGroups}
          label={originalsOnly ? `Sort: ${sortLabel}` : `Sort and filter: ${sortLabel}, ${filterLabel}`}
          onOpenChange={onMenuOpenChange}
          open={menuOpen}
        />
        <SearchBox
          count={loaded && !isEmpty ? sorted.length : undefined}
          disabled={!loaded || isEmpty}
          label={originalsOnly ? "Search your plants" : "Search plants and artists"}
          onChange={setSearchText}
          onSubmit={() => runSearch(searchText)}
          value={searchText}
        />
        {/* The way out: back to a garden you're visiting (home is the nav logo); over the
            garden, an arrow back that just closes the picker; choosing a
            plant to donate, Cancel back to the Nursery; choosing one to pin,
            Cancel back to the profile. */}
        {pinning ? (
          <button className="inventory-back inventory-cancel" onClick={backToProfile} type="button">
            CANCEL
          </button>
        ) : onCancel ? (
          <button aria-label="Back" className="icon-button" onClick={onCancel} type="button">
            <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
          </button>
        ) : donating ? (
          <Link className="inventory-back inventory-cancel" href="/nursery">
            CANCEL
          </Link>
        ) : (
          <VisitBackButton />
        )}
      </div>

      <div className="inventory-area" ref={areaRef} {...swipe}>
        {loaded && !isEmpty ? (
          <ul className="inventory-grid" style={gridStyle(grid)}>
            {visible.map((plant) => {
              const isSelected = selected?.id === plant.id;
              const isDone = isTaken(plant);
              return (
                // Plants already donated are greyed out and can't be picked;
                // tapping one flips it to say Donated.
                <li className={`inventory-cell${isSelected ? " is-selected" : ""}${isDone ? " is-done" : ""}`} key={plant.id}>
                  {isSelected ? (
                    // The picked card turns into its buttons.
                    <div aria-label={`“${plant.name}”`} className={originalsOnly ? "card-actions is-single" : "card-actions has-artist"} role="group">
                      {pinning ? (
                        <>
                          <button autoFocus className="card-action card-action-main" onClick={() => pin(plant)} type="button">
                            Pin
                          </button>
                          <button className="card-action card-action-wide" onClick={() => setSelection(null)} type="button">
                            Cancel
                          </button>
                        </>
                      ) : donating ? (
                        // One button that asks again before it acts: Donate, then Confirm.
                        <>
                          <button
                            aria-busy={busy}
                            autoFocus
                            className="card-action card-action-main"
                            disabled={busy}
                            key={selected.confirming ? "confirm" : "donate"}
                            onClick={() => (selected.confirming ? donate(plant) : setSelection({ id: plant.id, confirming: true }))}
                            type="button"
                          >
                            {selected.confirming ? "Confirm" : "Donate"}
                          </button>
                          <button className="card-action card-action-wide" disabled={busy} onClick={() => setSelection(null)} type="button">
                            Cancel
                          </button>
                        </>
                      ) : (
                        // Use, with Cancel and the trash under it. The trash asks
                        // first: Use turns into a red Delete and the trash greys
                        // out; Cancel then backs out of deleting.
                        <>
                          {selected.confirming ? (
                            <button className="card-action card-action-main is-danger" key="delete" onClick={() => remove(plant)} type="button">
                              Delete
                            </button>
                          ) : (
                            <button autoFocus className="card-action card-action-main" key="use" onClick={() => use(plant)} type="button">
                              Use
                            </button>
                          )}
                          <ArtistButton artist={plant.artist} ownName={account?.username ?? "You"} />
                          {/* Focus lands on the safe choice while asking. */}
                          <button
                            autoFocus={selected.confirming}
                            className="card-action"
                            key={selected.confirming ? "keep" : "cancel"}
                            onClick={() => (selected.confirming ? setSelection({ id: plant.id, confirming: false }) : setSelection(null))}
                            type="button"
                          >
                            {selected.confirming ? "Keep" : "Cancel"}
                          </button>
                          <button
                            aria-label={`Delete “${plant.name}”`}
                            className="card-action card-action-trash"
                            disabled={selected.confirming}
                            onClick={() => setSelection({ id: plant.id, confirming: true })}
                            type="button"
                          >
                            <Image alt="" height={22.8333} src="/figma/inventory/trash.svg" width={20.75} />
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    <button
                      aria-label={isDone ? `“${plant.name}”, already ${pinning ? "pinned" : "donated"}` : undefined}
                      className="inventory-card-button"
                      onClick={() => choose(plant)}
                      type="button"
                    >
                      {isDone && flipped.has(plant.id) ? <OwnedCard label={pinning ? "Pinned" : "Donated"} /> : <PlantCard plant={plant} />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <Pager label="Inventory pages" onPage={goToPage} page={currentPage} pageCount={pageCount} />

      {loaded ? null : <LoadingNote text="Loading your plants..." />}
      {isEmpty ? (
        <div className="inventory-empty">
          <p>{originalsOnly ? "No plants of your own yet" : "Nothing here"}</p>
          <Link href="/plant-new">
            Start planting
          </Link>
        </div>
      ) : null}
      {noMatches ? (
        <div className="inventory-empty no-matches">
          <p>{searchKey ? `No plants called “${search.trim()}”` : filter === "bought" ? "No bought plants yet" : "No originals yet"}</p>
        </div>
      ) : null}

      {/* While a card shows its buttons, tapping anywhere else cancels (it never picks another card). */}
      {selected ? <div aria-hidden className="inventory-veil" onClick={() => (busy ? undefined : setSelection(null))} /> : null}
    </div>
  );
}
