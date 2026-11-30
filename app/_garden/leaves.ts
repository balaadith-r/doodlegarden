import { DRAWING_TO_WORLD, PEN_WIDTH } from "../_drawing/drawing";
import type { AmbianceSettings } from "./ambiance-settings";
import type { GardenItem } from "./garden-data";
import { depthOrder, TILE_HALF_HEIGHT, TILE_HALF_WIDTH, tileCenter, worldToTile } from "./geometry";

/**
 * Drifting leaves (ambiance stage 2). Leaves only ever come off the plants:
 * each one starts somewhere on a plant's drawing, just behind it, so it
 * slips out from behind the plant instead of popping into view.
 *
 * Each leaf lives in the garden's world: a spot on the ground (x, y) plus a
 * height above it (z). The wind carries it the way the wind blows (a gust
 * pushes it hard in the gust's direction), and it swings side to side and
 * tumbles as it sinks. On a tile it lands flat on the isometric ground, lies
 * there a while (a gust can blow it on again), then fades. Once it drifts
 * past the edge of the grid it fades away. A soft shadow under each leaf
 * shows how high it is.
 *
 * Leaves are sorted in depth with the plants (by how far down the ground
 * their spot is, like the plants' tiles), so a leaf behind a plant is drawn
 * behind it. The <img> and shadow elements are made and removed here, inside
 * a layer React leaves alone, so leaves never re-render React.
 */

/** The player's own leaf drawings, at the size they were exported. */
const LEAF_ART = [
  { src: "/figma/garden/ambiance/leaf-1.svg", width: 10, height: 11 },
  { src: "/figma/garden/ambiance/leaf-2.svg", width: 8, height: 7 },
  { src: "/figma/garden/ambiance/leaf-3.svg", width: 8, height: 5 },
];

/**
 * Art units to world pixels. The art is drawn with 2-unit lines; scaled so
 * they come out as thick as the plant pen, the leaves also match the
 * reference sketch's size next to a plant.
 */
export const ART_TO_WORLD = (PEN_WIDTH / 2) * DRAWING_TO_WORLD;

/** How flat the ground is drawn: a tile's height over its width. */
const GROUND_SQUASH = TILE_HALF_HEIGHT / TILE_HALF_WIDTH;
/** A leaf's shadow at its darkest (it is ink-coloured). */
const SHADOW_OPACITY = 0.16;
/** How long a leaf takes to fade away. */
const FADE_OUT = 1.2;
// Never more than this many, whatever the settings say.
const HARD_CAP = 40;

/** Wind at a spot in the garden: the breeze and any gust, each about -1..1 (sign is direction). */
export type WindSample = { breeze: number; gust: number };

/** A planted plant's drawn ink, in world pixels, and the spot it stands on (x, groundY). Leaves come off it; bees visit it. */
export type Source = { id: string; x: number; groundY: number; left: number; top: number; width: number; height: number };

export function leafSource(item: GardenItem): Source {
  const base = tileCenter(item.tile);
  const { anchor, height, ink, width } = item.art;
  const left = base.x - anchor.x * width + ink.x * width;
  const top = base.y - anchor.y * height + ink.y * height;
  return { id: item.id, x: base.x, groundY: base.y, left, top, width: ink.width * width, height: ink.height * height };
}

type Leaf = {
  leaf: HTMLImageElement;
  shadow: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  vx: number;
  spin: number;
  spinRate: number;
  flip: number;
  flipRate: number;
  phase: number;
  age: number;
  state: "air" | "ground" | "leaving";
  restLeft: number;
  /** 0..1, ramps down while leaving. */
  presence: number;
};

const random = (low: number, high: number) => low + Math.random() * (high - low);

export class LeafSystem {
  private leaves: Leaf[] = [];
  private sources: Source[] = [];
  private nextSpawn = 0;
  /** Times at which queued leaves (gust bursts, "Leaves now") come off. */
  private queue: number[] = [];

  constructor(private container: HTMLElement) {}

  get count() {
    return this.leaves.length + this.queue.length;
  }

  /** The planted plants leaves can come from. */
  setSources(items: GardenItem[]) {
    this.sources = items.map(leafSource);
  }

  /** A handful of leaves shaken loose together, a little apart. */
  burst(now: number, count: number) {
    for (let index = 0; index < count; index += 1) this.queue.push(now + index * random(0.15, 0.4));
  }

  clear() {
    for (const leaf of this.leaves) {
      leaf.leaf.remove();
      leaf.shadow.remove();
    }
    this.leaves = [];
    this.queue = [];
    this.nextSpawn = 0;
  }

  private spawn(s: AmbianceSettings) {
    if (this.leaves.length >= HARD_CAP || this.sources.length === 0) return;
    const source = this.sources[Math.floor(Math.random() * this.sources.length)];
    const art = LEAF_ART[Math.floor(Math.random() * LEAF_ART.length)];
    const scale = ART_TO_WORLD * s.leafSize;
    const width = art.width * scale;
    const height = art.height * scale;

    const leaf = document.createElement("img");
    leaf.alt = "";
    leaf.className = "garden-leaf";
    leaf.decoding = "async";
    leaf.draggable = false;
    leaf.src = art.src;
    Object.assign(leaf.style, { width: `${width}px`, height: `${height}px`, marginLeft: `${-width / 2}px`, marginTop: `${-height / 2}px` });

    const shadow = document.createElement("div");
    shadow.className = "garden-leaf-shadow";
    const shadowWidth = width * 0.9;
    const shadowHeight = shadowWidth * GROUND_SQUASH;
    Object.assign(shadow.style, { width: `${shadowWidth}px`, height: `${shadowHeight}px`, marginLeft: `${-shadowWidth / 2}px`, marginTop: `${-shadowHeight / 2}px` });

    this.container.append(shadow, leaf);

    // Somewhere in the middle and upper part of the drawing, on the ground a
    // little behind the plant's spot, so it starts hidden behind the plant.
    const x = source.left + source.width * random(0.2, 0.8);
    const screenY = source.top + source.height * random(0.05, 0.6);
    const y = source.groundY - random(2, 6);
    this.leaves.push({
      leaf,
      shadow,
      x,
      y,
      z: Math.max(4, y - screenY),
      vx: 0,
      spin: random(0, 360),
      spinRate: random(0.6, 1.4) * (Math.random() < 0.5 ? -1 : 1),
      flip: random(0, Math.PI * 2),
      flipRate: random(1.5, 3.5),
      phase: random(0, Math.PI * 2),
      age: 0,
      state: "air",
      restLeft: 0,
      presence: 1,
    });
  }

  /**
   * One frame. `running` is false while paused or editing: no new leaves come
   * then, and `energy` fades the ones still around. `shade` (0..1) greys
   * them out with the plants while one plant is selected.
   */
  update(now: number, dt: number, s: AmbianceSettings, energy: number, shade: number, running: boolean, windAt: (x: number) => WindSample) {
    if (running) {
      if (this.nextSpawn === 0) this.nextSpawn = now + random(1, 4);
      if (s.leafRate > 0 && now >= this.nextSpawn) {
        if (this.leaves.length < s.leafMax) this.spawn(s);
        // Evenly spread on average, but never like clockwork.
        this.nextSpawn = now + (60 / s.leafRate) * random(0.4, 1.6);
      } else if (s.leafRate === 0) {
        this.nextSpawn = now + 1;
      }
      while (this.queue.length && this.queue[0] <= now) {
        this.queue.shift();
        if (this.leaves.length < s.leafMax + s.leafGustBurst) this.spawn(s);
      }
    } else {
      this.queue = [];
    }

    const kept: Leaf[] = [];
    for (const leaf of this.leaves) {
      leaf.age += dt;
      const wind = windAt(leaf.x);
      const gust = Math.min(1.5, Math.abs(wind.gust));

      if (leaf.state === "ground" && gust > 0.35 && s.leafGustCarry > 0) {
        // A gust blows it on again, the way the gust is going.
        leaf.state = "air";
        leaf.z = random(4, 12);
        leaf.flip = 0;
      }

      if (leaf.state === "air" || (leaf.state === "leaving" && leaf.z > 0)) {
        // Leaves have a lot of drag: their speed eases toward the wind's,
        // which a gust makes much stronger in its own direction.
        const target = s.leafDrift * (wind.breeze + s.leafGustCarry * wind.gust);
        leaf.vx += (target - leaf.vx) * Math.min(1, dt * 1.8);
        leaf.x += leaf.vx * dt;
        // Sinks in pulses with its swing, and a gust holds it up.
        const pulse = 0.75 + 0.5 * Math.cos(leaf.age * 2.4 + leaf.phase) ** 2;
        leaf.z = Math.max(0, leaf.z - s.leafFall * pulse * (1 - 0.75 * Math.min(1, gust)) * dt);
        leaf.spin += s.leafSpin * leaf.spinRate * (1 + gust * 2) * dt;
        leaf.flip += leaf.flipRate * (1 + gust) * dt;
        if (leaf.state === "air" && leaf.z === 0) {
          leaf.state = "ground";
          leaf.restLeft = s.leafRest * random(0.7, 1.3);
        }
      } else if (leaf.state === "ground") {
        leaf.restLeft -= dt;
        if (leaf.restLeft <= 0) leaf.state = "leaving";
      }
      // Past the edge of the grid it starts to fade, wherever it is.
      if (leaf.state !== "leaving" && !worldToTile({ x: leaf.x, y: leaf.y })) leaf.state = "leaving";
      if (leaf.state === "leaving") leaf.presence -= dt / FADE_OUT;

      if (leaf.presence <= 0) {
        leaf.leaf.remove();
        leaf.shadow.remove();
        continue;
      }
      kept.push(leaf);

      // How close to the ground: near it the leaf turns flat onto the
      // isometric ground and stops tumbling.
      const landed = 1 - Math.min(1, leaf.z / 14);
      const swing = s.leafFlutter * Math.sin(leaf.age * 1.2 + leaf.phase) * (1 - landed) * Math.min(1, leaf.age);
      const tumble = Math.cos(leaf.flip);
      const flipScale = (Math.sign(tumble) || 1) * Math.max(0.2, Math.abs(tumble));
      const faceUp = flipScale + (1 - flipScale) * landed;
      const squash = 1 - (1 - GROUND_SQUASH) * landed;
      // A quick fade in, mostly hidden behind the plant anyway.
      const opacity = Math.min(1, leaf.age / 0.25) * leaf.presence * energy * shade;

      leaf.leaf.style.zIndex = String(depthOrder(leaf.y));
      leaf.leaf.style.transform = `translate(${(leaf.x + swing).toFixed(2)}px, ${(leaf.y - leaf.z).toFixed(2)}px) scale(1, ${squash.toFixed(3)}) rotate(${leaf.spin.toFixed(1)}deg) scale(1, ${faceUp.toFixed(3)})`;
      leaf.leaf.style.opacity = opacity.toFixed(3);
      leaf.shadow.style.transform = `translate(${(leaf.x + swing).toFixed(2)}px, ${leaf.y.toFixed(2)}px)`;
      // Faint, darkest as the leaf nears the ground, mostly gone once it lies on it.
      leaf.shadow.style.opacity = (SHADOW_OPACITY * opacity * (1 - Math.min(1, leaf.z / 170)) * (1 - landed * 0.7)).toFixed(3);
    }
    this.leaves = kept;
    if (!running && energy === 0) this.clear();
  }
}
