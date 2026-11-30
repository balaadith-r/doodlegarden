"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ADMIN_TOOLS, revealLock } from "../_admin/admin";
import { RevealAdminBar } from "../_admin/reveal-admin-bar";
import { applyAdminRarity, plantImageUrl, type InventoryPlant } from "../_inventory/inventory";
import { inkFraming } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { formatShare, rarityEngine, rarityShares } from "./engine";
import { pendingReveal } from "./pending-reveal";
import { RARITY_LABELS, type Rarity } from "./rarity";
import { RarityWheel, type LandingSpot, type SpinRequest } from "./rarity-wheel";

// The drawing's frame in the Figma design.
const PLANT_FRAME = { width: 136, height: 120 };

/**
 * The landing celebration. Tweak these and test what feels right.
 *
 * - confettiMs: how long the confetti lasts, from the pop to fully faded.
 * - confettiPieces: how many bits of confetti burst out.
 * - confettiReach: how far past the SPIN circle's rim they fly, at most, in
 *   Figma pixels.
 */
export const CELEBRATION = {
  confettiMs: 1600, 
  confettiPieces: 60, 
  confettiReach: 110, 
};

/**
 * - ready: the wheel, waiting for SPIN.
 * - spinning: the pointer is going round.
 * - landed: the wheel stays, showing where it stopped; You got sits in the
 *   SPIN circle and confetti bursts from its rim.
 */
type Phase = "ready" | "spinning" | "landed";

// The SPIN circle's radius in Figma pixels (it is 160 wide); confetti starts on it.
const SPIN_RADIUS = 78;

type ConfettiPiece = { id: number; style: CSSProperties };

/**
 * Bits of confetti, each with its own direction, distance, size and spin.
 * Each starts on the SPIN circle's rim and flies outwards from there.
 */
function burstConfetti(): ConfettiPiece[] {
  return Array.from({ length: CELEBRATION.confettiPieces }, (_, id) => {
    const angle = Math.random() * Math.PI * 2;
    const reach = SPIN_RADIUS + CELEBRATION.confettiReach * (0.35 + Math.random() * 0.65);
    const strip = Math.random() < 0.6;
    const vars = {
      "--sx": `calc(${(Math.cos(angle) * SPIN_RADIUS).toFixed(1)} * var(--u))`,
      "--sy": `calc(${(Math.sin(angle) * SPIN_RADIUS).toFixed(1)} * var(--u))`,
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
 *
 * In admin mode the wheel can be re-rolled: each re-roll starts a fresh round
 * (a new RevealRound), landing on whatever the admin bar chose.
 */
export function RarityReveal({ plant }: { plant: InventoryPlant }) {
  const [round, setRound] = useState<{ id: number; result: Rarity; spot: LandingSpot }>({ id: 0, result: plant.rarity, spot: "random" });

  return (
    <section aria-labelledby="reveal-title" className="reveal">
      <RevealRound key={round.id} plant={plant} result={round.result} spot={round.spot} />
      {ADMIN_TOOLS ? (
        <RevealAdminBar onReroll={(result, spot) => setRound((current) => ({ id: current.id + 1, result, spot }))} plant={plant} />
      ) : null}
    </section>
  );
}

/** One spin of the wheel, from SPIN to You got. */
function RevealRound({ plant, result, spot }: { plant: InventoryPlant; result: Rarity; spot: LandingSpot }) {
  const router = useRouter();
  const spinRef = useRef<HTMLButtonElement>(null);
  const proceedRef = useRef<HTMLButtonElement>(null);
  const proceedingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const [phase, setPhase] = useState<Phase>("ready");
  const [spin, setSpin] = useState<SpinRequest | null>(null);
  const [pressed, setPressed] = useState(false);
  const [confetti, setConfetti] = useState<ConfettiPiece[] | null>(null);
  const [showOdds, setShowOdds] = useState(false);
  const odds = rarityEngine.odds;
  const shares = useMemo(() => rarityShares(odds), [odds]);
  const landed = phase === "landed";

  // Create's button is gone, so keyboard focus moves on to SPIN.
  useLayoutEffect(() => {
    spinRef.current?.focus();
  }, []);

  // Once it lands, SPIN can't be pressed any more, so keyboard focus moves on
  // to Proceed instead of being lost.
  useEffect(() => {
    if (landed) proceedRef.current?.focus();
  }, [landed]);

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
    // Admin: whatever the wheel lands on becomes this plant's rarity (a no-op
    // for players). Saved only once the pointer has stopped, so the plant
    // always ends up with exactly what was shown.
    if (ADMIN_TOOLS) applyAdminRarity(plant.id, result);
    setPhase("landed");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setConfetti(burstConfetti());
    timersRef.current.push(window.setTimeout(() => setConfetti(null), CELEBRATION.confettiMs + 100));
  }

  function proceed() {
    // An admin's locked reveal stays waiting on Plant New for another go.
    if (!(ADMIN_TOOLS && revealLock.get())) proceedingRef.current = true;
    router.push("/");
  }

  const timing = { "--confetti-ms": `${CELEBRATION.confettiMs}ms` } as CSSProperties;

  return (
    <div className="reveal-layout" style={timing}>
        <span className="reveal-plant">
          {/* A data URL of the player's own drawing; nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={plant.name} className="reveal-plant-art" draggable={false} src={plantImageUrl(plant)} style={inkFraming(plant.bounds, PLANT_FRAME)} />
        </span>
        {/* The site's one main heading is in the nav bar; this step's is second. */}
        <h2 className="reveal-title" id="reveal-title">
          plant rarity finder:
        </h2>

        {/* The wheel and the SPIN circle over its middle. Both stay after the
            landing, so the pointer still shows where it stopped. */}
        <RarityWheel odds={odds} onStop={land} result={result} spin={spin} spot={spot} />
        <button
          aria-label="Spin the wheel"
          className={`reveal-spin${pressed ? " is-pressed" : ""}${landed ? " is-landed" : ""}`}
          disabled={phase !== "ready"}
          onClick={startSpin}
          ref={spinRef}
          type="button"
        >
          <span aria-hidden className="reveal-spin-label">
            SPIN
          </span>
        </button>

        {/* You got, inside the SPIN circle, in place of SPIN. */}
        <div aria-live="polite" className="reveal-got-area">
          {landed ? (
            <p className="reveal-got">
              <span>You got:</span>
              <span className={`rarity-mark rarity-${result}`}>{RARITY_LABELS[result]}</span>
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

        <button className="reveal-button reveal-proceed" disabled={!landed} onClick={proceed} ref={proceedRef} type="button">
          Proceed
        </button>
    </div>
  );
}
