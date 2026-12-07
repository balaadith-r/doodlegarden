"use client";

import Image from "next/image";
import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import { inventory, svgDataUrl } from "../_inventory/inventory";
import { rarityEngine } from "../_rarity/engine";
import { packStrokes } from "./packed";
import { pendingReveal } from "../_rarity/pending-reveal";
import { diamondPoints, gridToWorld, TILE_HALF_HEIGHT } from "../_garden/geometry";
import { ANCHOR, BOX, DRAWING_TO_WORLD, drawingToSvg, hasInk, INK, inkBounds, isBigEnough, PEN_WIDTH, strokePath, strokesMarkup, type Stroke, type Tool } from "./drawing";
import { INVENTORY_MAX } from "../_inventory/inventory-limit";
import { DAILY_LIMITS, limitLeft, useLimitLeft } from "../_lib/daily-limits";
import { ADMIN_TOOLS } from "../_admin/admin";
import { LuckAdminBar } from "../_admin/luck-admin-bar";
import { useStrokeInput } from "./stroke-input";

// Long enough for a fun name, short enough to fit one line on a card.
const NAME_LIMIT = 20;

// The drawing stage shows the blue box plus the guide tile, which pokes out
// past the box. Positions are from the Figma design, relative to the box.
const TILE = { x: 46.913 - 79.11, y: 362.871 - 255.57, width: 308.174, height: 171.014 };
const STAGE = { x: TILE.x, y: 0, width: TILE.width, height: TILE.y + TILE.height };

function DrawingStage({ strokes, tool, locked, onCommit }: { strokes: Stroke[]; tool: Tool; locked: boolean; onCommit: (segments: Stroke[]) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const { live, handlers } = useStrokeInput(svgRef, BOX, tool, onCommit);
  // Mask and clip ids must be unique on the page and valid inside url(#...).
  const idPrefix = useId().replace(/[^a-zA-Z0-9]/g, "");
  const clipId = `${idPrefix}clip`;

  const committed = useMemo(() => strokesMarkup(strokes, `${idPrefix}c`), [strokes, idPrefix]);
  // A live eraser stroke has to mask what is under it, so it is drawn through
  // the full markup. Live pen strokes are cheap plain paths on top.
  const erasingLive = live.length > 0 && live[0].tool === "eraser";
  const markup = erasingLive ? strokesMarkup([...strokes, ...live], `${idPrefix}l`) : committed;

  return (
    <svg
      aria-label="Drawing area"
      className={tool === "eraser" ? "drawing-stage is-erasing" : "drawing-stage"}
      {...(locked ? {} : handlers)}
      ref={svgRef}
      role="img"
      viewBox={`${STAGE.x} ${STAGE.y} ${STAGE.width} ${STAGE.height}`}
    >
      <defs>
        <clipPath id={clipId}>
          <rect height={BOX.height} width={BOX.width} />
        </clipPath>
      </defs>
      <image height={TILE.height} href="/figma/plant-new/tile.svg" width={TILE.width} x={TILE.x} y={TILE.y} />
      <g clipPath={`url(#${clipId})`}>
        <g dangerouslySetInnerHTML={{ __html: markup }} />
        {erasingLive
          ? null
          : live.map((segment, index) => (
              <path
                d={strokePath(segment.points)}
                fill="none"
                key={index}
                stroke={INK}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={PEN_WIDTH}
              />
            ))}
      </g>
      <image height={BOX.height} href="/figma/plant-new/hitbox.svg" width={BOX.width} x={0} y={0} />
    </svg>
  );
}

// Preview: a 3 x 3 patch of garden tiles at garden proportions, with the plant
// standing on the middle tile exactly as it will in the garden.
const PREVIEW_TILES = 3;
const PREVIEW_PLANT = { width: BOX.width * DRAWING_TO_WORLD, height: BOX.height * DRAWING_TO_WORLD };

function previewLines() {
  let d = "";
  for (let k = 0; k <= PREVIEW_TILES; k++) {
    const a = gridToWorld(k, 0);
    const b = gridToWorld(k, PREVIEW_TILES);
    const c = gridToWorld(0, k);
    const e = gridToWorld(PREVIEW_TILES, k);
    d += `M${a.x} ${a.y}L${b.x} ${b.y}M${c.x} ${c.y}L${e.x} ${e.y}`;
  }
  return d;
}

function PlantPreview({ strokes }: { strokes: Stroke[] }) {
  const src = useMemo(() => svgDataUrl(drawingToSvg(strokes)), [strokes]);
  const center = gridToWorld(1.5, 1.5);
  const top = Math.min(0, center.y - ANCHOR.y * DRAWING_TO_WORLD) - 8;
  const half = PREVIEW_TILES * gridToWorld(1, 0).x;
  const bottom = PREVIEW_TILES * 2 * TILE_HALF_HEIGHT + 4;

  return (
    <svg aria-label="Preview of the plant in a garden" className="drawing-stage drawing-preview" role="img" viewBox={`${-half - 4} ${top} ${half * 2 + 8} ${bottom - top}`}>
      <path d={previewLines()} fill="none" stroke={INK} strokeLinecap="round" strokeWidth={1} />
      <polygon fill="rgb(62 62 62 / 0.08)" points={diamondPoints(1, 1, 2, 2)} />
      <image
        height={PREVIEW_PLANT.height}
        href={src}
        width={PREVIEW_PLANT.width}
        x={center.x - ANCHOR.x * DRAWING_TO_WORLD}
        y={center.y - ANCHOR.y * DRAWING_TO_WORLD}
      />
    </svg>
  );
}

export function PlantCreator() {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  // Each entry is the drawing as it was before one action, so undo also
  // brings back a cleared drawing.
  const [history, setHistory] = useState<Stroke[][]>([]);
  const [tool, setTool] = useState<Tool>("pen");
  const [previewing, setPreviewing] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);

  const plantsToday = useLimitLeft("plants");
  // Until the account and its plants have loaded, a new plant would have
  // nowhere to go (and the limit isn't known yet), so Create waits (TODO 86).
  const loaded = inventory.useLoaded();
  // Dots and tiny scribbles can't be created (MIN_DRAWING), and there's a
  // generous daily limit (DAILY_LIMITS), both so rolls can't be farmed.
  // Either one shows a note under the greyed Create.
  const limitReached = loaded && plantsToday.left <= 0;
  // At the cap of originals (INVENTORY_MAX), no more until one is deleted. Nursery copies don't count.
  const originals = inventory.useValue().filter((plant) => plant.artist === null).length;
  const full = loaded && originals >= INVENTORY_MAX;
  const tooSmall = hasInk(strokes) && !isBigEnough(strokes);
  const [failed, setFailed] = useState(false);
  const readyToCreate = isBigEnough(strokes) && name.trim().length > 0;
  const note = full
    ? `Inventory full (${INVENTORY_MAX} of your own plants), delete one to make room`
    : limitReached
    ? `Daily limit of ${DAILY_LIMITS.plants} plants reached`
    : tooSmall
      ? "Plant too small"
      : failed
        ? "Couldn't save, try again"
        : readyToCreate && !loaded
          ? "Loading your plants..."
          : null;
  const canCreate = readyToCreate && loaded && !full && !creating && plantsToday.left > 0;
  // While the plant is being made (a server call for players), nothing can
  // change: strokes drawn now would be wiped, and Discard couldn't stop it.
  const editingLocked = previewing || creating;

  // There is nothing to erase on an empty canvas, so emptying it (by erasing,
  // undoing or clearing) also puts the pen back in hand.
  function showDrawing(next: Stroke[]) {
    setStrokes(next);
    if (!hasInk(next)) setTool("pen");
  }

  function commit(segments: Stroke[]) {
    setHistory((current) => [...current, strokes]);
    showDrawing([...strokes, ...segments]);
  }

  function undo() {
    if (history.length === 0) return;
    showDrawing(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  }

  function clear() {
    if (strokes.length === 0) return;
    setHistory((current) => [...current, strokes]);
    showDrawing([]);
  }

  // Next.js keeps this page's state when navigating away (Cache Components
  // hides routes instead of unmounting them), so a finished or discarded
  // drawing has to be cleared by hand. Leaving any other way keeps the draft.
  function reset() {
    setStrokes([]);
    setHistory([]);
    setTool("pen");
    setPreviewing(false);
    setName("");
  }

  // The rarity is decided here, once, and saved with the plant. The page then
  // moves on to the reveal, which only shows what was rolled.
  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!canCreate || !inventory.isLoaded()) return;
    if (limitLeft("plants").left <= 0) return;
    setCreating(true);
    setFailed(false);
    try {
      // Saved as packed strokes; the SVG is rebuilt from them exactly.
      const plant = await rarityEngine.create({ name: name.trim(), drawing: packStrokes(strokes), bounds: inkBounds(strokes) });
      reset();
      pendingReveal.set(plant.id);
    } catch {
      // Couldn't save (offline, say): the drawing stays put and Create can be
      // pressed again.
      setFailed(true);
    } finally {
      setCreating(false);
    }
  }

  return (
    <form className="plant-creator" onSubmit={create}>
      <div className="creator-instructions">
        <p>Draw within the blue box</p>
        <p className="creator-dot-line">
          <Image alt="Blue dot" className="creator-dot" height={5.45876} src="/figma/plant-new/center-dot.svg" width={5.45876} />
          is the center of the tile
        </p>
        <p>And give it a nice name</p>
      </div>

      <div className="creator-stage">
        {previewing ? <PlantPreview strokes={strokes} /> : <DrawingStage locked={creating} onCommit={commit} strokes={strokes} tool={tool} />}
      </div>

      <div className="creator-tools" role="toolbar" aria-label="Drawing tools">
        <button aria-label="Undo" className="creator-button creator-icon-button" disabled={editingLocked || history.length === 0} onClick={undo} type="button">
          <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
        </button>
        <button
          aria-label="Eraser"
          aria-pressed={tool === "eraser"}
          className="creator-button creator-icon-button"
          disabled={editingLocked || !hasInk(strokes)}
          onClick={() => setTool(tool === "eraser" ? "pen" : "eraser")}
          type="button"
        >
          <Image alt="" height={20} src="/figma/plant-new/eraser.svg" width={20} />
        </button>
        <button aria-label="Clear drawing" className="creator-button creator-icon-button" disabled={editingLocked || strokes.length === 0} onClick={clear} type="button">
          <Image alt="" height={17} src="/figma/plant-new/trash.svg" width={15.5} />
        </button>
        <button
          aria-pressed={previewing}
          className="creator-button creator-text-button"
          disabled={creating || (!previewing && !hasInk(strokes))}
          onClick={() => setPreviewing(!previewing)}
          type="button"
        >
          {previewing ? "Edit" : "Preview"}
        </button>
      </div>

      <label className="creator-name">
        <span className="sr-only">Plant name</span>
        <input maxLength={NAME_LIMIT} onChange={(event) => setName(event.target.value)} placeholder="Give it a name..." readOnly={creating} type="text" value={name} />
        <span aria-live="polite" className="creator-count">
          {name.length}/{NAME_LIMIT}
        </span>
      </label>

      <div className="creator-actions">
        {/* There is no back button, so Discard is the way home. */}
        <Link
          aria-disabled={creating}
          className="creator-button creator-text-button creator-discard"
          href="/"
          onClick={(event) => (creating ? event.preventDefault() : reset())}
          tabIndex={creating ? -1 : undefined}
        >
          Discard
        </Link>
        <button className="creator-button creator-text-button creator-create" disabled={!canCreate} type="submit">
          Create
        </button>
        <Image alt="" className="creator-flower" height={104.99} src="/figma/plant-new/create-flower.svg" width={61.9205} />
        <p aria-live="polite" className="creator-note">
          {note}
        </p>
      </div>
      {ADMIN_TOOLS ? <LuckAdminBar /> : null}
    </form>
  );
}
