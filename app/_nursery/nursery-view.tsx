"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ADMIN_TOOLS } from "../_admin/admin";
import { NurseryAdminBar } from "../_admin/nursery-admin-bar";
import { FilterIcon, FilterMenu, gridStyle, Pager, useCardGrid, useSwipePages } from "../_inventory/card-grid";
import { useInventory } from "../_inventory/inventory";
import { PlantCard } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { useHydrated } from "../_lib/stores";
import { addFromNursery, nurseryNotice, useDonatedPlantIds, useNurseryPage, type NurseryCard, type NurseryShow, type NurserySort } from "./nursery";
import { noticeConfetti, NurseryNoticePopup } from "./nursery-notice";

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

// The search waits this long after the last key before it runs, so typing a
// word asks once rather than once a letter.
const SEARCH_DELAY_MS = 300;
const SEARCH_MAX_LENGTH = 30;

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
  const notice = nurseryNotice.useValue();
  const areaRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const grid = useCardGrid(areaRef);

  const [sort, setSort] = useState<NurserySort>("latest");
  const [show, setShow] = useState<NurseryShow>("all");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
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
  const isEmpty = hydrated && result.isEmpty;
  const noMatches = hydrated && !result.isEmpty && result.total === 0;
  // Donating needs one of your own plants that isn't in the Nursery yet.
  const canDonate = useMemo(() => plants.some((plant) => plant.artist === null && !donated.has(plant.id)), [plants, donated]);

  // Coming back starts on the first page, with nothing selected or searched
  // and the menu shut. The sort and filter are kept.
  useResetOnLeave(() => {
    setSelection(null);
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
    setSelection((current) => (current?.id === card.id ? null : { id: card.id, confirming: false }));
  }

  async function add(card: NurseryCard) {
    setBusy(true);
    let kind: "added" | "failed" = "added";
    try {
      await addFromNursery(card);
    } catch {
      kind = "failed";
    }
    setBusy(false);
    nurseryNotice.set({ id: Date.now(), kind, name: card.name, confetti: kind === "added" ? noticeConfetti() : null });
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
    <div className="inventory nursery">
      <div className="inventory-toolbar nursery-toolbar">
        <FilterMenu
          button={
            <>
              <FilterIcon />
              {isFiltered ? <span aria-hidden className="nursery-filter-dot" /> : null}
            </>
          }
          buttonClassName="inventory-filter-button nursery-filter-button"
          disabled={!hydrated || isEmpty}
          groups={menuGroups}
          label={`Sort and filter: ${sortLabel}, ${showLabel}`}
          onOpenChange={onMenuOpenChange}
          open={menuOpen}
        />
        <label className={!hydrated || isEmpty ? "nursery-search is-disabled" : "nursery-search"}>
          <Image alt="" className="nursery-search-icon" height={17} src="/figma/nursery/search.svg" width={17} />
          <input
            aria-label="Search plants and artists"
            autoComplete="off"
            disabled={!hydrated || isEmpty}
            enterKeyHint="search"
            maxLength={SEARCH_MAX_LENGTH}
            onChange={(event) => setSearchText(event.target.value)}
            onKeyDown={(event) => {
              // Enter searches straight away and puts the phone keyboard away.
              if (event.key !== "Enter") return;
              runSearch(searchText);
              searchRef.current?.blur();
            }}
            placeholder="Search..."
            ref={searchRef}
            spellCheck={false}
            type="search"
            value={searchText}
          />
        </label>
        <button className="nursery-donate" disabled={!hydrated || !canDonate} onClick={() => router.push("/nursery/donate")} type="button">
          Donate
        </button>
        {/* Back goes home, since there is no home button. */}
        <Link aria-label="Back to your garden" className="nursery-back" href="/">
          <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
        </Link>
      </div>

      <div className="inventory-area" ref={areaRef} {...swipe}>
        {hydrated && !isEmpty ? (
          <ul className="inventory-grid" style={gridStyle(grid)}>
            {result.cards.map((card, index) => {
              const isSelected = selected?.id === card.id;
              // The button goes in the next column over, the one before for the last column.
              const actionsOnLeft = index % grid.columns === grid.columns - 1;
              return (
                <li className={isSelected ? "inventory-cell is-selected" : "inventory-cell"} key={card.id}>
                  <button aria-pressed={isSelected} className="inventory-card-button" onClick={() => choose(card)} type="button">
                    <PlantCard ownLabel="You" plant={card} />
                  </button>
                  {isSelected ? (
                    <div className={actionsOnLeft ? "inventory-actions is-single is-left" : "inventory-actions is-single"}>
                      {card.owned ? (
                        <button autoFocus className="inventory-action card-action-wide" disabled type="button">
                          {card.artist === null ? "Yours" : "Owned"}
                        </button>
                      ) : (
                        // One button that asks again before it acts: Add Plant, then Confirm.
                        <button
                          aria-busy={busy}
                          autoFocus
                          className="inventory-action card-action-wide"
                          disabled={busy}
                          key={selected.confirming ? "confirm" : "add"}
                          onClick={() => (selected.confirming ? add(card) : setSelection({ id: card.id, confirming: true }))}
                          type="button"
                        >
                          {selected.confirming ? "Confirm" : "Add Plant"}
                        </button>
                      )}
                    </div>
                  ) : null}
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
        <div className="inventory-empty nursery-no-matches">
          <p>
            {search.trim()
              ? `No plants called “${search.trim()}”`
              : show === "mine"
                ? "Nothing donated yet"
                : "You have them all"}
          </p>
        </div>
      ) : null}

      {/* Blurs everything but the selected card; tapping it cancels. */}
      {selected ? <div aria-hidden className="inventory-veil" onClick={() => (busy ? undefined : setSelection(null))} /> : null}

      {notice ? <NurseryNoticePopup notice={notice} onClose={closeNotice} /> : null}
      {ADMIN_TOOLS ? <NurseryAdminBar /> : null}
    </div>
  );
}
