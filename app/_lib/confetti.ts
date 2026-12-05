import type { CSSProperties } from "react";
import { motionReduced } from "./motion";

/**
 * Ink-coloured confetti bursting outwards from a shape's rim: a quick pop,
 * then each bit falls a little and fades. Shared by the rarity reveal (from
 * the SPIN circle) and the Nursery's pop-up (from its edges). Each piece is a
 * `.confetti-piece` span inside a zero-sized box at the burst's centre, with
 * `--confetti-ms` set on an ancestor (see globals.css).
 */
export type ConfettiPiece = { id: number; style: CSSProperties };

export type ConfettiBurst = {
  pieces: number;
  /** How far past the rim they fly, at most, in `unit`s. */
  reach: number;
  /** A CSS length every number here is measured in, such as "1px" or "var(--u)". */
  unit: string;
  /** Where a piece flying off at `angle` (radians) starts, from the centre, in `unit`s. */
  rim: (angle: number) => { x: number; y: number };
};

/** Bits of confetti, each with its own direction, distance, size and spin. */
export function burstConfetti({ pieces, reach, unit, rim }: ConfettiBurst): ConfettiPiece[] {
  const length = (value: number) => `calc(${value.toFixed(1)} * ${unit})`;
  return Array.from({ length: pieces }, (_, id) => {
    const angle = Math.random() * Math.PI * 2;
    const start = rim(angle);
    const flight = reach * (0.35 + Math.random() * 0.65);
    const strip = Math.random() < 0.6;
    const vars = {
      "--sx": length(start.x),
      "--sy": length(start.y),
      "--dx": length(start.x + Math.cos(angle) * flight),
      "--dy": length(start.y + Math.sin(angle) * flight - 30),
      "--fall": length(40 + Math.random() * 60),
      "--spin": `${Math.round((Math.random() - 0.5) * 720)}deg`,
    };
    return {
      id,
      style: {
        ...vars,
        animationDelay: `${Math.round(Math.random() * 60)}ms`,
        borderRadius: strip ? "1px" : "50%",
        height: length(strip ? 9 : 5),
        width: length(strip ? 3.5 : 5),
      } as CSSProperties,
    };
  });
}

/** A circle's rim, for bursting from a round shape. */
export function circleRim(radius: number) {
  return (angle: number) => ({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
}

/** A rectangle's edge, for bursting from a box (`halfWidth` by `halfHeight` from its centre). */
export function boxRim(halfWidth: number, halfHeight: number) {
  return (angle: number) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const scale = Math.min(halfWidth / Math.max(Math.abs(cos), 1e-6), halfHeight / Math.max(Math.abs(sin), 1e-6));
    return { x: cos * scale, y: sin * scale };
  };
}

/** Reduce Motion (the Me page's setting, or the device's) means no confetti. */
export function prefersReducedMotion() {
  return motionReduced();
}
