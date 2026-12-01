import type { CSSProperties } from "react";
import { BOX, type Bounds } from "../_drawing/drawing";
import { plantImageUrl, svgDataUrl, type InventoryPlant } from "./inventory";
import { RARITY_LABELS } from "../_rarity/rarity";

// The drawing frame on a card, in Figma pixels. The ink is fitted into the
// middle of it with some air around, and never enlarged past its drawn size,
// so a tiny doodle stays a tiny doodle.
const FRAME = { width: 176, height: 111.012 };
const FIT = { width: FRAME.width * 0.9, height: FRAME.height * 0.8 };

type Size = { width: number; height: number };

/**
 * Places the whole drawing so its ink sits centred in a frame, scaled down to
 * fit inside `fit` (the whole frame by default) but never enlarged.
 */
export function inkFraming(bounds: Bounds, frame: Size, fit: Size = frame): CSSProperties {
  const scale = Math.min(fit.width / bounds.width, fit.height / bounds.height, 1);
  const left = frame.width / 2 - (bounds.x + bounds.width / 2) * scale;
  const top = frame.height / 2 - (bounds.y + bounds.height / 2) * scale;
  // Percentages of the frame, so it can scale on small screens.
  return {
    height: `${((BOX.height * scale) / frame.height) * 100}%`,
    left: `${(left / frame.width) * 100}%`,
    top: `${(top / frame.height) * 100}%`,
    width: `${((BOX.width * scale) / frame.width) * 100}%`,
  };
}

/** What a card needs: an inventory plant or a Nursery listing. */
export type CardPlant = Pick<InventoryPlant, "name" | "svg" | "bounds" | "rarity" | "artist" | "signature">;

/**
 * One plant as a card: drawing, name, rarity, who drew it and their
 * signature. Built from spans so it can sit inside a button. The player's own
 * plants say `ownLabel` where other artists' say their name: "Original" in
 * the Inventory, "You" in the Nursery.
 */
export function PlantCard({ ownLabel = "Original", plant }: { ownLabel?: string; plant: CardPlant }) {
  return (
    <span className="plant-card">
      <span className="plant-card-frame">
        {/* A data URL of the player's own drawing; nothing for next/image to optimise. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" className="plant-card-art" draggable={false} src={plantImageUrl(plant)} style={inkFraming(plant.bounds, FRAME, FIT)} />
      </span>
      <span className="plant-card-name">“{plant.name}”</span>
      <span className="plant-card-details">
        <span className="plant-card-rarity">
          Rarity: <span className={`rarity-mark rarity-${plant.rarity}`}>{RARITY_LABELS[plant.rarity]}</span>
        </span>
        <span className="plant-card-artist">{plant.artist ?? ownLabel}</span>
        {/* Reserved for the artist's signature from their account settings. */}
        <span className="plant-card-signature">
          {plant.signature ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt={`${plant.artist ?? "Your"} signature`} src={svgDataUrl(plant.signature)} />
          ) : null}
        </span>
      </span>
    </span>
  );
}

/**
 * The "owned card" (TODO 62): a greyed-out card tapped to say why it's greyed.
 * The same card with everything inside taken out and one word in the middle.
 */
export function OwnedCard({ label }: { label: string }) {
  return (
    <div className="plant-card owned-card">
      <span>{label}</span>
    </div>
  );
}
