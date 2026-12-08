"use client";

import Image from "next/image";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  cameraTransform,
  clamp,
  clampCamera,
  distance,
  fittedCamera,
  MAX_SCALE,
  midpoint,
  minScale,
  screenToWorld,
  zoomAt,
  type Camera,
  type Size,
} from "./camera";
import { inventoryArt, useInventory, type InventoryPlant } from "../_inventory/inventory";
import { ANCHOR, BOX, DRAWING_TO_WORLD } from "../_drawing/drawing";
import { InventoryView } from "../_inventory/inventory-view";
import { useResetOnLeave } from "../_lib/reset-on-leave";
import { dataOwner } from "../_lib/stores";
import type { GardenItem } from "./garden-data";
import { depthOrder, OVER_GARDEN, sameTile, tileCenter, tileDepth, tileKey, worldToTile, type GardenTile, type Point } from "./geometry";
import { FenceLayer } from "./fence-layer";
import { GridLayer } from "./grid-layer";
import { pendingPlant, plantOnTile, stashTile, usePlacements } from "./layout";
import { useAmbiance } from "./ambiance";
import { visiting, type VisitedGarden } from "./visit";
import { hintDismissedFlag } from "./stored-flag";
import { ADMIN_TOOLS } from "../_admin/admin";
import { AmbianceAdminPanel } from "../_admin/ambiance-admin-panel";

// How far a pointer may move, in screen px, and still count as a tap.
const TAP_SLOP = 8;

type Pinch = { camera: Camera; distance: number; midpoint: Point };
type Tap = { pointerId: number; start: Point };

// Extra reach around a plant's drawing, in screen px, so thin strokes are easy
// to tap outside edit mode.
const PLANT_TAP_SLOP = 10;

function applyCamera(world: HTMLElement, camera: Camera, fitScale: number) {
  world.style.transform = cameraTransform(camera);
  // Lets UI placed in the world, such as the tags under a selected plant, size
  // itself against the zoom: --zoom is the current scale, --fit-zoom the
  // starting view's.
  world.style.setProperty("--zoom", String(camera.scale));
  world.style.setProperty("--fit-zoom", String(fitScale));
}

/** Keeps the garden's pan, pinch and taps away from UI laid over it. */
function stopPropagation(event: React.SyntheticEvent) {
  event.stopPropagation();
}

/** Where a plant's art sits in the world: its anchor on the tile centre. */
function spriteOrigin(item: GardenItem): Point {
  const base = tileCenter(item.tile);
  return { x: base.x - item.art.anchor.x * item.art.width, y: base.y - item.art.anchor.y * item.art.height };
}

/** Nearer tiles (higher column + row) are drawn later, over the plants behind. */
/** Whether a world point is on a plant's drawing (its ink's box), give or take `slop`. */
function inkContains(item: GardenItem, point: Point, slop: number) {
  const origin = spriteOrigin(item);
  const { height, ink, width } = item.art;
  const left = origin.x + ink.x * width;
  const top = origin.y + ink.y * height;
  return point.x >= left - slop && point.x <= left + ink.width * width + slop && point.y >= top - slop && point.y <= top + ink.height * height + slop;
}

/**
 * The plant whose drawing is at a world point. A tap right on a drawing wins,
 * the one in front where drawings overlap. The extra reach around drawings
 * (`slop`) only counts where it belongs to a single plant: where two plants'
 * reaches overlap, only their actual drawings can be tapped.
 */
function plantAt(items: GardenItem[], point: Point, slop: number) {
  let hit: GardenItem | null = null;
  for (const item of items) {
    if (inkContains(item, point, 0) && (!hit || drawOrder(item, hit) > 0)) hit = item;
  }
  if (hit) return hit;
  const near = items.filter((item) => inkContains(item, point, slop));
  return near.length === 1 ? near[0] : null;
}

function drawOrder(a: GardenItem, b: GardenItem) {
  return tileDepth(a.tile) - tileDepth(b.tile) || a.tile.column - b.tile.column;
}

function PlantSprite({ item, dimmed }: { item: GardenItem; dimmed: boolean }) {
  const origin = spriteOrigin(item);
  const { anchor, height, width } = item.art;
  // Stacked by how far down the ground it stands, shared with the drifting
  // leaves, so a leaf behind a plant is drawn behind it.
  const zIndex = depthOrder(tileCenter(item.tile).y);
  return (
    // Plants are plain images positioned in world pixels; the camera transform
    // scales them, so they never re-render while panning or zooming.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={item.art.alt}
      className={dimmed ? "garden-plant is-dimmed" : "garden-plant"}
      // The ambiance (useAmbiance) finds the plant by this and sways it
      // around the spot it stands on.
      data-plant-id={item.id}
      draggable={false}
      height={height}
      src={item.art.src}
      style={{ height, left: origin.x, top: origin.y, transformOrigin: `${anchor.x * 100}% ${anchor.y * 100}%`, width, zIndex }}
      width={width}
    />
  );
}

/**
 * The selected plant's name, on its rarity colour, and its owner, just under
 * the plant's drawing box. They live in the world so they follow the plant.
 * They are sized to the garden: 20px (the owner line on an inventory card)
 * at full size, so they keep the same size next to the plants on any screen,
 * with a readable minimum (see .garden-tags).
 */
/** How far a plant's art reaches below the tile centre it stands on (its anchor). */
const ART_BELOW_ANCHOR = (BOX.height - ANCHOR.y) * DRAWING_TO_WORLD;

/** Under a selected plant: its edit buttons (in edit mode), then its name and owner. */
function PlantTags({ item, plant, children }: { item: GardenItem; plant: InventoryPlant; children?: ReactNode }) {
  const origin = spriteOrigin(item);
  return (
    // Stacked over every plant and leaf, which stack by depth (depthOrder).
    <div className="garden-tags" style={{ left: origin.x + item.art.width / 2, top: origin.y + item.art.height, zIndex: OVER_GARDEN }}>
      {children}
      <span className={`garden-tag rarity-mark rarity-${plant.rarity}`}>“{plant.name}”</span>
      <span className="garden-tag garden-tag-owner">{plant.artist ?? "Original"}</span>
    </div>
  );
}

/**
 * `focusId` is the selected plant; every other plant fades back.
 * While a plant from "Use" waits for a tile, they all do.
 */
const PlantLayer = memo(function PlantLayer({ items, focusId, dimAll }: { items: GardenItem[]; focusId: string | null; dimAll: boolean }) {
  const sorted = useMemo(() => [...items].sort(drawOrder), [items]);

  return (
    <div className="garden-plants">
      {sorted.map((item) => (
        <PlantSprite dimmed={dimAll || (focusId !== null && item.id !== focusId)} item={item} key={item.id} />
      ))}
    </div>
  );
});

/**
 * The garden. Your own by default; given `visit`, someone else's, look only:
 * pan, zoom and tap a plant for its tags, but no edit mode (TODO 69, 79).
 */
export function GardenCanvas({ visit }: { visit?: VisitedGarden } = {}) {
  const canvasRef = useRef<HTMLElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef<Size>({ width: 0, height: 0 });
  const cameraRef = useRef<Camera>({ scale: 1, x: 0, y: 0 });
  const frameRef = useRef(0);
  const hasInteractedRef = useRef(false);
  const pointersRef = useRef(new Map<number, Point>());
  const pinchRef = useRef<Pinch | null>(null);
  const tapRef = useRef<Tap | null>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const ambianceLayerRef = useRef<HTMLDivElement>(null);

  const [editing, setEditing] = useState(false);
  const [hoverTile, setHoverTile] = useState<GardenTile | null>(null);
  /**
   * The tapped tile. In edit mode it can be empty or planted and stays
   * highlighted; outside edit mode only planted tiles are selected, to show
   * that plant's name and owner.
   */
  const [selectedTile, setSelectedTile] = useState<GardenTile | null>(null);
  /** The tile a plant is being chosen for, while the inventory is open. */
  const [pickerTile, setPickerTile] = useState<GardenTile | null>(null);
  const hintDismissed = hintDismissedFlag.useValue();
  const ownPlants = useInventory();
  const ownPlacements = usePlacements();
  const ownPendingId = pendingPlant.useValue();
  const plants = visit ? visit.plants : ownPlants;
  const placements = visit ? visit.placements : ownPlacements;
  const pendingId = visit ? null : ownPendingId;

  // Your own garden showing ends any visit, so Home leads here again.
  useEffect(() => {
    if (!visit) visiting.set(null);
  }, [visit]);

  const items = useMemo(() => {
    const byId = new Map(plants.map((plant) => [plant.id, plant]));
    return placements.flatMap(({ plantId, tile }): GardenItem[] => {
      const plant = byId.get(plantId);
      return plant ? [{ id: tileKey(tile), plantId, tile, art: inventoryArt(plant) }] : [];
    });
  }, [plants, placements]);

  // A plant chosen with "Use" on the Inventory page waits here for a tile.
  // That also opens edit mode, and the next tile tapped gets it.
  const placingPlant = pendingId ? (plants.find((plant) => plant.id === pendingId) ?? null) : null;
  const isEditing = editing || placingPlant !== null;
  const isGuest = dataOwner.useValue() === "guest";
  const activeTile = placingPlant ? null : selectedTile;
  const selectedItem = activeTile ? (items.find((item) => sameTile(item.tile, activeTile)) ?? null) : null;
  const selectedPlant = selectedItem ? (plants.find((plant) => plant.id === selectedItem.plantId) ?? null) : null;

  // Swaying, breathing, wind, drifting leaves and bees. All of it eases still
  // in edit mode. Selecting a plant outside it does not stop anything: the
  // other plants, the leaves and the bees fade back but keep moving.
  const motion = useAmbiance(worldRef, ambianceLayerRef, items, !isEditing, selectedItem !== null || placingPlant !== null, isEditing ? null : (selectedItem?.id ?? null));

  // The camera lives in a ref and is written to the DOM at most once per
  // frame. Panning and zooming never re-render React.
  // Reset only shows once the view has moved from where it started; it fades
  // out again at the starting view. Set straight on the button, like the
  // camera, so panning never re-renders React.
  const syncResetButton = useCallback(() => {
    const button = resetRef.current;
    if (!button) return;
    const start = fittedCamera(sizeRef.current);
    const camera = cameraRef.current;
    const atStart = Math.abs(camera.scale - start.scale) < 0.001 && Math.abs(camera.x - start.x) < 0.5 && Math.abs(camera.y - start.y) < 0.5;
    button.toggleAttribute("data-at-start", atStart);
    button.disabled = atStart;
  }, []);

  const setCamera = useCallback(
    (next: Camera) => {
      cameraRef.current = clampCamera(next, sizeRef.current);
      if (frameRef.current) return;
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = 0;
        if (worldRef.current) applyCamera(worldRef.current, cameraRef.current, fittedCamera(sizeRef.current).scale);
        syncResetButton();
      });
    },
    [syncResetButton],
  );

  // The first pan or zoom stops the camera refitting on resize and retires
  // the how-to hint for good.
  const markInteracted = useCallback(() => {
    if (hasInteractedRef.current) return;
    hasInteractedRef.current = true;
    if (!hintDismissedFlag.get()) hintDismissedFlag.set(true);
  }, []);

  /** Client coordinates to screen coordinates measured from the canvas centre. */
  const canvasPoint = useCallback((clientX: number, clientY: number): Point => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return { x: clientX - (bounds.left + bounds.width / 2), y: clientY - (bounds.top + bounds.height / 2) };
  }, []);

  /**
   * The tile under a screen point. Taps and hovers only ever go by tile, never
   * by a plant's drawing, which rises over the tiles behind it and would make
   * them hard to reach.
   */
  const tileAt = (point: Point) => worldToTile(screenToWorld(point, cameraRef.current));

  const updateHover = (tile: GardenTile | null) => {
    setHoverTile((current) => (sameTile(current, tile) ? current : tile));
  };

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const world = worldRef.current;
    if (!canvas || !world) return;

    // Fit before the first paint. The world stays hidden until this runs, so
    // a phone never flashes the server-rendered, unfitted grid. This also
    // re-runs when Next.js shows this page again. Leaving usually resets the
    // camera, so it refits; after a trip to the Inventory page mid-edit, the
    // camera the viewer moved is kept, just re-clamped.
    const bounds = canvas.getBoundingClientRect();
    sizeRef.current = { width: bounds.width, height: bounds.height };
    cameraRef.current = hasInteractedRef.current ? clampCamera(cameraRef.current, sizeRef.current) : fittedCamera(sizeRef.current);
    applyCamera(world, cameraRef.current, fittedCamera(sizeRef.current).scale);
    syncResetButton();
    world.dataset.ready = "";

    // Watches the canvas itself, so it also catches changes that are not
    // window resizes, such as the header reflowing once its font loads.
    const observer = new ResizeObserver(([entry]) => {
      sizeRef.current = { width: entry.contentRect.width, height: entry.contentRect.height };
      setCamera(hasInteractedRef.current ? cameraRef.current : fittedCamera(sizeRef.current));
    });
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [setCamera, syncResetButton]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function handleWheel(event: WheelEvent) {
      // The inventory picker sits over the garden; leave its wheel events alone.
      if (event.target instanceof Element && event.target.closest("[data-no-camera]")) return;
      event.preventDefault();
      markInteracted();

      // Firefox reports mouse wheels in lines or pages rather than pixels.
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? sizeRef.current.height : 1;
      // Trackpad pinches arrive as ctrl+wheel with small deltas, so they need
      // a stronger curve. The gentle one keeps mouse wheels from jumping.
      const sensitivity = event.ctrlKey ? 0.01 : 0.0008;
      const current = cameraRef.current;
      const scale = clamp(current.scale * Math.exp(-event.deltaY * unit * sensitivity), minScale(sizeRef.current), MAX_SCALE);
      setCamera(zoomAt(current, scale, canvasPoint(event.clientX, event.clientY)));
    }

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [canvasPoint, markInteracted, setCamera]);

  // Leaving the page ends whatever was going on: coming back home starts out
  // of edit mode with the whole garden in view. The one exception is a trip
  // to the Inventory page mid-edit, say to pick a plant with Use: coming
  // straight back from there finds everything as it was.
  useResetOnLeave(
    () => {
      setEditing(false);
      setSelectedTile(null);
      setPickerTile(null);
      setHoverTile(null);
      pendingPlant.set(null);
      // The camera refits when the page is shown again.
      hasInteractedRef.current = false;
    },
    () => (isEditing ? "/inventory" : null),
  );

  // Escape backs out one step: the selection, then the waiting plant, then
  // edit mode. The inventory picker handles its own Escape.
  useEffect(() => {
    if ((!isEditing && !activeTile) || pickerTile) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (activeTile) setSelectedTile(null);
      else if (placingPlant) pendingPlant.set(null);
      else setEditing(false);
      setHoverTile(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isEditing, pickerTile, activeTile, placingPlant]);

  function pan(dx: number, dy: number) {
    markInteracted();
    const current = cameraRef.current;
    setCamera({ ...current, x: current.x + dx, y: current.y + dy });
  }

  // With a plant waiting from "Use", a tap plants it right there, in place of
  // anything already on the tile. Otherwise a tap only selects the tile, and
  // it stays highlighted so the player can see exactly which tile the buttons
  // will act on. Tapping it again, or off the grid, lets go.
  function handleTap(point: Point) {
    // Outside edit mode the tiles can't be seen, so a tap goes by the plant
    // drawings instead: tapping one shows its name and owner and fades the
    // rest. Anywhere else, or the same plant again, lets go.
    if (!isEditing) {
      const camera = cameraRef.current;
      const hit = plantAt(items, screenToWorld(point, camera), PLANT_TAP_SLOP / camera.scale);
      const selecting = hit && !sameTile(hit.tile, activeTile);
      setSelectedTile(selecting ? hit.tile : null);
      if (selecting) motion.tapped(hit.id);
      return;
    }
    const tile = tileAt(point);
    if (placingPlant) {
      if (!tile) return;
      plantOnTile(placingPlant.id, tile);
      pendingPlant.set(null);
      // Planting it finishes the job, so the garden goes back to normal.
      setEditing(false);
      setSelectedTile(null);
      setHoverTile(null);
      return;
    }
    setSelectedTile(tile && !sameTile(tile, activeTile) ? tile : null);
  }

  function pickPlant(plant: InventoryPlant) {
    if (!pickerTile) return;
    // Replacing works the same way: the new plant takes the tile.
    plantOnTile(plant.id, pickerTile);
    setPickerTile(null);
    setSelectedTile(null);
  }

  function stashSelected() {
    if (!selectedItem) return;
    stashTile(selectedItem.tile);
    setSelectedTile(null);
  }

  // Mouse, pen and touch all arrive as pointer events. `touch-action: none` on
  // the canvas stops the browser from scrolling or zooming the page instead.
  function handlePointerDown(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const pointers = pointersRef.current;
    if (pointers.size >= 2) return; // A third finger is ignored.

    const point = canvasPoint(event.clientX, event.clientY);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point);

    if (pointers.size === 1) {
      tapRef.current = { pointerId: event.pointerId, start: point };
      if (isEditing) updateHover(tileAt(point));
      return;
    }

    // A second pointer turns the pan into a pinch. A pinch is never a tap.
    const [first, second] = [...pointers.values()];
    tapRef.current = null;
    pinchRef.current = { camera: cameraRef.current, distance: distance(first, second), midpoint: midpoint(first, second) };
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    const point = canvasPoint(event.clientX, event.clientY);
    const pointers = pointersRef.current;
    const previous = pointers.get(event.pointerId);

    if (!previous) {
      // A mouse moving with no button held: show which tile a click would use.
      if (isEditing && event.pointerType === "mouse") updateHover(tileAt(point));
      return;
    }
    pointers.set(event.pointerId, point);

    const pinch = pinchRef.current;
    if (pinch && pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      const center = midpoint(first, second);
      const scale = clamp(pinch.camera.scale * (distance(first, second) / pinch.distance), minScale(sizeRef.current), MAX_SCALE);
      const zoomed = zoomAt(pinch.camera, scale, pinch.midpoint);
      markInteracted();
      setCamera({ scale, x: zoomed.x + center.x - pinch.midpoint.x, y: zoomed.y + center.y - pinch.midpoint.y });
      return;
    }

    const tap = tapRef.current;
    if (tap) {
      // Hold still until the pointer leaves the tap radius, then catch up on
      // the movement that was held back.
      if (distance(point, tap.start) < TAP_SLOP) return;
      tapRef.current = null;
      if (event.pointerType !== "mouse") setHoverTile(null);
      pan(point.x - tap.start.x, point.y - tap.start.y);
      return;
    }

    pan(point.x - previous.x, point.y - previous.y);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>) {
    const pointers = pointersRef.current;
    if (!pointers.delete(event.pointerId)) return;
    pinchRef.current = null;

    const tap = tapRef.current;
    tapRef.current = null;
    if (tap?.pointerId === event.pointerId) handleTap(tap.start);
    if (event.pointerType !== "mouse") setHoverTile(null);
  }

  function handlePointerCancel(event: React.PointerEvent<HTMLElement>) {
    pointersRef.current.delete(event.pointerId);
    pinchRef.current = null;
    tapRef.current = null;
    setHoverTile(null);
  }

  function handlePointerLeave(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" && !pointersRef.current.has(event.pointerId)) setHoverTile(null);
  }

  function toggleEditing() {
    if (isEditing) {
      setEditing(false);
      pendingPlant.set(null);
      setSelectedTile(null);
    } else {
      setEditing(true);
    }
    setHoverTile(null);
  }

  function resetCamera() {
    hasInteractedRef.current = false;
    setCamera(fittedCamera(sizeRef.current));
  }

  return (
    <section
      aria-label="Garden canvas"
      className={isEditing ? "garden-canvas is-editing" : "garden-canvas"}
      onPointerCancel={handlePointerCancel}
      onPointerDown={handlePointerDown}
      onPointerLeave={handlePointerLeave}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      ref={canvasRef}
    >
      <div className="garden-world" ref={worldRef}>
        {/* The tile lines are an editing aid: shown in edit mode, never outside
            it. A selected tile keeps its highlight; a mouse hover only shows
            while nothing is selected. */}
        <GridLayer highlight={isEditing ? (activeTile ?? hoverTile) : null} showLines={isEditing} />
        <FenceLayer />
        <PlantLayer focusId={selectedItem?.id ?? null} items={items} dimAll={placingPlant !== null || (isEditing && activeTile !== null && selectedItem === null)} />
        {/* Leaves and bees: filled and emptied by the ambiance loop (leaves.ts,
            bees.ts), never by React. They stack in among the plants by depth
            (depthOrder). */}
        <div aria-hidden className="garden-ambiance" ref={ambianceLayerRef} />
        {/* In edit mode a selected tile's buttons sit on it (TODO 98): Stash and
            Replace under the plant, above its name; Add plant in the middle of an empty tile. */}
        {selectedItem && selectedPlant ? (
          <PlantTags item={selectedItem} plant={selectedPlant}>
            {isEditing ? (
              <div aria-label={`Options for “${selectedItem.art.alt}”`} className="garden-tile-actions" onPointerDown={stopPropagation} role="group">
                <button className="garden-control" onClick={stashSelected} type="button">
                  Stash
                </button>
                <button className="garden-control" onClick={() => setPickerTile(selectedItem.tile)} type="button">
                  Replace
                </button>
              </div>
            ) : null}
          </PlantTags>
        ) : isEditing && activeTile ? (
          // Where Stash and Replace would be: under a plant's art standing on this tile.
          <div className="garden-tags" style={{ left: tileCenter(activeTile).x, top: tileCenter(activeTile).y + ART_BELOW_ANCHOR, zIndex: OVER_GARDEN }}>
            <div aria-label="Options for this tile" className="garden-tile-actions" onPointerDown={stopPropagation} role="group">
              <button className="garden-control" onClick={() => setPickerTile(activeTile)} type="button">
                Add plant
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <div aria-label="Garden controls" className="garden-controls" onPointerDown={stopPropagation} role="group">
        <div className="garden-controls-row">
          {/* A pencil starts editing. While editing it says Done, or Cancel while
              a plant from Use waits for a tile (backing out without planting). */}
          {/* Reset first, the pencil in the corner. Reset fades out at the
              starting view (see syncResetButton). */}
          <button className="garden-control garden-reset" onClick={resetCamera} ref={resetRef} type="button">
            Reset
          </button>
          {visit ? null : (
            <button
              aria-label={isEditing ? undefined : "Edit garden"}
              aria-pressed={isEditing}
              className={isEditing ? "garden-control" : "garden-control garden-control-icon"}
              onClick={toggleEditing}
              type="button"
            >
              {isEditing ? (placingPlant ? "Cancel" : "Done") : <Image alt="" height={22} src="/icons/pencil.svg" width={22} />}
            </button>
          )}
        </div>
      </div>
      {isEditing ? (
        activeTile ? null : (
          <p className="garden-hint">{placingPlant ? `Tap a tile to plant “${placingPlant.name}”` : "Tap a tile to add or change its plant"}</p>
        )
      ) : (
        // Shown until the viewer first pans or zooms. Both wordings are
        // rendered; CSS picks the one for a touch screen or a mouse.
        <p aria-hidden={hintDismissed} className={hintDismissed ? "garden-hint is-dismissed" : "garden-hint"}>
          <span className="hint-touch">Drag to move · Pinch to zoom</span>
          <span className="hint-mouse">Drag to move · Scroll to zoom</span>
        </p>
      )}
      {/* Guests play a trial kept in this browser (TODO 75), so editing their
          garden reminds them it won't move to an account. */}
      {isEditing && isGuest && !visit ? <p className="garden-guest-note">Plants you create in guest mode won&apos;t carry over to an account</p> : null}
      {ADMIN_TOOLS && !pickerTile && !visit ? <AmbianceAdminPanel /> : null}
      {pickerTile ? (
        <div className="garden-picker" data-no-camera onPointerDown={stopPropagation} onPointerMove={stopPropagation} onPointerUp={stopPropagation}>
          <InventoryView mode="pick" onCancel={() => setPickerTile(null)} onPick={pickPlant} />
        </div>
      ) : null}
    </section>
  );
}
