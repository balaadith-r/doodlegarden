import Image from "next/image";
import { memo } from "react";

/*
 * The fence along the garden's two back edges: the hand-drawn SVG from the
 * design, placed in world pixels so it pans and zooms with the grid.
 *
 * Its drawing units match world pixels one to one (a tile is 130 wide). It is
 * centred on the grid, whose back corner is at x = 0, and raised so its rails
 * peak above that corner. Tweak FENCE_TOP to move it up or down, FENCE_SCALE
 * to resize it.
 */
const FENCE_WIDTH = 760;
const FENCE_HEIGHT = 244;
const FENCE_SCALE = 1;
// Where the top of the drawing sits, in world pixels above the grid's back
// corner (negative is higher).
const FENCE_TOP = -74;

/** The fence's extent in world pixels, so the camera can fit it in view. */
export const FENCE_BOUNDS = {
  left: (-FENCE_WIDTH * FENCE_SCALE) / 2,
  top: FENCE_TOP,
  width: FENCE_WIDTH * FENCE_SCALE,
  height: FENCE_HEIGHT * FENCE_SCALE,
};

/** Drawn behind the plants, so plants on the back tiles stand in front of it. */
export const FenceLayer = memo(function FenceLayer() {
  return (
    <Image
      alt=""
      className="garden-fence"
      draggable={false}
      height={FENCE_BOUNDS.height}
      priority
      src="/figma/garden/fence.svg"
      style={{ left: FENCE_BOUNDS.left, top: FENCE_BOUNDS.top }}
      width={FENCE_BOUNDS.width}
    />
  );
});
