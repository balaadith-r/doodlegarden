"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { pendingPlant } from "../_garden/layout";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { useHydrated } from "../_lib/stores";
import { deletePlant, useInventory, type InventoryPlant } from "./inventory";
import { PlantCard } from "./plant-card";
import { rarityRank } from "../_rarity/rarity";

type SortKey = "latest" | "oldest" | "rarity" | "ownership";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "latest", label: "Latest" },
  { key: "oldest", label: "Oldest" },
  { key: "rarity", label: "Rarity" },
  { key: "ownership", label: "Ownership" },
];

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

// A sideways drag at least this long (px), and mostly sideways, turns the page.
const SWIPE_DISTANCE = 50;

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

// One card and the gaps between cards, in Figma pixels (402px wide frame).
const CARD = { width: 186.535, height: 204.098, gapX: 8.32, gapY: 17.82 };

type GridFit = { columns: number; rows: number; cardWidth: number };

// A phone held sideways, where the page scrolls instead of fitting the screen
// (the same condition as in globals.css). There the grid shows two rows a
// page rather than however many fit the short height.
const SIDEWAYS_PHONE = "(orientation: landscape) and (max-height: 500px)";
const SIDEWAYS_ROWS = 2;

/**
 * How many cards fit without scrolling. Phones always get two columns,
 * shrinking the cards if the screen is narrower than the design; wider screens
 * get more columns at full size. Rows are whatever fits the height, and the
 * rest go on later pages.
 */
function fitGrid(width: number, height: number): GridFit {
  const columns = Math.max(2, Math.floor((width + CARD.gapX) / (CARD.width + CARD.gapX)));
  const cardWidth = Math.min(CARD.width, (width - CARD.gapX * (columns - 1)) / columns);
  const scale = cardWidth / CARD.width;
  // A pixel of slack, so a screen exactly the design's size still fits 3 rows.
  const rows = Math.max(1, Math.floor((height + 1 + CARD.gapY * scale) / ((CARD.height + CARD.gapY) * scale)));
  return { columns, rows, cardWidth };
}

type Selection = { id: string; confirmingDelete: boolean };

type InventoryViewProps =
  /** The Inventory page: picking a card offers Use or Delete. */
  | { mode: "browse" }
  /** Choosing a plant for a garden tile: picking a card chooses it straight away. */
  | { mode: "pick"; onPick: (plant: InventoryPlant) => void; onCancel: () => void };

export function InventoryView(props: InventoryViewProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const plants = useInventory();
  const areaRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLDivElement>(null);

  const [sort, setSort] = useState<SortKey>("latest");
  const [filter, setFilter] = useState<FilterKey>("all");
  const swipeRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [grid, setGrid] = useState<GridFit>({ columns: 2, rows: 3, cardWidth: CARD.width });

  const sorted = useMemo(() => sortPlants(plants.filter((plant) => matchesFilter(plant, filter)), sort), [plants, sort, filter]);

  const perPage = grid.columns * grid.rows;
  const pageCount = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(currentPage * perPage, (currentPage + 1) * perPage);
  const selected = selection && visible.some((plant) => plant.id === selection.id) ? selection : null;
  // No plants at all, versus plants that the filter hides.
  const isEmpty = hydrated && plants.length === 0;
  const noMatches = hydrated && !isEmpty && sorted.length === 0;

  const onCancel = props.mode === "pick" ? props.onCancel : null;

  // Coming back starts on the first page with nothing selected and the menu
  // shut. Only the sort the player chose is kept.
  useResetOnLeave(() => {
    setSelection(null);
    setMenuOpen(false);
    setPage(0);
  });

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const observer = new ResizeObserver(([entry]) => {
      const fit = fitGrid(entry.contentRect.width, entry.contentRect.height);
      const next = window.matchMedia(SIDEWAYS_PHONE).matches ? { ...fit, rows: SIDEWAYS_ROWS } : fit;
      setGrid((current) =>
        current.columns === next.columns && current.rows === next.rows && current.cardWidth === next.cardWidth ? current : next,
      );
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  // Escape backs out one step: the menu, then the selection, then the picker.
  useEffect(() => {
    if (!menuOpen && !selected && !onCancel) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (menuOpen) setMenuOpen(false);
      else if (selected) setSelection(null);
      else onCancel?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen, selected, onCancel]);

  useEffect(() => {
    if (!menuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [menuOpen]);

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

  // Swiping left or right across the cards turns the page. A swipe never also
  // counts as tapping the card it started on.
  function handleSwipeStart(event: React.PointerEvent) {
    // Each new touch starts fresh, so a swipe that ended without a click can
    // never swallow a later tap.
    swipedRef.current = false;
    swipeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function handleSwipeEnd(event: React.PointerEvent) {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swipedRef.current = true;
    goToPage(currentPage + (dx < 0 ? 1 : -1));
  }

  function swallowSwipeClick(event: React.MouseEvent) {
    if (!swipedRef.current) return;
    swipedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function goToPage(next: number) {
    setPage(Math.min(Math.max(next, 0), pageCount - 1));
    setSelection(null);
  }

  function choose(plant: InventoryPlant) {
    if (props.mode === "pick") {
      props.onPick(plant);
      return;
    }
    setSelection((current) => (current?.id === plant.id ? null : { id: plant.id, confirmingDelete: false }));
  }

  function use(plant: InventoryPlant) {
    pendingPlant.set(plant.id);
    router.push("/");
  }

  function remove(plant: InventoryPlant) {
    deletePlant(plant.id);
    setSelection(null);
  }

  const sortLabel = SORTS.find((option) => option.key === sort)?.label;
  const filterLabel = filter === "all" ? null : FILTERS.find((option) => option.key === filter)?.label;

  return (
    <div className={props.mode === "pick" ? "inventory is-picking" : "inventory"}>
      <div className="inventory-toolbar">
        {hydrated && !isEmpty ? (
          <div className="inventory-filter" ref={filterRef}>
            <button aria-expanded={menuOpen} className="inventory-filter-button" onClick={() => setMenuOpen(!menuOpen)} type="button">
              <span className="inventory-filter-icon">
                <Image alt="" height={13.6} src="/figma/inventory/filter.svg" width={14.9334} />
              </span>
              Showing: {sortLabel}
              {filterLabel ? ` · ${filterLabel}` : null}
            </button>
            {/* Plain buttons in two groups (tab between them), each marking the
                one in use as pressed. */}
            {menuOpen ? (
              <div className="inventory-menu">
                <div aria-label="Sort by" className="inventory-menu-group" role="group">
                  <span aria-hidden className="inventory-menu-heading">
                    Sort
                  </span>
                  {SORTS.map((option) => (
                    <button
                      aria-pressed={option.key === sort}
                      className="inventory-menu-item"
                      key={option.key}
                      onClick={() => chooseSort(option.key)}
                      type="button"
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <div aria-label="Show" className="inventory-menu-group" role="group">
                  <span aria-hidden className="inventory-menu-heading">
                    Show
                  </span>
                  {FILTERS.map((option) => (
                    <button
                      aria-pressed={option.key === filter}
                      className="inventory-menu-item"
                      key={option.key}
                      onClick={() => chooseFilter(option.key)}
                      type="button"
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {/* Every page's back goes home, since there is no home button. Over
            the garden, that just closes the picker. */}
        {onCancel ? (
          <button className="inventory-back" onClick={onCancel} type="button">
            back
          </button>
        ) : (
          <Link className="inventory-back" href="/">
            back
          </Link>
        )}
      </div>

      <div
        className="inventory-area"
        onClickCapture={swallowSwipeClick}
        onPointerCancel={() => (swipeRef.current = null)}
        onPointerDown={handleSwipeStart}
        onPointerUp={handleSwipeEnd}
        ref={areaRef}
      >
        {hydrated && !isEmpty ? (
          <ul
            className="inventory-grid"
            style={{ "--card-width": `${grid.cardWidth}px`, gridTemplateColumns: `repeat(${grid.columns}, var(--card-width))` } as React.CSSProperties}
          >
            {visible.map((plant, index) => {
              const isSelected = selected?.id === plant.id;
              // Actions go beside the card, on the left for the last column.
              const actionsOnLeft = index % grid.columns === grid.columns - 1;
              return (
                <li className={isSelected ? "inventory-cell is-selected" : "inventory-cell"} key={plant.id}>
                  <button aria-pressed={props.mode === "browse" ? isSelected : undefined} className="inventory-card-button" onClick={() => choose(plant)} type="button">
                    <PlantCard plant={plant} />
                  </button>
                  {isSelected ? (
                    <div className={actionsOnLeft ? "inventory-actions is-left" : "inventory-actions"}>
                      {selected.confirmingDelete ? (
                        <>
                          <button className="inventory-action inventory-delete" onClick={() => remove(plant)} type="button">
                            Delete
                          </button>
                          {/* Focus lands on the safe choice. */}
                          <button autoFocus className="inventory-action inventory-keep" onClick={() => setSelection({ id: plant.id, confirmingDelete: false })} type="button">
                            Keep
                          </button>
                        </>
                      ) : (
                        <>
                          <button autoFocus className="inventory-action inventory-use" onClick={() => use(plant)} type="button">
                            Use
                          </button>
                          <button
                            aria-label={`Delete “${plant.name}”`}
                            className="inventory-action inventory-trash"
                            onClick={() => setSelection({ id: plant.id, confirmingDelete: true })}
                            type="button"
                          >
                            <Image alt="" className="inventory-trash-box" height={68} src="/figma/inventory/trash-box.svg" width={47} />
                            <Image alt="" className="inventory-trash-icon" height={22.8333} src="/figma/inventory/trash.svg" width={20.75} />
                          </button>
                        </>
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {/* Always laid out, so the grid does not jump when a second page appears. */}
      <nav aria-hidden={pageCount <= 1} aria-label="Inventory pages" className={pageCount > 1 ? "inventory-pager" : "inventory-pager is-hidden"}>
        <button aria-label="Previous page" className="inventory-page-button" disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)} type="button">
          <Image alt="" height={39.21} src="/figma/inventory/go-left.svg" width={54.3416} />
        </button>
        <span aria-live="polite" className="inventory-dots">
          <span className="sr-only">
            Page {currentPage + 1} of {pageCount}
          </span>
          {pageCount <= 8
            ? Array.from({ length: pageCount }, (_, index) => (
                <span aria-hidden className={index === currentPage ? "inventory-dot is-current" : "inventory-dot"} key={index} />
              ))
            : (
                <span aria-hidden className="inventory-page-count">
                  {currentPage + 1} / {pageCount}
                </span>
              )}
        </span>
        <button aria-label="Next page" className="inventory-page-button" disabled={currentPage >= pageCount - 1} onClick={() => goToPage(currentPage + 1)} type="button">
          <Image alt="" height={39.21} src="/figma/inventory/go-right.svg" width={54.3416} />
        </button>
      </nav>

      {isEmpty ? (
        <div className="inventory-empty">
          <p>Nothing here</p>
          <Link href="/plant-new">
            Start planting
          </Link>
        </div>
      ) : null}
      {noMatches ? (
        <div className="inventory-empty">
          <p>{filter === "bought" ? "No bought plants yet" : "No originals yet"}</p>
        </div>
      ) : null}

      {/* Blurs everything but the selected card; tapping it cancels. */}
      {selected ? <div aria-hidden className="inventory-veil" onClick={() => setSelection(null)} /> : null}
    </div>
  );
}
