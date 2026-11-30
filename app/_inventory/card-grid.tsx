"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/**
 * Pieces shared by the pages that show plants as a grid of cards (Inventory
 * and Nursery): fitting the grid to the screen, swiping between pages, the
 * pager under the grid, and the sort and filter menu.
 */

// One card and the gaps between cards, in Figma pixels (402px wide frame).
export const CARD = { width: 186.535, height: 204.098, gapX: 8.32, gapY: 17.82 };

export type GridFit = { columns: number; rows: number; cardWidth: number };

// A phone held sideways, where the page scrolls instead of fitting the screen
// (the same condition as in globals.css). There the grid shows two rows a
// page rather than however many fit the short height.
const SIDEWAYS_PHONE = "(orientation: landscape) and (max-height: 500px)";
const SIDEWAYS_ROWS = 2;

// A sideways drag at least this long (px), and mostly sideways, turns the page.
const SWIPE_DISTANCE = 50;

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

/** The grid that fits the area the cards go in, kept up to date as it resizes. */
export function useCardGrid(areaRef: RefObject<HTMLElement | null>) {
  const [grid, setGrid] = useState<GridFit>({ columns: 2, rows: 3, cardWidth: CARD.width });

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
  }, [areaRef]);

  return grid;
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

/** The boxed house at the right of a toolbar: the way home to the garden, since the nav has no garden link. */
export function HomeButton() {
  return (
    <Link aria-label="Home to your garden" className="icon-button" href="/">
      <Image alt="" height={20} src="/figma/home.svg" width={19} />
    </Link>
  );
}

// A search waits this long after the last key before it runs, so typing a
// word searches once rather than once a letter.
export const SEARCH_DELAY_MS = 300;

/**
 * The search box from the Figma Nursery toolbar. The page holds the text and
 * runs the search (after SEARCH_DELAY_MS, or straight away on Enter, which
 * also puts the phone keyboard away).
 */
export function SearchBox({ disabled, label, onChange, onSubmit, value }: { disabled: boolean; label: string; onChange: (text: string) => void; onSubmit: () => void; value: string }) {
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
