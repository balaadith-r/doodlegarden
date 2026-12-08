"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { gardenHref, visiting } from "../_garden/visit";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * Pieces shared by the pages that show plants as a grid of cards (Inventory
 * and Nursery): fitting the grid to the screen, swiping between pages, the
 * pager under the grid, and the sort and filter menu.
 */

// One card and the gaps between cards, in Figma pixels (402px wide frame).
// The row gap is a little more than the column gap (it was 17.82 in Figma),
// so more rows fit on short screens. Keep in step with .inventory-grid's row-gap.
export const CARD = { width: 186.535, height: 204.098, gapX: 8.32, gapY: 10 };

/**
 * `edge` is how far the cards' drawing frames sit in from the sides of the
 * page, so the toolbar can line its outer buttons up with them on any screen.
 * `slack` is the empty height left under a full page of cards, so the page
 * dots can sit halfway between the cards and the bottom of the screen.
 */
export type GridFit = { columns: number; rows: number; cardWidth: number; edge: number; slack: number };

// The cards' area padding (.inventory-area), and a card's border and its
// padding around the drawing frame, in Figma pixels (.plant-card).
const AREA_PADDING = 9.3;
const CARD_BORDER = 2;
const FRAME_INSET = 3.27;

// A phone held sideways, where the page scrolls instead of fitting the screen
// (the same condition as in globals.css). There the grid shows two rows a
// page rather than however many fit the short height.
const SIDEWAYS_PHONE = "(orientation: landscape) and (max-height: 500px)";
const SIDEWAYS_ROWS = 2;

// The most phone cards shrink (a share of their full width) to fit 3 rows.
// A page can allow more: the Nursery's tab row leaves its cards less height.
const PHONE_SHRINK = 0.12;

// A sideways drag at least this long (px), and mostly sideways, turns the page.
const SWIPE_DISTANCE = 50;

/**
 * How many cards fit without scrolling. Phones always get two columns,
 * shrinking the cards if the screen is narrower than the design; wider screens
 * get more columns at full size. Rows are whatever fits the height, and the
 * rest go on later pages.
 */
function fitGrid(width: number, height: number, maxShrink: number): GridFit {
  const columns = Math.max(2, Math.floor((width + CARD.gapX) / (CARD.width + CARD.gapX)));
  let cardWidth = Math.min(CARD.width, (width - CARD.gapX * (columns - 1)) / columns);
  // Phones (two columns): if 3 rows don't quite fit the height, shrink the
  // cards a little so they do, but never by more than maxShrink; a much
  // shorter screen keeps full-width cards and shows fewer rows.
  if (columns === 2) {
    const fitsThreeRows = ((height + 1) / (3 * CARD.height + 2 * CARD.gapY)) * CARD.width;
    if (fitsThreeRows < cardWidth && fitsThreeRows >= cardWidth * (1 - maxShrink)) cardWidth = fitsThreeRows;
  }
  const scale = cardWidth / CARD.width;
  // A pixel of slack, so a screen exactly the design's size still fits 3 rows.
  const rows = Math.max(1, Math.floor((height + 1 + CARD.gapY * scale) / ((CARD.height + CARD.gapY) * scale)));
  // The grid is centred in the area; the column gap is a share of the card width (see .inventory-grid).
  const gridWidth = columns * cardWidth + (columns - 1) * cardWidth * 0.0446;
  const edge = AREA_PADDING + Math.max(0, (width - gridWidth) / 2) + CARD_BORDER + FRAME_INSET * scale;
  const gridHeight = rows * CARD.height * scale + (rows - 1) * CARD.gapY * scale;
  const slack = Math.max(0, height - gridHeight);
  return { columns, rows, cardWidth, edge, slack };
}

/** The grid that fits the area the cards go in, kept up to date as it resizes. */
export function useCardGrid(areaRef: RefObject<HTMLElement | null>, maxShrink = PHONE_SHRINK) {
  const [grid, setGrid] = useState<GridFit>({ columns: 2, rows: 3, cardWidth: CARD.width, edge: AREA_PADDING + CARD_BORDER + FRAME_INSET, slack: 0 });

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    function fit(width: number, height: number) {
      const fitted = fitGrid(width, height, maxShrink);
      // A sideways phone scrolls, so its dots just follow the cards (no slack to centre in).
      const next = window.matchMedia(SIDEWAYS_PHONE).matches ? { ...fitted, rows: SIDEWAYS_ROWS, slack: 0 } : fitted;
      setGrid((current) =>
        current.columns === next.columns && current.rows === next.rows && current.cardWidth === next.cardWidth && current.edge === next.edge && current.slack === next.slack
          ? current
          : next,
      );
    }
    const observer = new ResizeObserver(([entry]) => fit(entry.contentRect.width, entry.contentRect.height));
    observer.observe(area);
    return () => observer.disconnect();
  }, [areaRef, maxShrink]);

  return grid;
}

/** For the page: lines the toolbar's outer buttons up with the cards' drawing frames, and places the page dots. */
export function edgeStyle(grid: GridFit) {
  return { "--frame-edge": `${grid.edge}px`, "--grid-slack": `${grid.slack}px` } as React.CSSProperties;
}

/** The grid's own style: the card width and one column per card. */
export function gridStyle(grid: GridFit) {
  return { "--card-width": `${grid.cardWidth}px`, gridTemplateColumns: `repeat(${grid.columns}, var(--card-width))` } as React.CSSProperties;
}

/**
 * Swiping left or right across the cards turns the page (`turn` gets +1 for
 * the next page, -1 for the previous). A swipe never also counts as tapping
 * the card it started on. Spread the result onto the cards' area.
 */
export function useSwipePages(turn: (step: 1 | -1) => void) {
  const swipeRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const swipedRef = useRef(false);

  return {
    onPointerDown(event: React.PointerEvent) {
      // Each new touch starts fresh, so a swipe that ended without a click can
      // never swallow a later tap.
      swipedRef.current = false;
      swipeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    },
    onPointerUp(event: React.PointerEvent) {
      const start = swipeRef.current;
      swipeRef.current = null;
      if (!start || start.pointerId !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      swipedRef.current = true;
      turn(dx < 0 ? 1 : -1);
    },
    onPointerCancel() {
      swipeRef.current = null;
    },
    onClickCapture(event: React.MouseEvent) {
      if (!swipedRef.current) return;
      swipedRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** The arrows and dots under the grid. Always laid out, so the grid does not jump when a second page appears. */
export function Pager({ label, onPage, page, pageCount }: { label: string; onPage: (page: number) => void; page: number; pageCount: number }) {
  return (
    <nav aria-hidden={pageCount <= 1} aria-label={label} className={pageCount > 1 ? "inventory-pager" : "inventory-pager is-hidden"}>
      <button aria-label="Previous page" className="inventory-page-button" disabled={page === 0} onClick={() => onPage(page - 1)} type="button">
        <Image alt="" height={39.21} src="/figma/inventory/go-left.svg" width={54.3416} />
      </button>
      <span aria-live="polite" className="inventory-dots">
        <span className="sr-only">
          Page {page + 1} of {pageCount}
        </span>
        {pageCount <= 8
          ? Array.from({ length: pageCount }, (_, index) => (
              <span aria-hidden className={index === page ? "inventory-dot is-current" : "inventory-dot"} key={index} />
            ))
          : (
              <span aria-hidden className="inventory-page-count">
                {page + 1} / {pageCount}
              </span>
            )}
      </span>
      <button aria-label="Next page" className="inventory-page-button" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)} type="button">
        <Image alt="" height={39.21} src="/figma/inventory/go-right.svg" width={54.3416} />
      </button>
    </nav>
  );
}

/** A copy of `set` with `id` added, or taken out if it was there. */
export function toggled(set: ReadonlySet<string>, id: string) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/**
 * The artist's name on a picked card (Use in the Inventory, Add Plant in the
 * Nursery): tapping it visits their garden. Your own plants show your name
 * greyed out, since that's your garden already.
 */
export function ArtistButton({ artist, ownName, disabled = false }: { artist: string | null; ownName: string; disabled?: boolean }) {
  const router = useRouter();
  const name = artist ?? ownName;
  const canVisit = artist !== null && artist !== "" && !disabled;
  return (
    <button
      aria-label={canVisit ? `Visit ${artist}'s garden` : undefined}
      className="card-action card-action-artist"
      disabled={!canVisit}
      onClick={() => router.push(gardenHref(name))}
      type="button"
    >
      <span>{name}</span>
    </button>
  );
}

/**
 * While visiting someone's garden, a boxed arrow at the right of the toolbar
 * back to that garden. Otherwise nothing: the nav logo is the way home.
 */
export function VisitBackButton() {
  const name = visiting.useValue();
  if (!name) return null;
  return (
    <Link aria-label="Back to the garden you're visiting" className="icon-button" href={gardenHref(name)}>
      <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
    </Link>
  );
}

// A search waits this long after the last key before it runs, so typing a
// word searches once rather than once a letter.
export const SEARCH_DELAY_MS = 300;

/**
 * The search box from the Figma Nursery toolbar. The page holds the text and
 * runs the search (after SEARCH_DELAY_MS, or straight away on Enter, which
 * also puts the phone keyboard away). `count`, when given, shows at the right
 * end: how many plants the page is showing (TODO 61).
 */
export function SearchBox({ count, disabled, label, onChange, onSubmit, value }: { count?: number; disabled: boolean; label: string; onChange: (text: string) => void; onSubmit: () => void; value: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <label className={disabled ? "search-box is-disabled" : "search-box"}>
      <Image alt="" className="search-box-icon" height={17} src="/figma/nursery/search.svg" width={17} />
      <input
        aria-label={label}
        autoComplete="off"
        disabled={disabled}
        enterKeyHint="search"
        maxLength={30}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          onSubmit();
          inputRef.current?.blur();
        }}
        placeholder="Search..."
        ref={inputRef}
        spellCheck={false}
        type="search"
        value={value}
      />
      {/* How many plants it's showing: all of them until you search or filter. */}
      {count === undefined ? null : (
        <span aria-live="polite" className="search-box-count">
          <span className="sr-only">Showing </span>
          {count}
          <span className="sr-only"> plants</span>
        </span>
      )}
    </label>
  );
}

/** The filter button's face: the boxed funnel, with a dot when the sort or filter isn't the default. */
export function FilterFace({ changed }: { changed: boolean }) {
  return (
    <>
      <FilterIcon />
      {changed ? <span aria-hidden className="filter-dot" /> : null}
    </>
  );
}

/** The boxed funnel icon from the Figma toolbar. */
export function FilterIcon() {
  return (
    <span className="inventory-filter-icon">
      <Image alt="" height={13.6} src="/figma/inventory/filter.svg" width={14.9334} />
    </span>
  );
}

export type MenuGroup = {
  label: string;
  options: readonly { key: string; label: string }[];
  value: string;
  onChoose: (key: string) => void;
};

/**
 * The filter button and the menu it opens: plain buttons in groups (tab
 * between them), each marking the one in use as pressed. Tapping anywhere
 * else closes it; Escape is left to the page, which knows what else is open.
 */
export function FilterMenu(props: {
  button: ReactNode;
  buttonClassName: string;
  disabled?: boolean;
  groups: readonly MenuGroup[];
  label?: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const { button, buttonClassName, disabled, groups, label, onOpenChange, open } = props;
  const filterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: PointerEvent) {
      if (!filterRef.current?.contains(event.target as Node)) onOpenChange(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, onOpenChange]);

  return (
    <div className="inventory-filter" ref={filterRef}>
      <button aria-expanded={open} aria-label={label} className={buttonClassName} disabled={disabled} onClick={() => onOpenChange(!open)} type="button">
        {button}
      </button>
      {open && !disabled ? (
        <div className="inventory-menu">
          {groups.map((group) => (
            <div aria-label={group.label} className="inventory-menu-group" key={group.label} role="group">
              <span aria-hidden className="inventory-menu-heading">
                {group.label}
              </span>
              {group.options.map((option) => (
                <button
                  aria-pressed={option.key === group.value}
                  className="inventory-menu-item"
                  key={option.key}
                  onClick={() => group.onChoose(option.key)}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
