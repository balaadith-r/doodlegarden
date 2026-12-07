import type { AmbianceSettings } from "./ambiance-settings";
import { depthOrder, GRID_BOUNDS, TILE_HALF_HEIGHT, TILE_HALF_WIDTH, worldToTile, type Point } from "./geometry";
import { ART_TO_WORLD, leafSource, type Source, type WindSample } from "./leaves";
import type { GardenItem } from "./garden-data";

/**
 * Bees (ambiance stage 3): small insects that fly in from the side of the
 * garden, visit a few plants, circling each one a little while, then fly off.
 *
 * Each bee lives in the garden's world like a leaf does: a spot on the ground
 * (x, y) and a height above it (z). Circling a plant, it swings around the
 * plant on the ground too, so it passes behind the drawing and in front of
 * it (bees stack by depth with the plants and leaves). It steers toward where
 * it wants to be with a little lag and a jittery buzz, gusts shove it off
 * course, and it turns to face the way it flies. A tiny shadow sits under it.
 *
 * Tapping a plant startles the bees near it (they dart off, then settle), and
 * while it stays selected some of them go and circle it (beeAttract).
 *
 * The elements are made and moved here, never by React.
 */

const BEE_ART = { src: "/figma/garden/ambiance/bee.svg", width: 7, height: 4 };
/** How flat the ground is drawn: a tile's height over its width. */
const GROUND_SQUASH = TILE_HALF_HEIGHT / TILE_HALF_WIDTH;
/** Bees come in and leave this far out from the middle of the garden, in world px. */
const EDGE = GRID_BOUNDS.width / 2 + 30;
const SHADOW_OPACITY = 0.12;
const FADE_OUT = 0.8;

type Bee = {
  bee: HTMLImageElement;
  shadow: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** The plant being visited (an index into the sources), or -1 while leaving. */
  plant: number;
  angle: number;
  angleSpeed: number;
  radius: number;
  height: number;
  stayLeft: number;
  visitsLeft: number;
  /** Where it flies off to. */
  exitX: number;
  leaving: boolean;
  age: number;
  presence: number;
  /** -1..1: which way it faces, eased so a turn flips it through thin. */
  facing: number;
  buzzPhase: number;
  /** Until then it flies free, startled, without steering home. */
  scaredUntil: number;
  /** A plant to switch to once it has calmed down (the selected one), or -1. */
  nextPlant: number;
};

const random = (low: number, high: number) => low + Math.random() * (high - low);

/** Something flying, as far as a scare is concerned. */
type Flier = { x: number; y: number; z: number; vx: number; vy: number; vz: number; scaredUntil: number };

/**
 * A tap on a plant startles fliers near it (`point` is the middle of the
 * plant's drawing, in world pixels as drawn): each darts away from it and up,
 * harder the nearer it was, and flies free for `scareTime`. Returns whether
 * this one was near enough.
 */
export function startle(flier: Flier, point: Point, now: number, s: AmbianceSettings) {
  if (s.scareReach <= 0) return false;
  const dx = flier.x - point.x;
  const dy = flier.y - flier.z - point.y;
  const distance = Math.hypot(dx, dy);
  if (distance > s.scareReach) return false;
  const push = s.scarePush * (0.6 + 0.4 * (1 - distance / s.scareReach));
  const away = distance > 0.5 ? { x: dx / distance, y: dy / distance } : { x: Math.random() < 0.5 ? -1 : 1, y: -1 };
  flier.vx += away.x * push;
  flier.vy += random(-0.3, 0.3) * push;
  // Up on screen is up in the air: dart upward whichever side it was on.
  flier.vz += (-away.y * 0.5 + 0.6) * push;
  flier.scaredUntil = now + s.scareTime * random(0.8, 1.2);
  return true;
}

/** Fewer plants, fewer bees: none without plants, one below beeTwoFrom plants, two below beeThreeFrom, then three. */
function beesFor(plants: number, s: AmbianceSettings) {
  if (plants === 0) return 0;
  if (plants >= s.beeThreeFrom) return 3;
  return plants >= s.beeTwoFrom ? 2 : 1;
}

export class BeeSystem {
  private bees: Bee[] = [];
  private sources: Source[] = [];
  private nextBee = 0;
  private extra = 0;
  /** The selected plant, an index into the sources, or -1. */
  private selected = -1;
  private selectedId: string | null = null;

  constructor(private container: HTMLElement) {}

  get count() {
    return this.bees.length;
  }

  setSources(items: GardenItem[]) {
    this.sources = items.map(leafSource);
    this.selected = this.sources.findIndex((source) => source.id === this.selectedId);
    // Bees visiting a plant that is gone pick another.
    for (const bee of this.bees) {
      if (bee.nextPlant >= this.sources.length) bee.nextPlant = -1;
      if (bee.plant >= this.sources.length) this.choosePlant(bee);
    }
  }

  /** A plant was tapped: startle the bees near it. */
  startle(point: Point, now: number, s: AmbianceSettings) {
    for (const bee of this.bees) startle(bee, point, now, s);
  }

  /** The selected plant (or null): a share of the bees go and circle it once they have calmed down. */
  setSelected(id: string | null, s: AmbianceSettings) {
    this.selectedId = id;
    this.selected = id === null ? -1 : this.sources.findIndex((source) => source.id === id);
    for (const bee of this.bees) {
      bee.nextPlant = this.selected >= 0 && !bee.leaving && bee.plant !== this.selected && Math.random() < s.beeAttract ? this.selected : -1;
    }
  }

  /** One more bee, over the usual count, until it leaves (admin "Bee now"). */
  addOne() {
    this.extra += 1;
    this.nextBee = 0;
  }

  clear() {
    for (const bee of this.bees) {
      bee.bee.remove();
      bee.shadow.remove();
    }
    this.bees = [];
    this.nextBee = 0;
    this.extra = 0;
  }

  /**
   * A new plant to circle: `plant` if given, else the selected plant (for a
   * share of bees), else one of the nearest few, never the one it just left.
   */
  private choosePlant(bee: Bee, settings?: AmbianceSettings, plant = -1) {
    if (this.sources.length === 0) {
      bee.plant = -1;
      bee.leaving = true;
      return;
    }
    if (plant < 0 && this.selected >= 0 && this.selected !== bee.plant && Math.random() < (settings?.beeAttract ?? 0)) plant = this.selected;
    if (plant < 0) {
      const nearest = this.sources
        .map((source, index) => ({ index, distance: Math.hypot(source.x - bee.x, source.groundY - bee.y) }))
        .filter(({ index }) => index !== bee.plant || this.sources.length === 1)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 3);
      plant = nearest[Math.floor(Math.random() * nearest.length)].index;
    }
    const next = this.sources[(bee.plant = plant)];
    const circle = settings?.beeCircle ?? 16;
    bee.radius = circle * random(0.7, 1.3);
    // Somewhere around the top half of the drawing, where the flowers would be.
    bee.height = (next.groundY - next.top) * random(0.5, 0.95);
    bee.angle = Math.atan2(bee.y - next.groundY, bee.x - next.x);
    bee.angleSpeed = (Math.random() < 0.5 ? -1 : 1) * random(1.2, 2.2);
    bee.stayLeft = (settings?.beeStay ?? 3) * random(0.6, 1.4);
  }

  private spawn(s: AmbianceSettings) {
    if (this.sources.length === 0) return;
    const scale = ART_TO_WORLD * s.beeSize;
    const width = BEE_ART.width * scale;
    const height = BEE_ART.height * scale;

    const bee = document.createElement("img");
    bee.alt = "";
    bee.className = "garden-bee";
    bee.decoding = "async";
    bee.draggable = false;
    bee.src = BEE_ART.src;
    Object.assign(bee.style, { width: `${width}px`, height: `${height}px`, marginLeft: `${-width / 2}px`, marginTop: `${-height / 2}px`, opacity: "0" });

    const shadow = document.createElement("div");
    shadow.className = "garden-leaf-shadow";
    const shadowWidth = width * 0.8;
    const shadowHeight = shadowWidth * GROUND_SQUASH;
    Object.assign(shadow.style, { width: `${shadowWidth}px`, height: `${shadowHeight}px`, marginLeft: `${-shadowWidth / 2}px`, marginTop: `${-shadowHeight / 2}px`, opacity: "0" });

    this.container.append(shadow, bee);

    const side = Math.random() < 0.5 ? -1 : 1;
    const groundTop = GRID_BOUNDS.top + 40;
    const groundBottom = GRID_BOUNDS.top + GRID_BOUNDS.height - 40;
    const entry: Bee = {
      bee,
      shadow,
      x: side * EDGE,
      y: random(groundTop, groundBottom),
      z: random(40, 90),
      vx: -side * s.beeSpeed * 0.5,
      vy: 0,
      vz: 0,
      plant: -1,
      angle: 0,
      angleSpeed: 1,
      radius: s.beeCircle,
      height: 30,
      stayLeft: s.beeStay,
      visitsLeft: Math.max(1, Math.round(s.beeVisits * random(0.6, 1.4))),
      exitX: (Math.random() < 0.5 ? -1 : 1) * (EDGE + 60),
      leaving: false,
      age: 0,
      presence: 1,
      facing: -side,
      buzzPhase: random(0, Math.PI * 2),
      scaredUntil: 0,
      nextPlant: -1,
    };
    this.choosePlant(entry, s);
    this.bees.push(entry);
  }

  /** One frame; see LeafSystem.update for `energy`, `shade` and `running`. */
  update(now: number, dt: number, s: AmbianceSettings, energy: number, shade: number, running: boolean, windAt: (x: number) => WindSample) {
    const wanted = Math.min(s.beeCount, beesFor(this.sources.length, s)) + this.extra;
    const staying = this.bees.filter((bee) => !bee.leaving).length;
    if (running && this.sources.length > 0) {
      if (this.nextBee === 0) this.nextBee = now + random(0.5, 2);
      if (staying < wanted && now >= this.nextBee) {
        this.spawn(s);
        this.nextBee = now + random(1.5, 4);
      }
      // Fewer bees wanted (the slider went down, or plants were put away): the extras head off.
      let surplus = staying - wanted;
      for (const bee of this.bees) {
        if (surplus <= 0) break;
        if (!bee.leaving) {
          bee.leaving = true;
          surplus -= 1;
        }
      }
    }

    const kept: Bee[] = [];
    for (const bee of this.bees) {
      bee.age += dt;

      // Where it wants to be: circling its plant, or off past the edge.
      let tx: number;
      let ty: number;
      let tz: number;
      const scared = now < bee.scaredUntil;
      // Calmed down after a scare (or not scared at all): off to the selected plant, if it was drawn there.
      if (!scared && bee.nextPlant >= 0 && !bee.leaving) {
        this.choosePlant(bee, s, bee.nextPlant);
        bee.nextPlant = -1;
      }
      const plant = bee.leaving ? null : this.sources[bee.plant];
      if (plant) {
        bee.angle += bee.angleSpeed * dt;
        tx = plant.x + bee.radius * Math.cos(bee.angle);
        ty = plant.groundY + bee.radius * 0.6 * Math.sin(bee.angle);
        tz = bee.height + 3 * Math.sin(bee.angle * 2.3);
        if (!scared && Math.hypot(bee.x - tx, bee.y - ty, bee.z - tz) < bee.radius * 2) bee.stayLeft -= dt;
        if (bee.stayLeft <= 0) {
          bee.visitsLeft -= 1;
          if (bee.visitsLeft <= 0) {
            bee.leaving = true;
            if (this.extra > 0) this.extra -= 1;
          } else {
            this.choosePlant(bee, s);
          }
        }
      } else {
        bee.leaving = true;
        tx = bee.exitX;
        ty = bee.y;
        tz = 70;
      }

      // Steer toward it, never faster than beeSpeed, with a jittery buzz.
      let dx = (tx - bee.x) * 2.5;
      let dy = (ty - bee.y) * 2.5;
      let dz = (tz - bee.z) * 2.5;
      const length = Math.hypot(dx, dy, dz);
      if (length > s.beeSpeed) {
        dx *= s.beeSpeed / length;
        dy *= s.beeSpeed / length;
        dz *= s.beeSpeed / length;
      }
      // Startled, it barely steers, so the dart carries it off.
      const ease = Math.min(1, dt * (scared ? 0.6 : 4));
      const jitter = s.beeBuzz * 120 * dt;
      bee.vx += (dx - bee.vx) * ease + random(-jitter, jitter);
      bee.vy += (dy - bee.vy) * ease + random(-jitter, jitter) * 0.6;
      bee.vz += (dz - bee.vz) * ease + random(-jitter, jitter);
      bee.x += (bee.vx + windAt(bee.x).gust * s.beeGustPush) * dt;
      bee.y += bee.vy * dt;
      bee.z = Math.max(3, bee.z + bee.vz * dt);

      if (bee.leaving && !worldToTile({ x: bee.x, y: bee.y })) bee.presence -= dt / FADE_OUT;
      if (bee.presence <= 0 || (bee.leaving && Math.abs(bee.x) > EDGE + 50)) {
        bee.bee.remove();
        bee.shadow.remove();
        continue;
      }
      kept.push(bee);

      // Face the way it flies, tipped up or down with the climb.
      if (Math.abs(bee.vx) > 4) bee.facing += (Math.sign(bee.vx) - bee.facing) * Math.min(1, dt * 10);
      const screenRise = bee.vy - bee.vz;
      const tilt = (Math.max(-30, Math.min(30, (Math.atan2(screenRise, Math.max(Math.abs(bee.vx), 10)) * 180) / Math.PI)) * Math.sign(bee.facing || 1));
      const bob = 0.4 * Math.sin(bee.age * 55 + bee.buzzPhase);
      const flip = Math.sign(bee.facing || 1) * Math.max(0.15, Math.abs(bee.facing));
      const opacity = Math.min(1, bee.age / 0.6) * bee.presence * energy * shade;

      bee.bee.style.zIndex = String(depthOrder(bee.y));
      bee.bee.style.transform = `translate(${bee.x.toFixed(2)}px, ${(bee.y - bee.z + bob).toFixed(2)}px) rotate(${tilt.toFixed(1)}deg) scale(${flip.toFixed(3)}, 1)`;
      bee.bee.style.opacity = opacity.toFixed(3);
      bee.shadow.style.transform = `translate(${bee.x.toFixed(2)}px, ${bee.y.toFixed(2)}px)`;
      bee.shadow.style.opacity = (SHADOW_OPACITY * opacity * (1 - Math.min(1, bee.z / 150))).toFixed(3);
    }
    this.bees = kept;
    if (!running && energy === 0) this.clear();
  }
}
