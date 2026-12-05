"use client";

import { inkBounds, BOX, ANCHOR, type Stroke } from "../_drawing/drawing";
import { packStrokes } from "../_drawing/packed";
import { newId, readInventory } from "../_inventory/inventory";
import { adminNursery, type NurseryListing } from "../_nursery/nursery";
import { RARITIES } from "../_rarity/rarity";
import { ADMIN_TOOLS } from "./admin";

const NAMES = ["frenzy bush", "telsa leaf", "cottonball", "twopiece", "A", "Aplaantnameofsize20", "sprig", "moss boss", "lil fern", "wobbly", "sunday stem", "leafy mcleaf"];
const ARTISTS = ["Sam", "Wendy", "John", "Someonesnameisbig123", "Priya", "Kai", "momo"];

function pick<T>(list: readonly T[]) {
  return list[Math.floor(Math.random() * list.length)];
}

const clampX = (x: number) => Math.min(BOX.width - 3, Math.max(3, x));
const clampY = (y: number) => Math.min(BOX.height - 3, Math.max(3, y));

/** A quick random doodle of a plant: a few stems with leaves, sometimes a flower on top. */
function fakeDoodle(): Stroke[] {
  const strokes: Stroke[] = [];
  const stems = 1 + Math.floor(Math.random() * 3);
  for (let s = 0; s < stems; s++) {
    const height = 80 + Math.random() * 80;
    const lean = (Math.random() - 0.5) * 70;
    const phase = Math.random() * 6;
    const stemAt = (t: number) => ({ x: ANCHOR.x + lean * t * t + Math.sin(t * 3 + phase) * 5, y: ANCHOR.y - height * t });
    const stem: number[] = [];
    for (let i = 0; i <= 10; i++) {
      const point = stemAt(i / 10);
      stem.push(clampX(point.x), clampY(point.y));
    }
    strokes.push({ tool: "pen", points: stem });

    const leaves = 2 + Math.floor(Math.random() * 3);
    for (let l = 0; l < leaves; l++) {
      const base = stemAt(0.3 + Math.random() * 0.55);
      const side = l % 2 === 0 ? 1 : -1;
      const length = 22 + Math.random() * 22;
      const angle = 0.3 + Math.random() * 0.6;
      const axis = { x: side * Math.cos(angle), y: -Math.sin(angle) };
      const across = { x: -axis.y, y: axis.x };
      const width = length * 0.28;
      const leaf: number[] = [];
      for (const edge of [1, -1]) {
        for (let i = 0; i <= 8; i++) {
          const u = edge === 1 ? i / 8 : 1 - i / 8;
          const bulge = Math.sin(Math.PI * u) * width * edge;
          leaf.push(clampX(base.x + axis.x * length * u + across.x * bulge), clampY(base.y + axis.y * length * u + across.y * bulge));
        }
      }
      strokes.push({ tool: "pen", points: leaf });
    }

    if (Math.random() < 0.5) {
      const tip = stemAt(1);
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        const centre = { x: tip.x + Math.cos(a) * 8, y: tip.y + Math.sin(a) * 8 };
        const petal: number[] = [];
        for (let i = 0; i <= 12; i++) {
          const b = (i / 12) * Math.PI * 2;
          petal.push(clampX(centre.x + Math.cos(b) * 6), clampY(centre.y + Math.sin(b) * 6));
        }
        strokes.push({ tool: "pen", points: petal });
      }
    }
  }
  return strokes;
}

/** Listings "donated by other artists", for testing the Nursery before there are other players. */
function addFakeListings(count: number) {
  if (!ADMIN_TOOLS) return;
  // Half reuse drawings from this browser's inventory (when there are any),
  // so the cards look like real doodles; the rest are random ones.
  const drawings = readInventory();
  const now = Date.now();
  const listings: NurseryListing[] = Array.from({ length: count }, (_, index) => {
    const reuse = drawings.length > 0 && Math.random() < 0.5 ? pick(drawings) : null;
    const strokes = reuse ? null : fakeDoodle();
    return {
      id: newId(),
      name: pick(NAMES),
      drawing: reuse ? reuse.drawing : packStrokes(strokes!),
      bounds: reuse ? reuse.bounds : inkBounds(strokes!),
      rarity: pick(RARITIES),
      artist: pick(ARTISTS),
      donatedAt: now - (index + 1) * 60_000 - Math.floor(Math.random() * 30_000),
    };
  });
  adminNursery.update((current) => [...current, ...listings]);
}

/**
 * Admin tools on the Nursery (only rendered when ADMIN_TOOLS is on): fill it
 * with test listings from made-up artists, or empty it.
 */
export function NurseryAdminBar() {
  return (
    <details className="admin-bar admin-nursery">
      <summary className="admin-bar-title">Admin · Nursery</summary>
      <div className="admin-panel-body">
        <button className="admin-bar-button" onClick={() => addFakeListings(6)} type="button">
          Add 6 fake listings
        </button>
        <button className="admin-bar-button admin-bar-button-plain" onClick={() => adminNursery.set([])} type="button">
          Empty the Nursery
        </button>
      </div>
    </details>
  );
}
