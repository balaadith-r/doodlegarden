"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { plantImageUrl, type InventoryPlant } from "../_inventory/inventory";
import { inkFraming } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { formatShare, rarityEngine, rarityShares } from "./engine";
import { pendingReveal } from "./pending-reveal";
import { RARITY_LABELS } from "./rarity";
import { RarityWheel, type SpinRequest } from "./rarity-wheel";

// The drawing's frame in the Figma design.
const PLANT_FRAME = { width: 136, height: 120 };

/**
 * The landing celebration. Tweak these and test what feels right.
 *
 * - expandMs: how long the SPIN circle takes to grow over the whole wheel;
 *   the moment it covers it, circle and wheel vanish together.
 * - confettiMs: how long the confetti lasts, from the pop to fully faded.
 * - confettiPieces: how many bits of confetti burst out.
 * - confettiReach: how far from the middle they fly, at most, in Figma pixels.
 */
export const CELEBRATION = {
  expandMs: 450,
  confettiMs: 1100,
  confettiPieces: 40,
  confettiReach: 190,
};

/**
 * - ready: the wheel, waiting for SPIN.
 * - spinning: the pointer is going round.
 * - celebrating: it landed; confetti, You got, and the SPIN circle growing.
 * - done: only You got is left, as in the final design.
 */
type Phase = "ready" | "spinning" | "celebrating" | "done";

type ConfettiPiece = { id: number; style: CSSProperties };

/** Bits of confetti, each with its own direction, distance, size and spin. */
function burstConfetti(): ConfettiPiece[] {
  return Array.from({ length: CELEBRATION.confettiPieces }, (_, id) => {
    const angle = Math.random() * Math.PI * 2;
    const reach = CELEBRATION.confettiReach * (0.35 + Math.random() * 0.65);
    const strip = Math.random() < 0.6;
    const vars = {
      "--dx": `calc(${(Math.cos(angle) * reach).toFixed(1)} * var(--u))`,
      "--dy": `calc(${(Math.sin(angle) * reach - 30).toFixed(1)} * var(--u))`,
      "--fall": `calc(${(40 + Math.random() * 60).toFixed(1)} * var(--u))`,
      "--spin": `${Math.round((Math.random() - 0.5) * 720)}deg`,
    };
    return {
      id,
      style: {
        ...vars,
        animationDelay: `${Math.round(Math.random() * 60)}ms`,
        borderRadius: strip ? "1px" : "50%",
        height: `calc(${strip ? 9 : 5} * var(--u))`,
        width: `calc(${strip ? 3.5 : 5} * var(--u))`,
      } as CSSProperties,
    };
  });
}

/**
 * Plant New's second step, after Create: the new plant's rarity is revealed
 * on the odds wheel. The rarity was decided at Create; this only shows it.
 * Proceed is the only way to finish it, and takes the player home. Leaving
 * any other way keeps it waiting here.
 */
export function RarityReveal({ plant }: { plant: InventoryPlant }) {
  const router = useRouter();
  const spinRef = useRef<HTMLButtonElement>(null);
  const proceedingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const [phase, setPhase] = useState<Phase>("ready");
  const [spin, setSpin] = useState<SpinRequest | null>(null);
  const [pressed, setPressed] = useState(false);
  const [confetti, setConfetti] = useState<ConfettiPiece[] | null>(null);
  const [showOdds, setShowOdds] = useState(false);
  const odds = rarityEngine.odds;
  const shares = useMemo(() => rarityShares(odds), [odds]);
  const landed = phase === "celebrating" || phase === "done";

  // Create's button is gone, so keyboard focus moves on to SPIN.
  useLayoutEffect(() => {
    spinRef.current?.focus();
  }, []);

  // The celebration's timers stop if the page goes away mid-way.
  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);

  // The reveal is only cleared once the garden has taken over the screen, so
  // the drawing page doesn't flash back up on the way out.
  useResetOnLeave(() => {
    if (proceedingRef.current) pendingReveal.set(null);
  });

  function startSpin() {
    if (phase !== "ready") return;
    setShowOdds(false);
    setPressed(true);
    setPhase("spinning");
    setSpin({ speed: "roll", id: 1 });
  }

  // Skip only skips the spinning: the pointer jumps to its spot, and the
  // celebration still plays.
  function skip() {
    if (landed || spin?.speed === "skip") return;
    setShowOdds(false);
    setPhase("spinning");
    setSpin({ speed: "skip", id: (spin?.id ?? 0) + 1 });
  }

  function land() {
    setPressed(false);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("done");
      return;
    }
    setPhase("celebrating");
    setConfetti(burstConfetti());
    timersRef.current.push(
      window.setTimeout(() => setPhase("done"), CELEBRATION.expandMs),
      window.setTimeout(() => setConfetti(null), CELEBRATION.confettiMs + 100),
    );
  }

  function proceed() {
    proceedingRef.current = true;
    router.push("/");
  }

  const timing = { "--expand-ms": `${CELEBRATION.expandMs}ms`, "--confetti-ms": `${CELEBRATION.confettiMs}ms` } as CSSProperties;

  return (
    <section aria-labelledby="reveal-title" className="reveal" style={timing}>
      <div className="reveal-layout">
        <span className="reveal-plant">
          {/* A data URL of the player's own drawing; nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={plant.name} className="reveal-plant-art" draggable={false} src={plantImageUrl(plant)} style={inkFraming(plant.bounds, PLANT_FRAME)} />
        </span>
        <h1 className="reveal-title" id="reveal-title">
          plant rarity finder:
        </h1>

        {/* The wheel and the SPIN circle over its middle. Once the circle has
            grown over the wheel, both are gone and only You got is left. */}
        {phase === "done" ? null : (
          <>
            <RarityWheel odds={odds} onStop={land} result={plant.rarity} spin={spin} />
            <button
              aria-label="Spin the wheel"
              className={`reveal-spin${pressed ? " is-pressed" : ""}${phase === "celebrating" ? " is-expanding" : ""}`}
              disabled={phase !== "ready"}
              onClick={startSpin}
              ref={spinRef}
              type="button"
            >
              <span aria-hidden className="reveal-spin-label">
                SPIN
              </span>
            </button>
          </>
        )}

        <div aria-live="polite" className="reveal-got-area">
          {landed ? (
            <p className="reveal-got">
              <span>You got:</span>
              <span className={`rarity-mark rarity-${plant.rarity}`}>{RARITY_LABELS[plant.rarity]}</span>
            </p>
          ) : null}
        </div>

        {confetti ? (
          <span aria-hidden className="reveal-confetti">
            {confetti.map((piece) => (
              <span className="reveal-confetti-piece" key={piece.id} style={piece.style} />
            ))}
          </span>
        ) : null}

        {/* While the rarity index is open, the i turns into an X that closes it. */}
        <button
          aria-expanded={showOdds}
          aria-label={showOdds ? "Close rarity odds" : "Rarity odds"}
          className="reveal-info"
          onClick={() => setShowOdds(!showOdds)}
          type="button"
        >
          <Image alt="" className="reveal-info-ring" height={18.8731} src="/figma/reveal/info.svg" width={18.2144} />
          <span aria-hidden className={showOdds ? "reveal-info-x" : "reveal-info-i"}>
            {showOdds ? "X" : "i"}
          </span>
        </button>
        {showOdds ? (
          // The rarity index opens just under the button, over the corner of
          // the wheel; tapping it closes it too.
          <button className="reveal-odds" onClick={() => setShowOdds(false)} type="button">
            <span className="reveal-odds-title">Rarity index:</span>
            <span className="reveal-odds-list">
              {shares.map(({ rarity, share }) => (
                <span className="reveal-odds-row" key={rarity}>
                  <span className={`rarity-mark rarity-${rarity}`}>{RARITY_LABELS[rarity]}</span>
                  {formatShare(share)}
                </span>
              ))}
            </span>
          </button>
        ) : null}

        {/* Nothing is left to skip once the pointer has landed. */}
        <button className="reveal-button reveal-skip" disabled={landed} onClick={skip} type="button">
          skip
        </button>

        <button className="reveal-button reveal-proceed" disabled={!landed} onClick={proceed} type="button">
          Proceed
        </button>
      </div>
    </section>
  );
}
