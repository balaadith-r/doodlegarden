"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { rarityShares, type RarityOdds } from "./engine";
import type { Rarity } from "./rarity";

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
  /** Pressing ROLL: the full build-up. */
  roll: { durationMs: 5200, turns: 5, slowdown: 4 },
  /** Pressing skip: the same spin, just very quick. */
  skip: { durationMs: 700, turns: 1, slowdown: 2 },
} satisfies Record<string, SpinSettings>;

export type SpinRequest = { speed: keyof typeof SPIN_SPEEDS; id: number };

// Sizes in Figma pixels: a 312-wide circle with a 3.2 outline, and a hand that
// points right (3 o'clock) at rest, its arrow tip just inside the outline.
const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 154.4;
const OUTLINE_WIDTH = 3.2;
const HAND_WIDTH = 2.7;
const ARROW = { length: 9, halfWidth: 3.6 };
const HAND_TIP = CENTER + RADIUS - OUTLINE_WIDTH / 2 - 1;
const LINE_COLOR = "#828282";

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

/** A random spot inside the wedge, kept off its edges so the landing is never in doubt. */
function landingAngle({ start, end }: Wedge) {
  const margin = Math.min((end - start) * 0.2, 2);
  return start + margin + Math.random() * (end - start - margin * 2);
}

/**
 * The odds as a pie, one coloured wedge per tier sized by its chance, and a
 * hand that spins and lands on `result`. The result is decided before the
 * spin starts; the spin only reveals it. Each new `spin` request starts the
 * hand from wherever it is, so skip can take over a spin already running.
 */
export function RarityWheel({ odds, result, spin, onStop }: { odds: RarityOdds; result: Rarity; spin: SpinRequest | null; onStop: () => void }) {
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

    // The hand is turned straight on the page, once a frame, without React.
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

    targetRef.current ??= landingAngle(wedge);
    const target = targetRef.current;
    const settings: SpinSettings = SPIN_SPEEDS[spin.speed];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  }, [spin, slices, result]);

  return (
    <svg aria-hidden className="reveal-wheel" viewBox={`0 0 ${SIZE} ${SIZE}`}>
      {slices.map((slice) => (
        <path className={`rarity-fill-${slice.rarity}`} d={wedgePath(slice)} key={slice.rarity} />
      ))}
      {slices.length > 1
        ? slices.map((slice) => {
            const edge = pointAt(slice.start);
            return <line key={slice.rarity} stroke={LINE_COLOR} x1={CENTER} x2={edge.x} y1={CENTER} y2={edge.y} />;
          })
        : null}
      <circle cx={CENTER} cy={CENTER} fill="none" r={RADIUS} stroke="currentColor" strokeWidth={OUTLINE_WIDTH} />
      <g ref={handRef}>
        <line stroke="currentColor" strokeLinecap="round" strokeWidth={HAND_WIDTH} x1={CENTER} x2={HAND_TIP - ARROW.length / 2} y1={CENTER} y2={CENTER} />
        <path d={`M${HAND_TIP} ${CENTER}l${-ARROW.length} ${-ARROW.halfWidth}v${ARROW.halfWidth * 2}Z`} fill="currentColor" />
      </g>
    </svg>
  );
}
