"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { motionReduced } from "../_lib/motion";
import { ADMIN_TOOLS, revealLock } from "../_admin/admin";
import { RevealAdminBar } from "../_admin/reveal-admin-bar";
import { applyAdminRarity, plantImageUrl, type UnrolledPlant } from "../_inventory/inventory";
import { inkFraming } from "../_inventory/plant-card";
import { burstConfetti, circleRim, type ConfettiPiece } from "../_lib/confetti";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { formatShare, rarityEngine, rarityShares } from "./engine";
import { ABYSMALS_PER_PICK, countersBefore, luckyPicks, useLuck } from "./luck";
import { pendingReveal } from "./pending-reveal";
import { RARITY_LABELS, rarityRank, type Rarity } from "./rarity";
import { RarityWheel, type LandingSpot, type SPIN_SPEEDS, type SpinRequest } from "./rarity-wheel";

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

/** Confetti bursting from the SPIN circle's rim, in Figma pixels. */
function celebrationConfetti() {
  return burstConfetti({ pieces: CELEBRATION.confettiPieces, reach: CELEBRATION.confettiReach, unit: "var(--u)", rim: circleRim(SPIN_RADIUS) });
}

type SpinSpeed = keyof typeof SPIN_SPEEDS;

/** A round of the wheel: its results once rolled (null until then), and the spin to start with, if it opens spinning. */
type Round = { id: number; results: Rarity[] | null; spot: LandingSpot; admin?: boolean; start?: SpinSpeed; failed?: boolean };

/**
 * Plant New's second step, after Create: the new plant's rarity is rolled
 * and revealed on the odds wheel. SPIN (or skip) rolls it on the server, then
 * the pointer goes round to it (TODO 102: nothing is decided before, so
 * there's nothing to peek at). Proceed is the only way to finish it, and
 * takes the player home. Leaving any other way keeps it waiting here.
 *
 * `rolled` is the plant's rolls if it was already rolled (a reload after SPIN,
 * before Proceed): SPIN then only shows them again.
 *
 * Before SPIN, if the player has a lucky pick, the Abysmal Luck pop-up offers
 * it (Use, or Save for next spin). Use rolls the plant with it straight away.
 * Saved picks stack, and the offer comes back every time a reveal opens until
 * one is used.
 *
 * In admin mode the wheel can be re-rolled: each re-roll starts a fresh round
 * (a new RevealRound), landing on whatever the admin bar chose.
 */
export function RarityReveal({ plant, rolled }: { plant: UnrolledPlant; rolled: Rarity[] | null }) {
  // A lucky pick shows all three of its rolls; the plant keeps the best.
  const [round, setRound] = useState<Round>({ id: 0, results: rolled, spot: "random" });
  const [saved, setSaved] = useState(false);
  const state = useLuck();
  // Only a plant not rolled yet can take a lucky pick (not an admin re-roll), and only before its SPIN.
  const [started, setStarted] = useState(false);
  const picks = luckyPicks(countersBefore(state, plant.id)).ready;
  const offer = !saved && !started && round.results === null && picks > 0;

  async function roll(usePick: boolean) {
    // Kept until Proceed, so the reveal stays even once the plant is rolled (and no longer waiting).
    pendingReveal.set(plant.id);
    const { rarity, luckyRolls } = await rarityEngine.roll(plant.id, usePick);
    return luckyRolls ?? [rarity];
  }

  async function takeLuckyPick() {
    const results = await roll(true);
    setRound((current) => ({ id: current.id + 1, results, spot: "random" }));
  }

  // SPIN or skip on a plant not rolled yet: rolled first, then a new round opens already spinning.
  async function rollAndSpin(speed: SpinSpeed) {
    setStarted(true);
    try {
      const results = await roll(false);
      setRound((current) => ({ id: current.id + 1, results, spot: "random", start: speed === "skip" ? "skip" : results.length > 1 ? "lucky" : "roll" }));
    } catch {
      // Couldn't roll (offline, say): SPIN comes back, saying so.
      setRound((current) => ({ id: current.id + 1, results: null, spot: current.spot, failed: true }));
    }
  }

  return (
    <section aria-labelledby="reveal-title" className="reveal">
      <RevealRound
        blocked={offer}
        failed={round.failed === true}
        key={round.id}
        onRoll={rollAndSpin}
        onSpin={() => setStarted(true)}
        plant={plant}
        results={round.results}
        spot={round.spot}
        start={round.start}
      />
      {offer ? <LuckOffer onSave={() => setSaved(true)} onUse={takeLuckyPick} picks={picks} /> : null}
      {ADMIN_TOOLS ? (
        <RevealAdminBar onReroll={(results, spot) => setRound((current) => ({ id: current.id + 1, results, spot, admin: true }))} />
      ) : null}
    </section>
  );
}

/**
 * The Abysmal Luck pop-up, over the reveal (everything under the nav bar is
 * greyed out behind it). Its (i) swaps the contents for how luck works, and
 * turns into an X that swaps them back.
 */
function LuckOffer({ picks, onUse, onSave }: { picks: number; onUse: () => Promise<void>; onSave: () => void }) {
  const [info, setInfo] = useState(false);
  const [using, setUsing] = useState(false);
  const firstButtonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!info) firstButtonRef.current?.focus();
  }, [info]);

  async function spend() {
    if (using) return;
    setUsing(true);
    try {
      await onUse();
    } catch {
      setUsing(false);
    }
  }

  return (
    <>
      <div aria-hidden className="reveal-veil" />
      <div className="reveal-layout reveal-popup-layout">
        <div aria-labelledby="luck-title" aria-modal="true" className="reveal-luck" role="dialog">
          <button aria-expanded={info} aria-label={info ? "Close how luck works" : "How luck works"} className="reveal-info reveal-luck-info" onClick={() => setInfo(!info)} type="button">
            <Image alt="" className="reveal-info-ring" height={18.8731} src="/figma/reveal/info.svg" width={18.2144} />
            <span aria-hidden className={info ? "reveal-info-x" : "reveal-info-i"}>
              {info ? "X" : "i"}
            </span>
          </button>
          {info ? (
            <div className="reveal-luck-about" id="luck-title">
              <p>
                Every Abysmal you get fills 1/{ABYSMALS_PER_PICK} of your Abysmal luck. At {ABYSMALS_PER_PICK}/{ABYSMALS_PER_PICK} you earn a lucky spin: three
                pointers go round at once and you keep the best.
              </p>
              <p>Use it now, or save it for a later plant. Saved spins stack.</p>
            </div>
          ) : (
            <>
              <p className="reveal-luck-title" id="luck-title">
                Abysmal Luck
                <br />
                Available : {picks}
              </p>
              <button className="reveal-button reveal-luck-use" disabled={using} onClick={spend} ref={firstButtonRef} type="button">
                Use
              </button>
              <button className="reveal-button reveal-luck-save" disabled={using} onClick={onSave} type="button">
                Save for next spin
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** One spin of the wheel, from SPIN to You got. */
function RevealRound({
  plant,
  results: rolls,
  spot,
  start,
  failed,
  blocked,
  onSpin,
  onRoll,
}: {
  plant: UnrolledPlant;
  /** Null until the plant is rolled: SPIN or skip then asks for the roll (onRoll) instead of spinning. */
  results: Rarity[] | null;
  spot: LandingSpot;
  /** Opens already spinning, at this speed (just rolled). */
  start?: SpinSpeed;
  /** The last roll didn't go through. */
  failed: boolean;
  /** The Abysmal Luck pop-up is open over it. */
  blocked: boolean;
  onSpin: () => void;
  onRoll: (speed: SpinSpeed) => void;
}) {
  // Before the roll the wheel shows one pointer at rest; it never spins to this stand-in.
  const results = rolls ?? ["abysmal"];
  const lucky = results.length > 1;
  // The best roll is the one kept (for a single roll, the only one).
  const kept = results.reduce((best, rarity, index) => (rarityRank(rarity) > rarityRank(results[best]) ? index : best), 0);
  const result = results[kept];
  const router = useRouter();
  const spinRef = useRef<HTMLButtonElement>(null);
  const proceedRef = useRef<HTMLButtonElement>(null);
  const proceedingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const [phase, setPhase] = useState<Phase>(start ? "spinning" : "ready");
  const [spin, setSpin] = useState<SpinRequest | null>(start ? { speed: start, id: 1 } : null);
  const [pressed, setPressed] = useState(start !== undefined && start !== "skip");
  const [confetti, setConfetti] = useState<ConfettiPiece[] | null>(null);
  const [showOdds, setShowOdds] = useState(false);
  const odds = rarityEngine.odds;
  const shares = useMemo(() => rarityShares(odds), [odds]);
  const landed = phase === "landed";
  // Luck from before this plant's roll until it lands, so it gives nothing away.
  const state = useLuck();
  const abysmalLuck = luckyPicks(landed ? state : countersBefore(state, plant.id)).progress;

  // Create's button is gone (or the pop-up closed), so keyboard focus moves on to SPIN.
  useLayoutEffect(() => {
    if (!blocked) spinRef.current?.focus();
  }, [blocked]);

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
    if (!rolls) return onRoll(lucky ? "lucky" : "roll");
    onSpin();
    setSpin({ speed: lucky ? "lucky" : "roll", id: 1 });
  }

  // Skip only skips the spinning: the pointer jumps to its spot, and the
  // celebration still plays.
  function skip() {
    if (landed || spin?.speed === "skip" || (!rolls && phase !== "ready")) return;
    setShowOdds(false);
    setPhase("spinning");
    if (!rolls) return onRoll("skip");
    onSpin();
    setSpin({ speed: "skip", id: (spin?.id ?? 0) + 1 });
  }

  function land() {
    setPressed(false);
    // Admin: whatever the wheel lands on becomes this plant's rarity (a no-op
    // for players). Saved only once the pointer has stopped, so the plant
    // always ends up with exactly what was shown.
    if (ADMIN_TOOLS) applyAdminRarity(plant, result);
    setPhase("landed");
    if (motionReduced()) return;
    setConfetti(celebrationConfetti());
    timersRef.current.push(window.setTimeout(() => setConfetti(null), CELEBRATION.confettiMs + 100));
  }

  function proceed() {
    // An admin's locked reveal stays waiting on Plant New for another go.
    if (!(ADMIN_TOOLS && revealLock.get())) proceedingRef.current = true;
    router.push("/");
  }

  const timing = { "--confetti-ms": `${CELEBRATION.confettiMs}ms` } as CSSProperties;

  return (
    <div className="reveal-layout" inert={blocked} style={timing}>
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
        <RarityWheel kept={kept} odds={odds} onStop={land} results={results} spin={spin} spot={spot} />
        <button
          aria-label={failed ? "Couldn't spin, spin the wheel again" : "Spin the wheel"}
          className={`reveal-spin${pressed ? " is-pressed" : ""}${landed ? " is-landed" : ""}`}
          disabled={phase !== "ready"}
          onClick={startSpin}
          ref={spinRef}
          type="button"
        >
          <span aria-hidden className="reveal-spin-label">
            {failed ? "RETRY" : "SPIN"}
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
              <span className="confetti-piece" key={piece.id} style={piece.style} />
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
              <span className="reveal-odds-row reveal-odds-luck">
                Abysmal luck: {abysmalLuck}/{ABYSMALS_PER_PICK}
              </span>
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
