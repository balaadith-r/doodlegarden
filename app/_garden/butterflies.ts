import type { AmbianceSettings } from "./ambiance-settings";
import type { GardenItem } from "./garden-data";
import { depthOrder, GRID_BOUNDS, TILE_HALF_HEIGHT, TILE_HALF_WIDTH, tileCenter, worldToTile, type Point } from "./geometry";
import { startle } from "./bees";
import { ART_TO_WORLD, type WindSample } from "./leaves";

/**
 * Butterflies (ambiance stage 4): they flutter in from the side of the
 * garden, land on the tip of a plant's branch, sit there a while slowly
 * opening and closing their wings, then fly on to another plant, and after a
 * few plants leave the garden.
 *
 * In flight a butterfly is the player's art in three parts (body and two
 * wings), laid flat and tipped back in 3D to the garden's isometric slant. It
 * turns to face the way it flies, and each wing beat swings the wings up off
 * the body on a hinge along it (a real 3D turn, so raised wings rise toward
 * the viewer into a V), then down a little past flat. The body lifts on each
 * downstroke. Sitting, it switches to the side-on
 * "wings up" drawing, swapping to "wings down" for a moment now and then. A
 * sitting butterfly rides its branch as the plant sways, and a strong gust
 * blows it off.
 *
 * Tapping a plant startles butterflies near it: sitting ones fly off, flying
 * ones dart away, and they settle back to their wandering after a moment.
 *
 * Like the leaves and bees, it lives in world space (a spot on the ground and
 * a height above it), stacks by depth with the plants, and its elements are
 * made and moved here, never by React.
 */

const ART = "/figma/garden/ambiance";
/** The three-part flying rig, in art units: where each part sits in an 18 x 12 box with the body down the middle. Each wing hinges on its inner edge, along the body. */
const RIG = {
  width: 18,
  height: 12,
  left: { src: `${ART}/butterfly-wing-left.svg`, x: 2.2, y: 0, width: 8, height: 12, origin: "77% 50%" },
  body: { src: `${ART}/butterfly-body.svg`, x: 7.7, y: 0.5, width: 3, height: 10, origin: "50% 50%" },
  right: { src: `${ART}/butterfly-wing-right.svg`, x: 8.4, y: 0, width: 9, height: 12, origin: "11% 50%" },
};
/** The side-on drawings for sitting: wings closed up, and opened down. */
const SITTING = {
  closed: { src: `${ART}/butterfly-wings-up.svg`, width: 13, height: 12 },
  open: { src: `${ART}/butterfly-wings-down.svg`, width: 18, height: 13 },
};
/**
 * How far the flying rig is tipped back, in degrees, so it lies on a slant
 * like the garden's ground (a little steeper than flat on the ground, which
 * would squash it too much to read).
 */
const FLIGHT_TILT = (Math.acos(0.5 + 0.5 * (TILE_HALF_HEIGHT / TILE_HALF_WIDTH)) * 180) / Math.PI;
/** The wings' swing on each beat, in degrees from flat: a little below on the downstroke, up into a V on the upstroke. */
const WING_DOWN = -15;
const WING_UP = 80;
const GROUND_SQUASH = TILE_HALF_HEIGHT / TILE_HALF_WIDTH;
const EDGE = GRID_BOUNDS.width / 2 + 30;
const SHADOW_OPACITY = 0.12;
const FADE_OUT = 0.8;
/** How long one slow opening of the wings lasts while sitting, in seconds. */
const BASK_LENGTH = 1.1;

/** A plant butterflies can land on: its tips in world pixels as drawn upright, and the spot it sways around. */
type Perch = { id: string; anchor: Point; groundY: number; tips: Point[] };

type Butterfly = {
  /** Positioned and faded in the garden. */
  rig: HTMLDivElement;
  /** Inside the rig: tipped back and turned to the heading, in 3D, so the wings can rise out of it. */
  frame: HTMLDivElement;
  wings: [HTMLImageElement, HTMLImageElement];
  sitting: HTMLDivElement;
  closed: HTMLImageElement;
  open: HTMLImageElement;
  shadow: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  state: "flying" | "sitting";
  /** The plant it is heading for or sitting on (an index into perches), -1 when leaving. */
  plant: number;
  tip: number;
  sitLeft: number;
  nextBask: number;
  baskStart: number;
  visitsLeft: number;
  exitX: number;
  leaving: boolean;
  heading: number;
  flap: number;
  mirror: 1 | -1;
  wander: number;
  age: number;
  presence: number;
  /** Until then it flies free, startled, without steering for its plant. */
  scaredUntil: number;
  /** 0..1: how hard it is working against a gust, eased so the beat speeds up and calms down smoothly. */
  effort: number;
};

const random = (low: number, high: number) => low + Math.random() * (high - low);

function image(src: string, width: number, height: number) {
  const element = document.createElement("img");
  element.alt = "";
  element.decoding = "async";
  element.draggable = false;
  element.src = src;
  Object.assign(element.style, { display: "block", height: `${height}px`, maxWidth: "none", position: "absolute", width: `${width}px` });
  return element;
}

/** A positioned box in the ambiance layer; the loop moves it with transforms. */
function box(width: number, height: number, originY: number) {
  const element = document.createElement("div");
  Object.assign(element.style, {
    height: `${height}px`,
    left: "0px",
    marginLeft: `${-width / 2}px`,
    marginTop: `${-height * originY}px`,
    position: "absolute",
    top: "0px",
    transformOrigin: `50% ${originY * 100}%`,
    width: `${width}px`,
  });
  return element;
}

function perchOf(item: GardenItem): Perch {
  const anchor = tileCenter(item.tile);
  const { art } = item;
  const left = anchor.x - art.anchor.x * art.width;
  const top = anchor.y - art.anchor.y * art.height;
  const tips = art.perches.length
    ? art.perches.map((tip) => ({ x: left + tip.x * art.width, y: top + tip.y * art.height }))
    : [{ x: left + (art.ink.x + art.ink.width / 2) * art.width, y: top + art.ink.y * art.height }];
  return { id: item.id, anchor, groundY: anchor.y, tips };
}

export class ButterflySystem {
  private flock: Butterfly[] = [];
  private perches: Perch[] = [];
  private nextButterfly = 0;
  private extra = 0;

  /** `plantAngle` is how far a plant leans right now, in degrees, so a sitting butterfly rides its branch. */
  constructor(
    private container: HTMLElement,
    private plantAngle: (id: string) => number,
  ) {}

  get count() {
    return this.flock.length;
  }

  setSources(items: GardenItem[]) {
    this.perches = items.map(perchOf);
    for (const butterfly of this.flock) {
      if (butterfly.plant >= this.perches.length) {
        butterfly.state = "flying";
        this.choosePlant(butterfly);
      }
    }
  }

  /** One more butterfly, over the usual count, until it leaves (admin "Butterfly now"). */
  addOne() {
    this.extra += 1;
    this.nextButterfly = 0;
  }

  clear() {
    for (const butterfly of this.flock) {
      butterfly.rig.remove();
      butterfly.sitting.remove();
      butterfly.shadow.remove();
    }
    this.flock = [];
    this.nextButterfly = 0;
    this.extra = 0;
  }

  /** Where a tip is right now, with the plant leaning around the spot it stands on. */
  private tipNow(perch: Perch, tip: number): Point {
    const point = perch.tips[tip] ?? perch.tips[0];
    const radians = (this.plantAngle(perch.id) * Math.PI) / 180;
    const dx = point.x - perch.anchor.x;
    const dy = point.y - perch.anchor.y;
    return {
      x: perch.anchor.x + dx * Math.cos(radians) - dy * Math.sin(radians),
      y: perch.anchor.y + dx * Math.sin(radians) + dy * Math.cos(radians),
    };
  }

  /** Any plant but the one it just left (butterflies wander further than bees). */
  private choosePlant(butterfly: Butterfly) {
    if (this.perches.length === 0) {
      butterfly.plant = -1;
      butterfly.leaving = true;
      return;
    }
    let next = Math.floor(Math.random() * this.perches.length);
    if (next === butterfly.plant && this.perches.length > 1) next = (next + 1) % this.perches.length;
    butterfly.plant = next;
    butterfly.tip = Math.floor(Math.random() * this.perches[next].tips.length);
  }

  private spawn(s: AmbianceSettings) {
    if (this.perches.length === 0) return;
    const scale = ART_TO_WORLD * s.butterflySize;

    const rig = box(RIG.width * scale, RIG.height * scale, 0.5);
    rig.style.opacity = "0";
    // Opacity would flatten 3D on the same element, so the 3D lives one level in.
    const frame = document.createElement("div");
    Object.assign(frame.style, { inset: "0px", position: "absolute", transformStyle: "preserve-3d" });
    rig.append(frame);
    const parts = [RIG.left, RIG.body, RIG.right].map((part) => {
      const element = image(part.src, part.width * scale, part.height * scale);
      Object.assign(element.style, { left: `${part.x * scale}px`, top: `${part.y * scale}px` });
      element.style.transformOrigin = part.origin;
      frame.append(element);
      return element;
    });

    // Sitting: the feet are near the bottom middle of the side-on drawings.
    const sitWidth = SITTING.open.width * scale;
    const sitHeight = SITTING.open.height * scale;
    const sitting = box(sitWidth, sitHeight, 0.9);
    sitting.style.display = "none";
    const closed = image(SITTING.closed.src, SITTING.closed.width * scale, SITTING.closed.height * scale);
    Object.assign(closed.style, { left: `${(sitWidth - SITTING.closed.width * scale) / 2}px`, bottom: `${sitHeight * 0.05}px` });
    const open = image(SITTING.open.src, sitWidth, sitHeight);
    Object.assign(open.style, { left: "0px", top: "0px", display: "none" });
    sitting.append(closed, open);

    const shadow = document.createElement("div");
    shadow.className = "garden-leaf-shadow";
    const shadowWidth = RIG.width * scale * 0.7;
    const shadowHeight = shadowWidth * GROUND_SQUASH;
    Object.assign(shadow.style, { width: `${shadowWidth}px`, height: `${shadowHeight}px`, marginLeft: `${-shadowWidth / 2}px`, marginTop: `${-shadowHeight / 2}px`, opacity: "0" });

    this.container.append(shadow, rig, sitting);

    const side = Math.random() < 0.5 ? -1 : 1;
    const groundTop = GRID_BOUNDS.top + 40;
    const groundBottom = GRID_BOUNDS.top + GRID_BOUNDS.height - 40;
    const butterfly: Butterfly = {
      rig,
      frame,
      wings: [parts[0], parts[2]],
      sitting,
      closed,
      open,
      shadow,
      x: side * EDGE,
      y: random(groundTop, groundBottom),
      z: random(70, 120),
      vx: -side * s.butterflySpeed * 0.6,
      vy: 0,
      vz: 0,
      state: "flying",
      plant: -1,
      tip: 0,
      sitLeft: 0,
      nextBask: 0,
      baskStart: -10,
      visitsLeft: Math.max(1, Math.round(s.butterflyVisits * random(0.6, 1.4))),
      exitX: (Math.random() < 0.5 ? -1 : 1) * (EDGE + 60),
      leaving: false,
      heading: side > 0 ? -90 : 90,
      flap: random(0, Math.PI * 2),
      mirror: Math.random() < 0.5 ? 1 : -1,
      wander: random(0, Math.PI * 2),
      age: 0,
      presence: 1,
      scaredUntil: 0,
      effort: 0,
    };
    this.choosePlant(butterfly);
    this.flock.push(butterfly);
  }

  /** A plant was tapped: butterflies near it fly off or dart away. */
  startle(point: Point, now: number, s: AmbianceSettings) {
    for (const butterfly of this.flock) {
      if (butterfly.state === "sitting") {
        // Judge a sitting one from where it actually is.
        const near = Math.hypot(butterfly.x - point.x, butterfly.y - butterfly.z - point.y) <= s.scareReach;
        if (!near || s.scareReach <= 0) continue;
        this.takeOff(butterfly);
      }
      startle(butterfly, point, now, s);
    }
  }

  private takeOff(butterfly: Butterfly) {
    butterfly.state = "flying";
    butterfly.vz = 25;
    butterfly.visitsLeft -= 1;
    if (butterfly.visitsLeft <= 0) {
      butterfly.leaving = true;
      butterfly.plant = -1;
      if (this.extra > 0) this.extra -= 1;
    } else {
      this.choosePlant(butterfly);
    }
  }

  /** One frame; see LeafSystem.update for `energy`, `shade` and `running`. */
  update(now: number, dt: number, s: AmbianceSettings, energy: number, shade: number, running: boolean, windAt: (x: number) => WindSample) {
    const wanted = s.butterflyCount + this.extra;
    const staying = this.flock.filter((butterfly) => !butterfly.leaving).length;
    if (running && this.perches.length > 0) {
      if (this.nextButterfly === 0) this.nextButterfly = now + random(1, 3);
      if (staying < wanted && now >= this.nextButterfly) {
        this.spawn(s);
        this.nextButterfly = now + random(3, 8);
      }
      let surplus = staying - wanted;
      for (const butterfly of this.flock) {
        if (surplus <= 0) break;
        if (butterfly.leaving) continue;
        if (butterfly.state === "sitting") {
          butterfly.visitsLeft = 1;
          this.takeOff(butterfly);
        } else {
          butterfly.leaving = true;
        }
        surplus -= 1;
      }
    }

    const kept: Butterfly[] = [];
    for (const butterfly of this.flock) {
      butterfly.age += dt;
      const gust = windAt(butterfly.x).gust;
      const perch = butterfly.leaving ? null : this.perches[butterfly.plant];

      if (butterfly.state === "sitting" && perch) {
        const tip = this.tipNow(perch, butterfly.tip);
        butterfly.x = tip.x;
        butterfly.y = perch.groundY + 1;
        butterfly.z = butterfly.y - tip.y;
        butterfly.sitLeft -= dt;
        if (now >= butterfly.nextBask) {
          butterfly.baskStart = now;
          butterfly.nextBask = now + s.butterflyBask * random(0.6, 1.4) + BASK_LENGTH;
        }
        // Done sitting, or blown off by a strong gust.
        if (butterfly.sitLeft <= 0 || !running || (Math.abs(gust) > 0.5 && s.butterflyGustPush > 0)) {
          if (running) this.takeOff(butterfly);
        }
      } else {
        butterfly.state = "flying";
        // Where it is heading: its branch tip, or off past the edge.
        let tx: number;
        let ty: number;
        let tz: number;
        if (perch) {
          const tip = this.tipNow(perch, butterfly.tip);
          tx = tip.x;
          ty = perch.groundY + 1;
          tz = ty - tip.y;
        } else {
          butterfly.leaving = true;
          tx = butterfly.exitX;
          ty = butterfly.y;
          tz = 110;
        }
        const dx = tx - butterfly.x;
        const dy = ty - butterfly.y;
        const dz = tz - butterfly.z;
        const distance = Math.hypot(dx, dy, dz);

        const scared = now < butterfly.scaredUntil;
        if (perch && distance < 2.5 && running && !scared) {
          butterfly.state = "sitting";
          butterfly.sitLeft = s.butterflyRest * random(0.6, 1.4);
          butterfly.nextBask = now + random(0.8, 2);
          butterfly.mirror = Math.random() < 0.5 ? 1 : -1;
          butterfly.vx = butterfly.vy = butterfly.vz = 0;
        } else {
          // Slows as it comes in to land; far off it meanders side to side.
          const speed = s.butterflySpeed * Math.min(1, 0.25 + distance / 40);
          let wantX = (dx / (distance || 1)) * speed;
          let wantY = (dy / (distance || 1)) * speed;
          const wantZ = (dz / (distance || 1)) * speed;
          if (distance > 40) {
            const sway = Math.sin(now * 0.9 + butterfly.wander) * speed * 0.6;
            const ground = Math.hypot(dx, dy) || 1;
            wantX += (-dy / ground) * sway;
            wantY += (dx / ground) * sway * 0.6;
          }
          // Startled, it barely steers, so the dart carries it off.
          const ease = Math.min(1, dt * (scared ? 0.5 : distance < 30 ? 5 : 2));
          butterfly.vx += (wantX - butterfly.vx) * ease;
          butterfly.vy += (wantY - butterfly.vy) * ease;
          butterfly.vz += (wantZ - butterfly.vz) * ease;
          butterfly.x += (butterfly.vx + gust * s.butterflyGustPush) * dt;
          butterfly.y += butterfly.vy * dt;
          butterfly.z = Math.max(4, butterfly.z + butterfly.vz * dt);
        }
      }

      if (butterfly.leaving && !worldToTile({ x: butterfly.x, y: butterfly.y })) butterfly.presence -= dt / FADE_OUT;
      if (butterfly.presence <= 0 || (butterfly.leaving && Math.abs(butterfly.x) > EDGE + 60)) {
        butterfly.rig.remove();
        butterfly.sitting.remove();
        butterfly.shadow.remove();
        continue;
      }
      kept.push(butterfly);

      const opacity = Math.min(1, butterfly.age / 0.8) * butterfly.presence * energy * shade;
      const sitting = butterfly.state === "sitting";
      butterfly.rig.style.display = sitting ? "none" : "block";
      butterfly.sitting.style.display = sitting ? "block" : "none";

      if (sitting && perch) {
        const basking = now - butterfly.baskStart < BASK_LENGTH && now - butterfly.baskStart > BASK_LENGTH * 0.2;
        butterfly.closed.style.display = basking ? "none" : "block";
        butterfly.open.style.display = basking ? "block" : "none";
        // In front of its own plant, leaning with it.
        butterfly.sitting.style.zIndex = String(depthOrder(perch.groundY) + 1);
        butterfly.sitting.style.transform = `translate(${butterfly.x.toFixed(2)}px, ${(butterfly.y - butterfly.z).toFixed(2)}px) rotate(${this.plantAngle(perch.id).toFixed(2)}deg) scale(${butterfly.mirror}, 1)`;
        butterfly.sitting.style.opacity = opacity.toFixed(3);
        butterfly.shadow.style.opacity = "0";
      } else {
        // Face the way it flies over the ground (0° is up the screen), turning
        // smoothly. The body drawing's head is at its bottom, so the rig is
        // turned half round on top of the heading.
        if (Math.hypot(butterfly.vx, butterfly.vy) > 3) {
          const target = (Math.atan2(butterfly.vx, -butterfly.vy) * 180) / Math.PI;
          const turn = ((target - butterfly.heading + 540) % 360) - 180;
          butterfly.heading += turn * Math.min(1, dt * 6);
        }
        // Wing beats: quick, with the odd glide where the wings stay open.
        // In a gust it works harder to hold steady: faster beats, no gliding.
        butterfly.effort += (Math.min(1, Math.abs(gust)) - butterfly.effort) * Math.min(1, dt * 3);
        const glide = butterfly.effort < 0.2 && Math.sin(now * 0.7 + butterfly.wander) > 0.85 ? 0.25 : 1;
        butterfly.flap += 2 * Math.PI * s.butterflyFlap * glide * (1 + s.butterflyGustFlap * butterfly.effort) * dt;
        const lift = 0.5 - 0.5 * Math.cos(butterfly.flap);
        const angle = WING_DOWN + (WING_UP - WING_DOWN) * lift;
        butterfly.wings[0].style.transform = `rotateY(${angle.toFixed(1)}deg)`;
        butterfly.wings[1].style.transform = `rotateY(${(-angle).toFixed(1)}deg)`;
        // Each downstroke lifts the body; it sinks back as the wings go up.
        const bob = -s.butterflyBob * 0.5 * (1 + Math.cos(butterfly.flap)) * glide;
        // How wide the wings look from above, for the shadow.
        const spread = Math.max(0.2, Math.cos((angle * Math.PI) / 180));

        butterfly.rig.style.zIndex = String(depthOrder(butterfly.y));
        butterfly.rig.style.transform = `translate(${butterfly.x.toFixed(2)}px, ${(butterfly.y - butterfly.z + bob).toFixed(2)}px)`;
        butterfly.frame.style.transform = `rotateX(${FLIGHT_TILT.toFixed(1)}deg) rotate(${(butterfly.heading + 180).toFixed(1)}deg)`;
        butterfly.rig.style.opacity = opacity.toFixed(3);
        butterfly.shadow.style.transform = `translate(${butterfly.x.toFixed(2)}px, ${butterfly.y.toFixed(2)}px) scale(${(0.4 + 0.6 * spread).toFixed(3)}, 1)`;
        butterfly.shadow.style.opacity = (SHADOW_OPACITY * opacity * (1 - Math.min(1, butterfly.z / 160))).toFixed(3);
      }
    }
    this.flock = kept;
    if (!running && energy === 0) this.clear();
  }
}
