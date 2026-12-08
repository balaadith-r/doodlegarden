"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "../_account/account";
import { useLimitLeft } from "../_lib/daily-limits";
import { ADMIN_TOOLS } from "../_admin/admin";
import { NurseryAdminBar } from "../_admin/nursery-admin-bar";
import { ArtistButton, edgeStyle, FilterFace, FilterMenu, gridStyle, VisitBackButton, Pager, SEARCH_DELAY_MS, SearchBox, toggled, useCardGrid, useSwipePages } from "../_inventory/card-grid";
import { useInventory } from "../_inventory/inventory";
import { OwnedCard, PlantCard } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { useHydrated } from "../_lib/stores";
import { addFromNursery, nurseryNotice, useDonatedPlantIds, useNurseryPage, type NurseryCard, type NurseryShow, type NurserySort } from "./nursery";
import { noticeConfetti, NurseryNoticePopup } from "./nursery-notice";
import { NURSERY_SHRINK, NurseryTabs } from "./nursery-tabs";

const SORTS: { key: NurserySort; label: string }[] = [
  { key: "latest", label: "Latest" },
  { key: "oldest", label: "Oldest" },
  { key: "rarity", label: "Rarity" },
];

const SHOWS: { key: NurseryShow; label: string }[] = [
  { key: "all", label: "All" },
  { key: "mine", label: "Mine" },
  { key: "unowned", label: "Unowned" },
];


/** The pop-up after adding a plant (out here, as the React linter takes Date.now in the handler for render code). */
function addedNotice(kind: "added" | "failed", name: string) {
  return { id: Date.now(), kind, name, confetti: kind === "added" ? noticeConfetti() : null };
}

/** A picked card's step: Add Plant, then Confirm on the same button. */
type Selection = { id: string; confirming: boolean };

/**
 * The Nursery: every donated plant, newest first, a page at a time. Picking a
 * card offers Add Plant (then Confirm), which puts a copy in your inventory.
 * Donate takes you to your inventory to pick one of your own plants.
 */
export function NurseryView() {
  const router = useRouter();
  const hydrated = useHydrated();
  const plants = useInventory();
  const donated = useDonatedPlantIds();
  const account = useAccount();
  // With today's donations used up, Donate says so in the pop-up instead.
  const donationsToday = useLimitLeft("donations");
  const notice = nurseryNotice.useValue();
  const areaRef = useRef<HTMLDivElement>(null);
  const grid = useCardGrid(areaRef, NURSERY_SHRINK);

  const [sort, setSort] = useState<NurserySort>("latest");
  const [show, setShow] = useState<NurseryShow>("all");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  // Greyed cards tapped to show the owned card; tapping again flips them back.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [shownNoticeId, setShownNoticeId] = useState<number | null>(null);

  // A new pop-up (after adding here, or donating from the inventory) shows
  // over the first page, and after a donation, over the newest plants with
  // nothing hidden, so the donated plant is right there.
  if (notice && notice.id !== shownNoticeId) {
    setShownNoticeId(notice.id);
    setPage(0);
    setSelection(null);
    setMenuOpen(false);
    if (notice.kind === "donated") {
      setSort("latest");
      setShow("all");
      setSearchText("");
      setSearch("");
    }
  }

  const perPage = grid.columns * grid.rows;
  const result = useNurseryPage({ search, sort, show, page, perPage });
  const selected = selection && result.cards.some((card) => card.id === selection.id) ? selection : null;
  // Nothing is said about an empty Nursery or no matches until the page has arrived.
  const isEmpty = hydrated && result.loaded && result.isEmpty;
  const noMatches = hydrated && result.loaded && !result.isEmpty && result.total === 0;
  // Donating needs one of your own plants that isn't in the Nursery yet.
  const canDonate = useMemo(() => plants.some((plant) => plant.artist === null && !donated.has(plant.id)), [plants, donated]);

  // Coming back starts on the first page, with nothing selected or searched
  // and the menu shut. The sort and filter are kept.
  useResetOnLeave(() => {
    setSelection(null);
    setFlipped(new Set());
    setMenuOpen(false);
    setPage(0);
    setSearchText("");
    setSearch("");
    nurseryNotice.set(null);
  });

  // The search runs once typing pauses.
  useEffect(() => {
    if (searchText === search) return;
    const timer = window.setTimeout(() => {
      setSearch(searchText);
      setPage(0);
      setSelection(null);
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [searchText, search]);

  // Escape backs out one step: the menu, then the selection. The pop-up
  // handles its own.
  useEffect(() => {
    if (!menuOpen && !selected) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menuOpen) setMenuOpen(false);
      else if (!busy) setSelection(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen, selected, busy]);

  function runSearch(text: string) {
    setSearch(text);
    setPage(0);
    setSelection(null);
  }

  function chooseSort(key: NurserySort) {
    setSort(key);
    setPage(0);
    setMenuOpen(false);
  }

  function chooseShow(key: NurseryShow) {
    setShow(key);
    setPage(0);
    setSelection(null);
    setMenuOpen(false);
  }

  function goToPage(next: number) {
    if (busy) return;
    setPage(Math.min(Math.max(next, 0), result.pageCount - 1));
    setSelection(null);
  }

  const swipe = useSwipePages((step) => goToPage(result.page + step));

  function choose(card: NurseryCard) {
    if (busy) return;
    if (card.owned) setFlipped((current) => toggled(current, card.id));
    else setSelection({ id: card.id, confirming: false });
  }

  // Plants in the Nursery belong to players, so adding one needs an account:
  // a guest goes to sign up / log in (the Me page) instead of confirming.
  function addPlant(card: NurseryCard) {
    if (!account) router.push("/me");
    else setSelection({ id: card.id, confirming: true });
  }

  async function add(card: NurseryCard) {
    if (!account) {
      router.push("/me");
      return;
    }
    setBusy(true);
    let kind: "added" | "failed" = "added";
    try {
      await addFromNursery(card);
    } catch {
      kind = "failed";
    }
    setBusy(false);
    nurseryNotice.set(addedNotice(kind, card.name));
  }

  function donate() {
    if (!account) router.push("/me");
    else if (donationsToday.left <= 0) nurseryNotice.set({ id: Date.now(), kind: "limit", name: "", confetti: null });
    else router.push("/nursery/donate");
  }

  const onMenuOpenChange = useCallback((open: boolean) => setMenuOpen(open), []);
  const closeNotice = useCallback(() => nurseryNotice.set(null), []);
  // The menu marks the sort and filter in use; the dot says one is changed.
  const isFiltered = sort !== "latest" || show !== "all";
  const sortLabel = SORTS.find((option) => option.key === sort)?.label;
  const showLabel = SHOWS.find((option) => option.key === show)?.label;
  const menuGroups = [
    { label: "Sort", options: SORTS, value: sort, onChoose: (key: string) => chooseSort(key as NurserySort) },
    { label: "Show", options: SHOWS, value: show, onChoose: (key: string) => chooseShow(key as NurseryShow) },
  ];

  return (
    <div className="inventory nursery" style={edgeStyle(grid)}>
      <NurseryTabs current="Plants" />
      <div className="inventory-toolbar nursery-toolbar">
        <FilterMenu
          button={<FilterFace changed={isFiltered} />}
          buttonClassName="inventory-filter-button icon-filter-button"
          disabled={!hydrated || isEmpty}
          groups={menuGroups}
          label={`Sort and filter: ${sortLabel}, ${showLabel}`}
          onOpenChange={onMenuOpenChange}
          open={menuOpen}
        />
        <SearchBox
          count={hydrated && !isEmpty ? result.total : undefined}
          disabled={!hydrated || isEmpty}
          label="Search plants and artists"
          onChange={setSearchText}
          onSubmit={() => runSearch(searchText)}
          value={searchText}
        />
        {/* Donating needs a signature, so a guest goes to sign up first (the Me page). */}
        <button className="nursery-donate" disabled={!hydrated || !canDonate} onClick={donate} type="button">
          Donate
        </button>
        <VisitBackButton />
      </div>

      <div className="inventory-area" ref={areaRef} {...swipe}>
        {hydrated && !isEmpty ? (
          <ul className="inventory-grid" style={gridStyle(grid)}>
            {result.cards.map((card) => {
              const isSelected = selected?.id === card.id;
              return (
                // Plants already in your inventory (your own donations too) are
                // greyed out and can't be picked; tapping one flips it to say Owned.
                <li className={`inventory-cell${isSelected ? " is-selected" : ""}${card.owned ? " is-done" : ""}`} key={card.id}>
                  {isSelected ? (
                    // The picked card turns into its buttons: Add Plant (then
                    // Confirm on the same button), and Cancel.
                    <div aria-label={`“${card.name}”`} className="card-actions is-single has-artist" role="group">
                      <button
                        aria-busy={busy}
                        autoFocus
                        className="card-action card-action-main"
                        disabled={busy}
                        key={selected.confirming ? "confirm" : "add"}
                        onClick={() => (selected.confirming ? add(card) : addPlant(card))}
                        type="button"
                      >
                        {selected.confirming ? "Confirm" : "Add Plant"}
                      </button>
                      <ArtistButton artist={card.artist} disabled={busy} ownName={account?.username ?? "You"} />
                      <button className="card-action card-action-wide" disabled={busy} onClick={() => setSelection(null)} type="button">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      aria-label={card.owned ? `“${card.name}”, already in your inventory` : undefined}
                      className="inventory-card-button"
                      onClick={() => choose(card)}
                      type="button"
                    >
                      {card.owned && flipped.has(card.id) ? <OwnedCard label="Owned" /> : <PlantCard ownLabel="You" plant={card} />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <Pager label="Nursery pages" onPage={goToPage} page={result.page} pageCount={result.pageCount} />

      {isEmpty ? (
        <div className="inventory-empty">
          <p>Nothing here</p>
          <p>Start by donating yours</p>
        </div>
      ) : null}
      {noMatches ? (
        <div className="inventory-empty no-matches">
          <p>
            {search.trim()
              ? `No plants called “${search.trim()}”`
              : show === "mine"
                ? "Nothing donated yet"
                : "Wait for new plants"}
          </p>
        </div>
      ) : null}

      {/* While a card shows its buttons, tapping anywhere else cancels (it never picks another card). */}
      {selected ? <div aria-hidden className="inventory-veil" onClick={() => (busy ? undefined : setSelection(null))} /> : null}

      {notice ? <NurseryNoticePopup notice={notice} onClose={closeNotice} /> : null}
      {ADMIN_TOOLS ? <NurseryAdminBar /> : null}
    </div>
  );
}
