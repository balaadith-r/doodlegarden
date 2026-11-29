"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { plantImageUrl, type InventoryPlant } from "../_inventory/inventory";
import { inkFraming } from "../_inventory/plant-card";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { formatShare, rarityEngine, rarityShares } from "./engine";
import { pendingReveal } from "./pending-reveal";
import { RARITY_LABELS } from "./rarity";
import { RarityWheel, type SpinRequest } from "./rarity-wheel";

// The drawing's frame in the Figma design.
const PLANT_FRAME = { width: 136, height: 120 };

type Phase = "ready" | "spinning" | "landed";

/**
 * Plant New's second step, after Create: the new plant's rarity is revealed
 * on the odds wheel. The rarity was decided at Create; this only shows it.
 * Proceed is the only way to finish it, and takes the player home. Leaving
 * any other way keeps it waiting here.
 */
export function RarityReveal({ plant }: { plant: InventoryPlant }) {
  const router = useRouter();
  const rollRef = useRef<HTMLButtonElement>(null);
  const proceedingRef = useRef(false);
  const [phase, setPhase] = useState<Phase>("ready");
  const [spin, setSpin] = useState<SpinRequest | null>(null);
  const [showOdds, setShowOdds] = useState(false);
  const odds = rarityEngine.odds;
  const shares = useMemo(() => rarityShares(odds), [odds]);

  // Create's button is gone, so keyboard focus moves on to ROLL.
  useLayoutEffect(() => {
    rollRef.current?.focus();
  }, []);

  // The reveal is only cleared once the garden has taken over the screen, so
  // the drawing page doesn't flash back up on the way out.
  useResetOnLeave(() => {
    if (proceedingRef.current) pendingReveal.set(null);
  });

  function roll() {
    if (phase !== "ready") return;
    setShowOdds(false);
    setPhase("spinning");
    setSpin({ speed: "roll", id: 1 });
  }

  function skip() {
    if (phase === "landed" || spin?.speed === "skip") return;
    setShowOdds(false);
    setPhase("spinning");
    setSpin({ speed: "skip", id: (spin?.id ?? 0) + 1 });
  }

  function proceed() {
    proceedingRef.current = true;
    router.push("/");
  }

  return (
    <section aria-labelledby="reveal-title" className="reveal">
      <div className="reveal-layout">
        <span className="reveal-plant">
          {/* A data URL of the player's own drawing; nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={plant.name} className="reveal-plant-art" draggable={false} src={plantImageUrl(plant)} style={inkFraming(plant.bounds, PLANT_FRAME)} />
        </span>
        <h1 className="reveal-title" id="reveal-title">
          plant rarity finder:
        </h1>

        <RarityWheel odds={odds} onStop={() => setPhase("landed")} result={plant.rarity} spin={spin} />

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

        {phase === "landed" ? null : (
          <button className="reveal-button reveal-skip" onClick={skip} type="button">
            skip
          </button>
        )}

        {phase === "landed" ? null : (
          <button className="reveal-button reveal-roll" disabled={phase === "spinning"} onClick={roll} ref={rollRef} type="button">
            ROLL
          </button>
        )}
        <p aria-live="polite" className="reveal-result">
          {phase === "landed" ? (
            <>
              You got: <span className={`rarity-mark rarity-${plant.rarity}`}>{RARITY_LABELS[plant.rarity]}</span>
            </>
          ) : null}
        </p>

        <button className="reveal-button reveal-proceed" disabled={phase !== "landed"} onClick={proceed} type="button">
          Proceed
        </button>
      </div>
    </section>
  );
}
