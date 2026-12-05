"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { rarityShares, type RarityOdds } from "./engine";
import type { Rarity } from "./rarity";
import { motionReduced } from "../_lib/motion";

type SpinSettings = {
  durationMs: number;
  turns: number;
  slowdown: number;
};

/**
 * How the hand moves. Tweak these and test what feels right.
 *
 * - durationMs: how long the hand spins before it lands, in milliseconds.
 * - turns: how many full turns it makes on the way, at least.
 * - slowdown: how hard it brakes. 1 slows down evenly; higher numbers start
 *   faster and crawl for longer at the end, which is where the suspense is.
 */
export const SPIN_SPEEDS = {
  /** Pressing SPIN: the full build-up. */
  roll: { durationMs: 5200, turns: 5, slowdown: 4 },
  /** Pressing skip: no spin at all, the pointer jumps straight to its spot. */
  skip: { durationMs: 0, turns: 0, slowdown: 1 },
} satisfies Record<string, SpinSettings>;

export type SpinRequest = { speed: keyof typeof SPIN_SPEEDS; id: number };

// Sizes in Figma pixels: a 312-wide circle with a 3.2 outline. The pointer is
// a triangle on the rim of the SPIN circle (160 wide, laid over the middle),
// pointing right (3 o'clock) at rest. Its base tucks just under that circle.
const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 154.4;
const OUTLINE_WIDTH = 3.2;
const POINTER = { base: 78, tip: 98, halfWidth: 12.5 };

/** One tier's slice, in degrees clockwise from 3 o'clock. */
type Wedge = { rarity: Rarity; start: number; end: number };

/** The tiers in order, lowest first, clockwise from where the hand rests. */
function wedges(odds: RarityOdds): Wedge[] {
  let start = 0;
  return rarityShares(odds).map(({ rarity, share }) => {
    const wedge = { rarity, start, end: start + share * 360 };
    start = wedge.end;
    return wedge;
  });
}

function pointAt(angle: number) {
  const radians = (angle * Math.PI) / 180;
  return { x: CENTER + RADIUS * Math.cos(radians), y: CENTER + RADIUS * Math.sin(radians) };
}

function wedgePath({ start, end }: Wedge) {
  if (end - start >= 359.999) {
    return `M${CENTER - RADIUS} ${CENTER}a${RADIUS} ${RADIUS} 0 1 0 ${RADIUS * 2} 0a${RADIUS} ${RADIUS} 0 1 0 ${-RADIUS * 2} 0Z`;
  }
  const from = pointAt(start);
  const to = pointAt(end);
  return `M${CENTER} ${CENTER}L${from.x} ${from.y}A${RADIUS} ${RADIUS} 0 ${end - start > 180 ? 1 : 0} 1 ${to.x} ${to.y}Z`;
}

/**
 * Where in its wedge the pointer stops. Tweak these and test what feels right.
 *
 * - nearEdgeChance: how often (0 to 1) it stops close to one of the wedge's
 *   edges, so it looks like it only just made it, or nearly slipped out.
 *   Otherwise it stops anywhere in the wedge.
 * - nearEdgeZone: how close "close" is: within this many Figma pixels of the
 *   edge, measured at the pointer's tip (never more than a quarter of the
 *   wedge, for the small ones).
 * - minEdgeGap: it never stops nearer an edge than this, measured at the
 *   pointer's tip in Figma pixels, so it can stop a pixel or two short of the
 *   next wedge but never right on the line.
 */
export const LANDING = {
  nearEdgeChance: 0.35,
  nearEdgeZone: 8,
  minEdgeGap: 1,
};

/**
 * Where in the wedge to land: "random" is the normal mix above. The admin
 * tools can force "edge" (always a close call) or "middle" (dead centre-ish).
 */
export type LandingSpot = "random" | "edge" | "middle";

function landingAngle({ start, end }: Wedge, spot: LandingSpot) {
  const width = end - start;
  // The gap in degrees at the tip's distance from the middle. A tiny wedge
  // (1% is under 4 degrees) keeps at least a quarter of itself either side.
  const gap = Math.min(((LANDING.minEdgeGap / POINTER.tip) * 180) / Math.PI, width * 0.25);
  if (spot === "middle") return start + width / 2 + (Math.random() - 0.5) * width * 0.2;
  if (spot === "edge" || Math.random() < LANDING.nearEdgeChance) {
    // A near miss: just inside one edge or the other.
    const zone = Math.min(((LANDING.nearEdgeZone / POINTER.tip) * 180) / Math.PI, width * 0.25);
    const offset = gap + Math.random() * Math.max(0, zone - gap);
    return Math.random() < 0.5 ? start + offset : end - offset;
  }
  return start + gap + Math.random() * (width - gap * 2);
}

/**
 * The odds as a pie, one coloured wedge per tier sized by its chance, and a
 * triangle pointer that circles the middle and lands on `result`. The result is decided before the
 * spin starts; the spin only reveals it. Each new `spin` request starts the
 * hand from wherever it is, so skip can take over a spin already running.
 */
export function RarityWheel({
  odds,
  result,
  spin,
  onStop,
  spot = "random",
}: {
  odds: RarityOdds;
  result: Rarity;
  spin: SpinRequest | null;
  onStop: () => void;
  spot?: LandingSpot;
}) {
  const handRef = useRef<SVGGElement>(null);
  const angleRef = useRef(0);
  const targetRef = useRef<number | null>(null);
  const landedRef = useRef(false);
  const onStopRef = useRef(onStop);
  const slices = useMemo(() => wedges(odds).filter((wedge) => wedge.end > wedge.start), [odds]);

  useLayoutEffect(() => {
    onStopRef.current = onStop;
  });

  useEffect(() => {
    const hand = handRef.current;
    const wedge = slices.find((slice) => slice.rarity === result);
    if (!spin || !hand || !wedge) return;

    // The pointer is turned straight on the page, once a frame, without React.
    const turnTo = (angle: number) => {
      angleRef.current = angle;
      hand.setAttribute("transform", `rotate(${angle} ${CENTER} ${CENTER})`);
    };
    // Shown again after landing (Next.js hides the page on navigating away):
    // stay put rather than spinning again.
    if (landedRef.current) {
      turnTo(angleRef.current);
      return;
    }

    targetRef.current ??= landingAngle(wedge, spot);
    const target = targetRef.current;
    const settings: SpinSettings = SPIN_SPEEDS[spin.speed];
    const still = motionReduced();
    const from = angleRef.current;
    // The first time past `from` that the hand points at the target, plus the
    // extra full turns.
    const end = target + 360 * Math.ceil((from - target) / 360) + (still ? 0 : 360 * settings.turns);
    const duration = still ? 0 : settings.durationMs;
    const startTime = performance.now();
    let frame = 0;

    const step = (now: number) => {
      const elapsed = now - startTime;
      if (elapsed < duration) {
        turnTo(from + (end - from) * (1 - (1 - elapsed / duration) ** settings.slowdown));
      } else {
        turnTo(end);
        landedRef.current = true;
        onStopRef.current();
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [spin, slices, result, spot]);

  return (
    <svg aria-hidden className="reveal-wheel" viewBox={`0 0 ${SIZE} ${SIZE}`}>
      {slices.map((slice) => (
        <path className={`rarity-fill-${slice.rarity}`} d={wedgePath(slice)} key={slice.rarity} />
      ))}
      <circle cx={CENTER} cy={CENTER} fill="none" r={RADIUS} stroke="currentColor" strokeWidth={OUTLINE_WIDTH} />
      <g ref={handRef}>
        <path
          d={`M${CENTER + POINTER.tip} ${CENTER}L${CENTER + POINTER.base} ${CENTER - POINTER.halfWidth}L${CENTER + POINTER.base} ${CENTER + POINTER.halfWidth}Z`}
          fill="currentColor"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
