"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { rarityShares, type RarityOdds } from "./engine";
import { rarityRank, type Rarity } from "./rarity";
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
  /** Pressing SPIN on a lucky pick: three pointers, spinning longer for suspense. */
  lucky: { durationMs: 7800, turns: 7, slowdown: 4 },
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

/**
 * One tier's slice, in degrees clockwise from 3 o'clock. `lean`: the edge
 * next to the better of its two neighbours, which close calls favour.
 */
type Wedge = { rarity: Rarity; start: number; end: number; lean: "start" | "end" };

/** The tiers in order, lowest first, clockwise from where the hand rests. */
function wedges(odds: RarityOdds): Wedge[] {
  let start = 0;
  const slices = rarityShares(odds)
    .filter(({ share }) => share > 0)
    .map(({ rarity, share }) => {
      const slice = { rarity, start, end: start + share * 360 };
      start = slice.end;
      return slice;
    });
  return slices.map((slice, index) => {
    const before = slices[(index + slices.length - 1) % slices.length].rarity;
    const after = slices[(index + 1) % slices.length].rarity;
    return { ...slice, lean: rarityRank(before) > rarityRank(after) ? "start" : "end" };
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
 * - towardBetter: how often (0 to 1) a close call is on the edge next to the
 *   better neighbouring tier, so it looks like it nearly got there (Mythic
 *   just short of Legendary, Abysmal just past Ultra). The rest are on the
 *   other edge. Only where in the wedge it stops changes, never the tier.
 */
export const LANDING = {
  nearEdgeChance: 0.35,
  nearEdgeZone: 8,
  minEdgeGap: 1,
  towardBetter: 0.8,
};

/**
 * Where in the wedge to land: "random" is the normal mix above. The admin
 * tools can force "edge" (always a close call) or "middle" (dead centre-ish).
 */
export type LandingSpot = "random" | "edge" | "middle";

/** The gap in degrees, at the tip's distance from the middle, kept from a wedge's edges. A tiny wedge (1% is under 4 degrees) keeps at least a quarter of itself either side. */
function edgeGap(width: number) {
  return Math.min(((LANDING.minEdgeGap / POINTER.tip) * 180) / Math.PI, width * 0.25);
}

function landingAngle({ start, end, lean }: Wedge, spot: LandingSpot) {
  const width = end - start;
  const gap = edgeGap(width);
  if (spot === "middle") return start + width / 2 + (Math.random() - 0.5) * width * 0.2;
  if (spot === "edge" || Math.random() < LANDING.nearEdgeChance) {
    // A near miss: just inside one edge, usually the one by the better tier.
    const zone = Math.min(((LANDING.nearEdgeZone / POINTER.tip) * 180) / Math.PI, width * 0.25);
    const offset = gap + Math.random() * Math.max(0, zone - gap);
    const atStart = (lean === "start") === Math.random() < LANDING.towardBetter;
    return atStart ? start + offset : end - offset;
  }
  return start + gap + Math.random() * (width - gap * 2);
}

/**
 * Several pointers (a lucky pick) never overlap. Each pointer fits inside a
 * slice of the circle this many degrees either side of its tip (out to its
 * base corners), and neighbours keep POINTER_GAP degrees between those.
 */
const POINTER_HALF_ANGLE = (Math.atan2(POINTER.halfWidth, POINTER.base) * 180) / Math.PI;
const POINTER_GAP = 1.2;
const FULL_SPACING = 2 * POINTER_HALF_ANGLE + POINTER_GAP;

/** How long a lucky pick's pointers take to fan out from their shared start, in milliseconds. */
const FAN_OUT_MS = 350;

/**
 * A lucky pick's pointers land one after the other, in a random order. Tweak these and test what feels right.
 *
 * - delayMs: how much later each pointer lands than the one before.
 * - creep: how far, at most, in degrees, a later pointer keeps creeping on
 *   after the one before has stopped (less if the pointer behind it is close,
 *   so they still never touch).
 * - minCreep: the least creep that still reads as landing later. The random
 *   order is picked from the orders that give every later pointer at least
 *   this much (when pointers are packed tight, the front one has to stop
 *   before the one right behind it).
 * - creepFrom: when the creeping starts, as a share of the spin (it blends in
 *   while everything is still turning).
 */
export const LUCKY_LANDING = { delayMs: 500, creep: 30, creepFrom: 0.55, minCreep: 8 };

/**
 * The order the pointers land in (random, among the orders that let each one
 * visibly land after the last), and how far each creeps into its spot.
 * A pointer creeping in must keep clear of the one behind it: if that one has
 * already landed, by the room between them; if it lands later, it's creeping
 * too, so by its own creep plus the room.
 */
function landingPlan(targets: number[]): { order: number[]; creeps: number[] } {
  const count = targets.length;
  const all = targets.map((_, index) => index);
  if (count < 2) return { order: all, creeps: all.map(() => 0) };
  const round = [...all].sort((a, b) => (((targets[a] % 360) + 360) % 360) - (((targets[b] % 360) + 360) % 360));
  const behind = all.map((index) => round[(round.indexOf(index) + count - 1) % count]);
  const room = all.map((index) => Math.max(0, ((((targets[index] - targets[behind[index]]) % 360) + 360) % 360) - FULL_SPACING));

  const creepsFor = (order: number[]) => {
    const creeps = all.map(() => 0);
    for (const index of [...order].reverse()) {
      const place = order.indexOf(index);
      if (place === 0) continue;
      const before = behind[index];
      const limit = order.indexOf(before) < place ? room[index] : creeps[before] + room[index];
      creeps[index] = Math.min(LUCKY_LANDING.creep, limit);
    }
    return creeps;
  };

  const orders: number[][] = [];
  const permute = (prefix: number[]) => {
    if (prefix.length === count) orders.push(prefix);
    else all.filter((index) => !prefix.includes(index)).forEach((index) => permute([...prefix, index]));
  };
  permute([]);
  for (let i = orders.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [orders[i], orders[j]] = [orders[j], orders[i]];
  }
  const leastCreep = (order: number[]) => Math.min(...creepsFor(order).filter((_, index) => order.indexOf(index) > 0));
  const order = orders.find((candidate) => leastCreep(candidate) >= LUCKY_LANDING.minCreep) ?? orders.reduce((best, candidate) => (leastCreep(candidate) > leastCreep(best) ? candidate : best));
  return { order, creeps: creepsFor(order) };
}

/**
 * Where each pointer lands. Pointers never overlap: they're placed again
 * until they're far enough apart. When the landing spots are crowded (say two
 * Legendaries and an Ultra, side by side on the wheel), they're packed as far
 * apart as their wedges allow instead. A few rolls (two Ultras, three
 * Abysmals) can't fit full-size pointers at all; those overlap as little as
 * possible. They're never drawn smaller, which would give a good roll away.
 */
function cyclicDistance(a: number, b: number) {
  const d = (((a - b) % 360) + 360) % 360;
  return Math.min(d, 360 - d);
}

function spacedApart(targets: number[], spacing: number) {
  // (A hair of leeway for rounding.)
  return targets.every((a, i) => targets.every((b, j) => j <= i || cyclicDistance(a, b) >= spacing - 1e-9));
}

/**
 * Packs the pointers into their wedges with `spacing` degrees between
 * neighbours, going round the wheel from each pointer in turn. Null if it
 * can't be done.
 */
function packed(landing: Wedge[], spacing: number): number[] | null {
  const ranges = landing.map(({ start, end }) => ({ low: start + edgeGap(end - start), high: end - edgeGap(end - start) }));
  for (const first of ranges.keys()) {
    // The pointers in order round the wheel, starting from `first`.
    const unwrap = (angle: number) => (angle < ranges[first].low ? angle + 360 : angle);
    const order = [...ranges.keys()].sort((a, b) => unwrap(ranges[a].low) - unwrap(ranges[b].low) || Number(b === first) - Number(a === first));
    const targets: number[] = [];
    let previous = -Infinity;
    let fits = true;
    for (const index of order) {
      const at = Math.max(unwrap(ranges[index].low), previous + spacing);
      if (at > unwrap(ranges[index].high)) {
        fits = false;
        break;
      }
      targets[index] = previous = at;
    }
    if (fits && spacedApart(targets, spacing)) return targets;
  }
  return null;
}

function pointerLayout(landing: Wedge[], spot: LandingSpot): number[] {
  for (const tryingSpot of spot === "random" ? [spot] : [spot, "random" as const]) {
    for (let tries = 0; tries < 300; tries++) {
      const targets = landing.map((wedge) => landingAngle(wedge, tryingSpot));
      if (spacedApart(targets, FULL_SPACING)) return targets;
    }
  }
  const fitted = packed(landing, FULL_SPACING);
  if (fitted) return fitted;
  // Too crowded to keep them apart: find the widest spacing that fits.
  let low = 0;
  let high = FULL_SPACING;
  for (let step = 0; step < 30; step++) {
    const middle = (low + high) / 2;
    if (packed(landing, middle)) low = middle;
    else high = middle;
  }
  return packed(landing, low) ?? landing.map((wedge) => (wedge.start + wedge.end) / 2);
}

/**
 * The odds as a pie, one coloured wedge per tier sized by its chance, and a
 * triangle pointer for each of `results` (one, or three for a lucky pick)
 * that circles the middle and lands on its tier. `results` can still be on
 * its way (null) when the spin starts: the pointer goes round at the spin's
 * starting speed until they arrive, then slows down onto them from there
 * (TODO 102: the roll happens at SPIN, on the server). Each new `spin` request
 * starts the pointers from wherever they are, so skip can take over a spin
 * already running. A lucky pick's three pointers set off together from the
 * same spot, fan out straight away to how they'll land, and go round together
 * from there, so they never overlap. They land one after the other (see
 * LUCKY_LANDING).
 */
export function RarityWheel({
  odds,
  results,
  kept,
  spin,
  onStop,
  spot = "random",
}: {
  odds: RarityOdds;
  /** Null while the roll is on its way: one pointer, going round until they come. */
  results: Rarity[] | null;
  /** The pointer whose tier the plant keeps (the best, for a lucky pick). */
  kept: number;
  spin: SpinRequest | null;
  onStop: () => void;
  spot?: LandingSpot;
}) {
  const handsRef = useRef<(SVGGElement | null)[]>([]);
  const anglesRef = useRef<number[]>([]);
  const landedRef = useRef(false);
  const onStopRef = useRef(onStop);
  /** When the pointer last moved going round before the results came (null if it didn't): the slowdown carries on from there, at its speed. */
  const freeSpunRef = useRef<number | null>(null);
  const slices = useMemo(() => wedges(odds), [odds]);
  const shown = results ?? ["abysmal"];
  const resultsKey = shown.join(",");
  // Where the pointers land is picked once, as soon as the results are known
  // (undefined until then; null if a tier isn't on the wheel).
  const makePlan = (tiers: Rarity[]) => {
    const landing = tiers.map((tier) => slices.find((slice) => slice.rarity === tier));
    if (!landing.every((wedge) => wedge)) return null;
    const targets = pointerLayout(landing as Wedge[], spot);
    return { targets, ...landingPlan(targets) };
  };
  const [plan, setPlan] = useState(() => (results ? makePlan(results) : undefined));
  if (results && plan === undefined) setPlan(makePlan(results));

  useLayoutEffect(() => {
    onStopRef.current = onStop;
  });

  useEffect(() => {
    const count = resultsKey.split(",").length;
    const hands = handsRef.current.slice(0, count);
    if (!spin || plan === null || hands.some((hand) => !hand)) return;

    // The pointers are turned straight on the page, once a frame, without React.
    const turnTo = (index: number, angle: number) => {
      anglesRef.current[index] = angle;
      hands[index]!.setAttribute("transform", `rotate(${angle} ${CENTER} ${CENTER})`);
    };

    // The roll is on its way: go round at a full spin's starting speed until it comes.
    if (plan === undefined) {
      if (motionReduced()) return;
      const { durationMs, turns, slowdown } = SPIN_SPEEDS.roll;
      const degreesPerMs = (slowdown * (360 * turns + 180)) / durationMs;
      let last = performance.now();
      freeSpunRef.current = last;
      let frame = requestAnimationFrame(function go(now) {
        turnTo(0, (anglesRef.current[0] ?? 0) + degreesPerMs * Math.max(0, now - last));
        last = now;
        freeSpunRef.current = now;
        frame = requestAnimationFrame(go);
      });
      return () => cancelAnimationFrame(frame);
    }
    const { targets, order: landingOrder, creeps } = plan;
    // Shown again after landing (Next.js hides the page on navigating away):
    // stay put rather than spinning again.
    if (landedRef.current) {
      hands.forEach((_, index) => turnTo(index, anglesRef.current[index] ?? 0));
      return;
    }

    const settings: SpinSettings = SPIN_SPEEDS[spin.speed];
    const still = motionReduced();
    const fullDuration = still ? 0 : settings.durationMs;
    // One pointer leads; the others keep their landing distance from it. The
    // lead is the one after the biggest empty stretch, so fanning out never
    // passes one pointer over another.
    const order = targets.map((_, index) => index).sort((a, b) => (((targets[a] % 360) + 360) % 360) - (((targets[b] % 360) + 360) % 360));
    const gapBefore = (at: number) => (((targets[order[at]] - targets[order[(at + order.length - 1) % order.length]]) % 360) + 360) % 360 || 360;
    const lead = order[order.map((_, at) => at).reduce((best, at) => (gapBefore(at) > gapBefore(best) ? at : best), 0)];
    const leadFrom = anglesRef.current[lead] ?? 0;
    // The first time past `from` that the lead points at its target, plus the extra full turns.
    const leadEnd = targets[lead] + 360 * Math.ceil((leadFrom - targets[lead]) / 360) + (still ? 0 : 360 * settings.turns);
    // Carrying on from a free spin: the slowdown is stretched or shrunk to start at its speed, with no jolt.
    const duration = freeSpunRef.current !== null ? (fullDuration * (leadEnd - leadFrom)) / (360 * settings.turns + 180) : fullDuration;
    const ends = targets.map((target) => (((target - targets[lead]) % 360) + 360) % 360);
    // Landing one after the other (see landingPlan): a later pointer rides
    // along a little behind its spot and creeps on into it after the one
    // before stops.
    const offsets = targets.map((_, index) => {
      const place = landingOrder.indexOf(index);
      const creep = creeps[index];
      return { from: (anglesRef.current[index] ?? 0) - leadFrom, end: ends[index] - creep, creep, landsAt: duration + (duration > 0 ? place * LUCKY_LANDING.delayMs : 0) };
    });
    const lastLanding = Math.max(...offsets.map(({ landsAt }) => landsAt));
    const creepStart = duration * LUCKY_LANDING.creepFrom;
    // From a free spin, timed from its last frame, so the next frame doesn't stall.
    const startTime = freeSpunRef.current ?? performance.now();
    let frame = 0;

    const step = (now: number) => {
      // A frame's time can be a hair before the spin started.
      const elapsed = Math.max(0, now - startTime);
      const moving = elapsed < lastLanding;
      const turned = elapsed < duration ? 1 - (1 - elapsed / duration) ** settings.slowdown : 1;
      const fan = elapsed < duration ? Math.min(1, elapsed / Math.min(FAN_OUT_MS, duration)) : 1;
      const fanned = fan * fan * (3 - 2 * fan);
      const leadAngle = leadFrom + (leadEnd - leadFrom) * turned;
      offsets.forEach(({ from, end, creep, landsAt }, index) => {
        const crept = elapsed < landsAt ? Math.min(1, Math.max(0, (elapsed - creepStart) / (landsAt - creepStart))) : 1;
        turnTo(index, leadAngle + from + (end - from) * fanned + creep * crept * crept * (3 - 2 * crept));
      });
      if (!moving) {
        landedRef.current = true;
        onStopRef.current();
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [spin, plan, resultsKey]);

  const drawOrder = shown.map((_, index) => index).sort((a, b) => Number(a === kept) - Number(b === kept));
  const pointer = `M${CENTER + POINTER.tip} ${CENTER}L${CENTER + POINTER.base} ${CENTER - POINTER.halfWidth}L${CENTER + POINTER.base} ${CENTER + POINTER.halfWidth}Z`;

  return (
    <svg aria-hidden className="reveal-wheel" viewBox={`0 0 ${SIZE} ${SIZE}`}>
      {slices.map((slice) => (
        <path className={`rarity-fill-${slice.rarity}`} d={wedgePath(slice)} key={slice.rarity} />
      ))}
      <circle cx={CENTER} cy={CENTER} fill="none" r={RADIUS} stroke="currentColor" strokeWidth={OUTLINE_WIDTH} />
      {/* The kept pointer is drawn last, so it's on top while they sit stacked before SPIN. */}
      {drawOrder.map((index) => (
        <g
          key={index}
          ref={(hand) => {
            handsRef.current[index] = hand;
          }}
        >
          <path d={pointer} fill="currentColor" strokeLinejoin="round" />
        </g>
      ))}
    </svg>
  );
}
