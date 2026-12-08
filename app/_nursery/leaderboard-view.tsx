"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useAccount } from "../_account/account";
import { gardenHref } from "../_garden/visit";
import { VisitBackButton } from "../_inventory/card-grid";
import { LoadingNote } from "../_components/loading-note";
import { BOARD_GROUPS, BOARDS, useBoard, type Board } from "./leaderboard";
import { NurseryTabs } from "./nursery-tabs";

// Load the next rows once the list is scrolled this close (px) to its end.
const LOAD_AHEAD = 300;

/** A header word's width (px), kept up to date as fonts load or the word changes. */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.getBoundingClientRect().width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The (i) by a score: the wheel's ring, turning into an X while its note is open. */
function InfoButton({ label, open, onToggle }: { label: string; open: boolean; onToggle: () => void }) {
  return (
    <button aria-expanded={open} aria-label={open ? `Close: ${label}` : label} className="board-info" onClick={onToggle} type="button">
      <Image alt="" className="reveal-info-ring" height={18.8731} src="/figma/reveal/info.svg" width={18.2144} />
      <span aria-hidden className={open ? "board-info-x" : "board-info-i"}>
        {open ? "X" : "i"}
      </span>
    </button>
  );
}

/**
 * The Nursery's Leaderboards tab: pick a board, see everyone ranked on it.
 * Only the rows between the two lines scroll; your own row is filled in ink
 * in the list and also pinned under it. Tapping a name visits that garden.
 */
export function LeaderboardView() {
  const account = useAccount();
  const [board, setBoard] = useState<Board>("rarest");
  const [menuOpen, setMenuOpen] = useState(false);
  // Which note is open: the last column's, or the one by your own 0.
  const [info, setInfo] = useState<"column" | "me" | null>(null);
  const state = useBoard(board);
  const chosen = BOARDS.find((option) => option.key === board) ?? BOARDS[0];
  const pickerRef = useRef<HTMLDivElement>(null);
  const rankHeadRef = useRef<HTMLSpanElement>(null);
  const scoreHeadRef = useRef<HTMLSpanElement>(null);
  const rankHead = useWidth(rankHeadRef);
  const scoreHead = useWidth(scoreHeadRef);

  // Tapping anywhere else closes the menu or the note (tapping the note closes it too).
  useEffect(() => {
    if (!menuOpen && !info) return;
    function close(event: PointerEvent) {
      const target = event.target as Element;
      if (menuOpen && !pickerRef.current?.contains(target)) setMenuOpen(false);
      if (info && !target.closest(".board-info")) setInfo(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      setInfo(null);
    }
    document.addEventListener("pointerdown", close);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [menuOpen, info]);

  function choose(key: Board) {
    setBoard(key);
    setMenuOpen(false);
    setInfo(null);
  }

  // The rank and score columns are as wide as their longest number or their header word, taken from the User column.
  const widest = (numbers: number[]) => Math.max(1, ...numbers.map((value) => String(value).length));
  const columns = {
    "--rank-digits": widest([...state.rows.map((row) => row.place), state.me?.place ?? 0]),
    "--score-digits": widest([...state.rows.map((row) => row.score), state.me?.score ?? 0]),
    "--rank-head": `${rankHead}px`,
    "--score-head": `${scoreHead}px`,
  } as CSSProperties;

  const myName = account?.username;
  const me = state.me;
  const unranked = account && me && me.place === null;

  return (
    <div className="inventory nursery-boards">
      <NurseryTabs current="Leaderboards" />
      <div className="board-bar">
        <div className="board-picker" ref={pickerRef}>
          <button aria-expanded={menuOpen} aria-haspopup="true" className="board-picker-button" onClick={() => setMenuOpen(!menuOpen)} type="button">
            <span>{chosen.label}</span>
            <Image alt="" className="board-picker-arrow" height={7.7} src="/figma/nursery/down-arrow.svg" width={9} />
          </button>
          {menuOpen ? (
            <div className="inventory-menu board-menu">
              {BOARD_GROUPS.map((group) => (
                <div aria-label={group.label} className="inventory-menu-group" key={group.label} role="group">
                  <span aria-hidden className="inventory-menu-heading">
                    {group.label}
                  </span>
                  {group.boards.map((option) => (
                    <button aria-pressed={option.key === board} className="inventory-menu-item" key={option.key} onClick={() => choose(option.key)} type="button">
                      {option.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <VisitBackButton />
      </div>

      <div className="board-table" style={columns}>
        <div className="board-row board-head">
          <span className="board-place">
            <span className="board-head-word" ref={rankHeadRef}>
              Rank
            </span>
          </span>
          <span>User</span>
          <span className="board-score">
            <span className="board-head-word" ref={scoreHeadRef}>
              {chosen.column}
            </span>
            <InfoButton label={`How ${chosen.column} works`} onToggle={() => setInfo(info === "column" ? null : "column")} open={info === "column"} />
          </span>
          {info === "column" ? (
            <button className="board-note" onClick={() => setInfo(null)} type="button">
              {chosen.info}
            </button>
          ) : null}
        </div>

        {!state.loaded ? (
          <LoadingNote text="Loading the leaderboard..." />
        ) : state.failed ? (
          <p className="board-empty">Couldn&apos;t load, try again</p>
        ) : state.total === 0 ? (
          <p className="board-empty">No one ranked yet</p>
        ) : null}
        <ol
          aria-label={chosen.label}
          className="board-list"
          onScroll={(event) => {
            const list = event.currentTarget;
            if (list.scrollTop + list.clientHeight > list.scrollHeight - LOAD_AHEAD) state.more();
          }}
        >
          {state.rows.map((row) => (
            <li className={row.me ? "board-row is-me" : "board-row"} key={row.place}>
              <span className="board-place">#{row.place}</span>
              <span className="board-name">
                <Link href={row.me ? "/" : gardenHref(row.username)}>{row.username}</Link>
              </span>
              <span className="board-score">{row.score}</span>
            </li>
          ))}
        </ol>

        {/* You, always: your place wherever it is. A guest isn't ranked: #?, You, ?. */}
        <div className="board-row board-you">
          <span className="board-place">{account && me?.place ? `#${me.place}` : "#?"}</span>
          <span className="board-name">{myName ?? "You"}</span>
          <span className="board-score">
            {account ? (me?.score ?? "") : "?"}
            {unranked ? <InfoButton label="How to get ranked" onToggle={() => setInfo(info === "me" ? null : "me")} open={info === "me"} /> : null}
          </span>
          {info === "me" ? (
            <button className="board-note board-note-up" onClick={() => setInfo(null)} type="button">
              Get a score above 0 to be ranked.
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
