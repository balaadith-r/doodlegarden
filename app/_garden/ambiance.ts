"use client";

import { useCallback, useEffect, useRef } from "react";
import { ambianceSettings, onAmbianceCommand, type AmbianceSettings } from "./ambiance-settings";
import type { GardenItem } from "./garden-data";
import { GRID_BOUNDS, tileCenter } from "./geometry";
import { BeeSystem } from "./bees";
import { ButterflySystem } from "./butterflies";
import { LeafSystem, leafSource, type WindSample } from "./leaves";

/**
 * The garden's ambiance (TODO 11): plants sway, breathe, lean in wind gusts
 * that roll across the garden, and wiggle when tapped; leaves drift off them
 * on the same wind (leaves.ts), bees visit them (bees.ts) and butterflies
 * land on them (butterflies.ts).
 *
 * One requestAnimationFrame loop writes each plant's transform straight onto
 * its <img>, like the camera does, so React never re-renders per frame. Each
 * plant is a spring: the sway, breeze and gusts set where it wants to lean,
 * and the spring follows with a little lag and overshoot, which is what makes
 * it look like it is being pushed rather than played back.
 *
 * It winds down (plants ease upright, leaves and insects fade, then the loop stops) while `active` is
 * false (edit mode) or the admin panel's Pause is on, and never runs for
 * people who ask for reduced motion. A hidden tab gets no frames at all.
 */

type PlantState = {
  element: HTMLElement;
  /** World x of the tile centre, for where gusts reach it. */
  x: number;
  /** How much of the sway this plant gets (taller drawings get more). */
  reach: number;
  swayFrequency: number;
  swayAmount: number;
  swayPhase: number;
  breathePhase: number;
  angle: number;
  velocity: number;
};

type Gust = { start: number; direction: 1 | -1; strength: number };

// How far past the grid's middle a gust starts and ends, in world px.
const GUST_EXTENT = GRID_BOUNDS.width / 2 + 60;
// How far moving things fade while a plant is selected: the same as
// .garden-plant.is-dimmed.
const DIMMED = 0.3;
// Steps longer than this are split, so stiff springs stay stable.
const MAX_STEP = 1 / 120;
// A tab coming back after a while should not see one giant step.
const MAX_FRAME = 0.1;

/** A steady pseudo-random number in 0..1 from a string, so a plant moves the same way every visit. */
function seeded(text: string, salt: number) {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function plantState(item: GardenItem, element: HTMLElement, settings: AmbianceSettings, previous?: PlantState): PlantState {
  const key = `${item.id}|${item.plantId}`;
  const spread = (salt: number) => 1 + settings.swayVariety * (seeded(key, salt) * 2 - 1) * 0.5;
  return {
    element,
    x: tileCenter(item.tile).x,
    reach: 1 - settings.tallSways + settings.tallSways * item.art.ink.height,
    swayFrequency: spread(1),
    swayAmount: spread(2),
    swayPhase: seeded(key, 3) * Math.PI * 2,
    breathePhase: seeded(key, 4) * Math.PI * 2,
    angle: previous?.angle ?? 0,
    velocity: previous?.velocity ?? 0,
  };
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useAmbiance(
  worldRef: React.RefObject<HTMLElement | null>,
  /** The layer the leaves and bees are added to and removed from. */
  layerRef: React.RefObject<HTMLElement | null>,
  items: GardenItem[],
  active: boolean,
  /** True while the plants are faded back (a plant is selected): leaves and insects fade with them. */
  dimmed: boolean,
  /** The selected plant outside edit mode (a GardenItem id): a share of the bees go and circle it. */
  selectedId: string | null,
) {
  const settings = ambianceSettings.useValue();
  const settingsRef = useRef(settings);
  const plantsRef = useRef(new Map<string, PlantState>());
  const gustsRef = useRef<Gust[]>([]);
  const nextGustRef = useRef(0);
  const breezeDirectionRef = useRef<1 | -1>(1);
  const runningRef = useRef(active && !settings.paused);
  /** 0..1: eases to 0 while paused, so the sway fades out instead of snapping. */
  const energyRef = useRef(0);
  const frameRef = useRef(0);
  const lastTimeRef = useRef(0);
  const reducedRef = useRef(false);
  const itemsRef = useRef(items);
  const leavesSystemRef = useRef<LeafSystem | null>(null);
  const beesRef = useRef<BeeSystem | null>(null);
  const butterfliesRef = useRef<ButterflySystem | null>(null);
  const dimmedRef = useRef(dimmed);
  /** Eases to DIMMED while dimmed, over about as long as the plants' fade. */
  const shadeRef = useRef(dimmed ? DIMMED : 1);

  const clearTransforms = useCallback(() => {
    for (const plant of plantsRef.current.values()) {
      plant.angle = 0;
      plant.velocity = 0;
      plant.element.style.transform = "";
    }
  }, []);

  const startGust = useCallback((now: number) => {
    const { windFrom } = settingsRef.current;
    const direction = windFrom === "left" ? 1 : windFrom === "right" ? -1 : Math.random() < 0.5 ? 1 : -1;
    gustsRef.current.push({ start: now, direction, strength: 0.7 + Math.random() * 0.5 });
    breezeDirectionRef.current = direction;
    // Each gust brings a handful of leaves with it.
    leavesSystemRef.current?.burst(now, settingsRef.current.leafGustBurst);
  }, []);

  const scheduleGust = useCallback((now: number) => {
    const { gustEvery } = settingsRef.current;
    nextGustRef.current = gustEvery > 0 ? now + gustEvery * (0.5 + Math.random()) : Infinity;
  }, []);

  // The loop calls itself through this ref, so `tick` can stay a plain callback.
  const tickRef = useRef<(timestamp: number) => void>(() => {});
  const onFrame = useCallback((timestamp: number) => tickRef.current(timestamp), []);

  const tick = useCallback(
    (timestamp: number) => {
      frameRef.current = 0;
      const now = timestamp / 1000;
      const frame = Math.min(MAX_FRAME, Math.max(0, now - (lastTimeRef.current || now)));
      lastTimeRef.current = now;
      const s = settingsRef.current;
      const running = runningRef.current;

      energyRef.current += ((running ? 1 : 0) - energyRef.current) * Math.min(1, frame * 2.5);
      if (!running && energyRef.current < 0.002) energyRef.current = 0;
      const energy = energyRef.current;

      if (running && now >= nextGustRef.current) {
        startGust(now);
        scheduleGust(now);
      }
      // A gust is a band moving across the garden: it rises over half its
      // width, holds at full strength for gustHold seconds' worth of travel,
      // then falls over the other half. It is done once its back edge has
      // crossed the whole garden.
      const plateau = s.gustHold * s.gustSpeed;
      const rise = s.gustWidth / 2;
      gustsRef.current = gustsRef.current.filter((gust) => (now - gust.start) * s.gustSpeed < 2 * GUST_EXTENT + s.gustWidth + plateau);

      const omega = 2 * Math.PI * s.stiffness;
      const damping = 2 * s.settle * omega;
      const breezeWave = 0.5 + 0.5 * Math.sin(now * 0.31) * Math.sin(now * 0.13 + 1);
      const direction = breezeDirectionRef.current;
      let moving = running || energy > 0;

      // The wind at a spot, shared by plants and leaves. Gusts: each spot
      // feels the wind while the band passes over it, fluttering a little
      // while it is held.
      const windAt = (x: number, phase = 0): WindSample => {
        let gust = 0;
        for (const { direction: way, start, strength } of gustsRef.current) {
          const behind = -GUST_EXTENT + (now - start) * s.gustSpeed - way * x;
          if (behind <= 0 || behind >= 2 * rise + plateau) continue;
          const push = behind < rise ? Math.sin((Math.PI / 2) * (behind / rise)) ** 2 : behind < rise + plateau ? 1 : Math.cos((Math.PI / 2) * ((behind - rise - plateau) / rise)) ** 2;
          const flutter = 1 + 0.12 * Math.sin(now * 9 + phase) * Math.sin(now * 3.7 + x * 0.02);
          gust += way * strength * push * flutter;
        }
        return { breeze: direction * breezeWave * (0.7 + 0.3 * Math.sin(now * 0.5 + x * 0.01)), gust };
      };

      for (const plant of plantsRef.current.values()) {
        const sway =
          s.swayAmount *
          plant.swayAmount *
          (Math.sin(2 * Math.PI * s.swaySpeed * plant.swayFrequency * now + plant.swayPhase) +
            0.3 * Math.sin(2 * Math.PI * s.swaySpeed * plant.swayFrequency * 1.7 * now + plant.swayPhase * 2));

        const sample = windAt(plant.x, plant.swayPhase);
        const wind = s.breeze * sample.breeze + s.gustLean * sample.gust;

        const target = energy * plant.reach * (sway + wind);
        let left = frame;
        while (left > 0) {
          const step = Math.min(MAX_STEP, left);
          plant.velocity += (omega * omega * (target - plant.angle) - damping * plant.velocity) * step;
          plant.angle += plant.velocity * step;
          left -= step;
        }

        const breathe = (energy * s.breatheAmount * plant.reach * Math.sin(2 * Math.PI * s.breatheSpeed * now + plant.breathePhase)) / 100;
        if (!moving && (Math.abs(plant.angle) > 0.01 || Math.abs(plant.velocity) > 0.05)) moving = true;
        plant.element.style.transform = `rotate(${plant.angle.toFixed(3)}deg) scale(${(1 - breathe / 2).toFixed(4)}, ${(1 + breathe).toFixed(4)})`;
      }

      shadeRef.current += ((dimmedRef.current ? DIMMED : 1) - shadeRef.current) * Math.min(1, frame * 12);
      for (const critters of [leavesSystemRef.current, beesRef.current, butterfliesRef.current]) {
        if (!critters) continue;
        critters.update(now, frame, s, energy, shadeRef.current, running, windAt);
        if (critters.count > 0) moving = true;
      }

      if (moving) {
        frameRef.current = requestAnimationFrame(onFrame);
      } else {
        // Everything is upright and still: stop until something starts it.
        clearTransforms();
        lastTimeRef.current = 0;
      }
    },
    [clearTransforms, onFrame, scheduleGust, startGust],
  );

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  const ensureRunning = useCallback(() => {
    if (frameRef.current || reducedRef.current) return;
    frameRef.current = requestAnimationFrame(onFrame);
  }, [onFrame]);

  // Settings changes (admin panel) apply on the next frame.
  useEffect(() => {
    const previous = settingsRef.current;
    settingsRef.current = settings;
    if (previous.gustEvery !== settings.gustEvery) scheduleGust(performance.now() / 1000);
    if (previous.swayVariety !== settings.swayVariety || previous.tallSways !== settings.tallSways) {
      // Each plant's variety and reach come from these, so work them out again.
      for (const [id, plant] of plantsRef.current) {
        const item = itemsRef.current.find((entry) => entry.id === id);
        if (item) plantsRef.current.set(id, plantState(item, plant.element, settings, plant));
      }
    }
  }, [settings, scheduleGust]);

  useEffect(() => {
    dimmedRef.current = dimmed;
  }, [dimmed]);

  // Match each placed plant to its <img> after React has drawn them.
  useEffect(() => {
    itemsRef.current = items;
    const world = worldRef.current;
    if (!world) return;
    const elements = new Map<string, HTMLElement>();
    world.querySelectorAll<HTMLElement>("[data-plant-id]").forEach((element) => elements.set(element.dataset.plantId ?? "", element));
    const next = new Map<string, PlantState>();
    for (const item of items) {
      const element = elements.get(item.id);
      if (element) next.set(item.id, plantState(item, element, settingsRef.current, plantsRef.current.get(item.id)));
    }
    plantsRef.current = next;
    leavesSystemRef.current?.setSources(items);
    beesRef.current?.setSources(items);
    butterfliesRef.current?.setSources(items);
  }, [items, worldRef]);

  useEffect(() => {
    runningRef.current = active && !settings.paused;
    if (runningRef.current) {
      if (nextGustRef.current === 0 || nextGustRef.current === Infinity) scheduleGust(performance.now() / 1000);
      ensureRunning();
    }
  }, [active, settings.paused, ensureRunning, scheduleGust]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      reducedRef.current = query.matches;
      if (query.matches) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
        energyRef.current = 0;
        clearTransforms();
        leavesSystemRef.current?.clear();
        beesRef.current?.clear();
        butterfliesRef.current?.clear();
      } else if (runningRef.current) {
        ensureRunning();
      }
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [clearTransforms, ensureRunning]);

  useEffect(
    () =>
      onAmbianceCommand((command) => {
        if (!runningRef.current || reducedRef.current) return;
        const now = performance.now() / 1000;
        if (command === "gust") startGust(now);
        else if (command === "leaves") leavesSystemRef.current?.burst(now, 3);
        else if (command === "bee") beesRef.current?.addOne();
        else butterfliesRef.current?.addOne();
        ensureRunning();
      }),
    [ensureRunning, startGust],
  );

  // The layer is React's, but what is inside it is the loop's.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const leaves = new LeafSystem(layer);
    const bees = new BeeSystem(layer);
    // Sitting butterflies ride their branch as the plant sways.
    const butterflies = new ButterflySystem(layer, (id) => plantsRef.current.get(id)?.angle ?? 0);
    for (const system of [leaves, bees, butterflies]) system.setSources(itemsRef.current);
    leavesSystemRef.current = leaves;
    beesRef.current = bees;
    butterfliesRef.current = butterflies;
    return () => {
      for (const system of [leaves, bees, butterflies]) system.clear();
      leavesSystemRef.current = null;
      beesRef.current = null;
      butterfliesRef.current = null;
    };
  }, [layerRef]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    },
    [],
  );

  useEffect(() => {
    beesRef.current?.setSelected(selectedId, settingsRef.current);
  }, [selectedId]);

  /** A plant was just tapped: it gives a little shake, and the bees and butterflies near it are startled. */
  const tapped = useCallback(
    (id: string) => {
      const plant = plantsRef.current.get(id);
      if (!plant || !runningRef.current || reducedRef.current || prefersReducedMotion()) return;
      const s = settingsRef.current;
      // A kick to the spring: it swings out about `wiggle` degrees and wobbles back.
      plant.velocity += (plant.angle > 0 ? -1 : 1) * s.wiggle * 2 * Math.PI * s.stiffness;
      const item = itemsRef.current.find((entry) => entry.id === id);
      if (item) {
        const ink = leafSource(item);
        const middle = { x: ink.left + ink.width / 2, y: ink.top + ink.height / 2 };
        const now = performance.now() / 1000;
        beesRef.current?.startle(middle, now, s);
        butterfliesRef.current?.startle(middle, now, s);
      }
      ensureRunning();
    },
    [ensureRunning],
  );

  return { tapped };
}
