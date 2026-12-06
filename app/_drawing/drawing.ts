/**
 * The plant drawing model. Coordinates are in "box units": the blue box from
 * the Figma design, with (0, 0) at its top-left corner. Strokes are stored as
 * points and turned into SVG, so plants stay sharp at any garden zoom.
 */

// Size of the blue drawing box in the Figma design (Plant New page).
export const BOX = { width: 243.78, height: 221.567 };
// The blue dot inside the box: where the centre of the tile sits. This is the
// point that lands on the centre of a garden tile.
export const ANCHOR = { x: 121.89, y: 192.503 };

/**
 * Box units to garden world pixels: how big a drawing appears in the garden.
 *
 * Taken from the "hitbox" frame placed on the garden grid on the Figma home
 * page: 105.064 x 97.890 on a grid whose tiles are 130.58 x 75.21, which is
 * 104.6 x 97.6 in garden pixels (tiles here are 130 x 75). That box is a
 * little taller for its width than the drawing box, so one scale cannot match
 * both sides exactly (0.4291 by width, 0.4406 by height); this is the average,
 * within 1.5% of each. Change this one number to resize every drawn plant.
 */
export const DRAWING_TO_WORLD = 0.4348;

// globals.css picks out the signature pad's pen lines by this colour.
export const INK = "#3e3e3e";
export const PEN_WIDTH = 3.5;
export const ERASER_WIDTH = 16;
// Points closer than this to the previous one are skipped: keeps saved
// drawings small without visibly changing the line.
const MIN_POINT_GAP = 1;

export type Tool = "pen" | "eraser";
/** `points` is flat: [x0, y0, x1, y1, ...], rounded to 0.1 box units. */
export type Stroke = { tool: Tool; points: number[] };

/** A drawing box and the line widths drawn in it: the plant box, or the signature box (app/_account/signature.ts). */
export type Canvas = { box: { width: number; height: number }; pen: number; eraser: number };

export const PLANT_CANVAS: Canvas = { box: BOX, pen: PEN_WIDTH, eraser: ERASER_WIDTH };

export function isInsideBox(x: number, y: number, box = BOX) {
  return x >= 0 && y >= 0 && x <= box.width && y <= box.height;
}

const round = (value: number) => Math.round(value * 10) / 10;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

/**
 * The part of the line from (x0, y0) to (x1, y1) that lies inside the box, as
 * start and end fractions along it, or null if it misses the box entirely
 * (Liang-Barsky clipping). Lets a stroke run exactly to the box edge however
 * far apart two pointer samples are.
 */
export function clipToBox(x0: number, y0: number, x1: number, y1: number, box = BOX): [number, number] | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let start = 0;
  let end = 1;
  const edges: [number, number][] = [
    [-dx, x0],
    [dx, box.width - x0],
    [-dy, y0],
    [dy, box.height - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) start = Math.max(start, t);
    else end = Math.min(end, t);
    if (start > end) return null;
  }
  return [start, end];
}

/** Appends a point unless it is too close to the last one. Mutates `points`. */
export function addPoint(points: number[], x: number, y: number) {
  const length = points.length;
  if (length >= 2 && Math.hypot(x - points[length - 2], y - points[length - 1]) < MIN_POINT_GAP) return false;
  points.push(round(x), round(y));
  return true;
}

/**
 * A smooth path through the points: straight to the first midpoint, then
 * quadratic curves through each point to the next midpoint. A single point
 * becomes a dot (a zero-length line with round caps).
 */
export function strokePath(points: number[]) {
  if (points.length < 2) return "";
  const [x0, y0] = points;
  if (points.length === 2) return `M${x0} ${y0}l0.01 0`;
  if (points.length === 4) return `M${x0} ${y0}L${points[2]} ${points[3]}`;

  let d = `M${x0} ${y0}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const midX = round((points[i] + points[i + 2]) / 2);
    const midY = round((points[i + 1] + points[i + 3]) / 2);
    d += `Q${points[i]} ${points[i + 1]} ${midX} ${midY}`;
  }
  return `${d}L${points[points.length - 2]} ${points[points.length - 1]}`;
}

/**
 * SVG markup for the strokes, without the outer <svg>. Eraser strokes become
 * masks over everything drawn before them, so later pen strokes can draw over
 * an erased area again, exactly as on paper. `idPrefix` keeps mask ids unique
 * when several drawings share a page. `widths` scales the line widths, for a
 * drawing shown fitted to its ink (signatures).
 */
export function strokesMarkup(strokes: Stroke[], idPrefix: string, canvas = PLANT_CANVAS, widths = 1) {
  const { box } = canvas;
  let defs = "";
  let body = "";

  strokes.forEach((stroke, index) => {
    const d = strokePath(stroke.points);
    if (!d) return;
    if (stroke.tool === "pen") {
      body += `<path d="${d}"/>`;
      return;
    }
    if (!body) return; // Nothing to erase yet.
    const id = `${idPrefix}e${index}`;
    defs +=
      `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${box.width}" height="${box.height}">` +
      `<rect width="${box.width}" height="${box.height}" fill="#fff"/>` +
      `<path d="${d}" fill="none" stroke="#000" stroke-width="${round3(canvas.eraser * widths)}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `</mask>`;
    body = `<g mask="url(#${id})">${body}</g>`;
  });

  const style = `fill="none" stroke="${INK}" stroke-width="${round3(canvas.pen * widths)}" stroke-linecap="round" stroke-linejoin="round"`;
  return `${defs ? `<defs>${defs}</defs>` : ""}<g ${style}>${body}</g>`;
}

/** A standalone SVG document of the drawing. Plants are saved as packed strokes (packed.ts) and shown through this. */
export function drawingToSvg(strokes: Stroke[]) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BOX.width}" height="${BOX.height}" viewBox="0 0 ${BOX.width} ${BOX.height}">` +
    strokesMarkup(strokes, "p") +
    `</svg>`
  );
}

/**
 * Spots a butterfly can land on, in box units: the tips of a drawing's
 * branches that point up (a pen stroke's highest points, end points
 * included), highest first, at most `limit`, all in the top half of the ink.
 * Read from the drawing's SVG, so it works for every plant, old or new. Erased
 * strokes are skipped; a tip a later eraser cut away can still be picked,
 * which is rare enough not to matter.
 */
export function perchPoints(svg: string, limit = 5): { x: number; y: number }[] {
  const pen = svg.replace(/<mask[\s\S]*?<\/mask>/g, "");
  const strokes: { x: number; y: number }[][] = [];
  for (const match of pen.matchAll(/<path d="([^"]+)"/g)) {
    const numbers = match[1].match(/-?\d*\.?\d+/g)?.map(Number) ?? [];
    const points: { x: number; y: number }[] = [];
    for (let index = 0; index + 1 < numbers.length; index += 2) points.push({ x: numbers[index], y: numbers[index + 1] });
    if (points.length) strokes.push(points);
  }
  const all = strokes.flat();
  if (!all.length) return [];
  const top = Math.min(...all.map((point) => point.y));
  const bottom = Math.max(...all.map((point) => point.y));
  const halfway = top + (bottom - top) / 2;

  const tips: { x: number; y: number }[] = [];
  for (const points of strokes) {
    points.forEach((point, index) => {
      const before = points[index - 1];
      const after = points[index + 1];
      if (point.y <= halfway && (!before || point.y <= before.y) && (!after || point.y <= after.y)) tips.push(point);
    });
  }
  tips.sort((a, b) => a.y - b.y);
  // Tips closer than a few units are the same tip.
  const distinct: { x: number; y: number }[] = [];
  for (const tip of tips) {
    if (distinct.every((kept) => Math.hypot(kept.x - tip.x, kept.y - tip.y) > 12)) distinct.push(tip);
    if (distinct.length >= limit) break;
  }
  return distinct;
}

export function hasInk(strokes: Stroke[]) {
  return strokes.some((stroke) => stroke.tool === "pen");
}

/**
 * The least a drawing needs before it can be created, so dots and tiny
 * scribbles can't be spammed for rolls. Box units (the box is about 244 by
 * 222). Tweak and test:
 * - length: pen line drawn, all strokes added up.
 * - size: how far the ink spreads, across or down, whichever is more.
 * The server checks the same with the backend (TODO 16).
 */
export const MIN_DRAWING = { length: 60, size: 25 };

export function isBigEnough(strokes: Stroke[]) {
  let length = 0;
  for (const stroke of strokes) {
    if (stroke.tool !== "pen") continue;
    for (let i = 2; i < stroke.points.length; i += 2) {
      length += Math.hypot(stroke.points[i] - stroke.points[i - 2], stroke.points[i + 1] - stroke.points[i - 1]);
    }
  }
  if (length < MIN_DRAWING.length) return false;
  const bounds = inkBounds(strokes);
  return Math.max(bounds.width, bounds.height) - PEN_WIDTH >= MIN_DRAWING.size;
}

/** A rectangle in box units. */
export type Bounds = { x: number; y: number; width: number; height: number };

export const FULL_BOX: Bounds = { x: 0, y: 0, width: BOX.width, height: BOX.height };

/**
 * The rectangle around the pen strokes, including the line width, in box
 * units. Cards use it to frame the drawing instead of the empty box around it.
 * Each curve stays inside its points (they are its control points), so the
 * points alone are enough.
 */
export function inkBounds(strokes: Stroke[], canvas = PLANT_CANVAS): Bounds {
  const { box } = canvas;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    if (stroke.tool !== "pen") continue;
    for (let i = 0; i < stroke.points.length; i += 2) {
      left = Math.min(left, stroke.points[i]);
      right = Math.max(right, stroke.points[i]);
      top = Math.min(top, stroke.points[i + 1]);
      bottom = Math.max(bottom, stroke.points[i + 1]);
    }
  }
  if (left === Infinity) return { x: 0, y: 0, width: box.width, height: box.height };

  const pad = canvas.pen / 2;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  right = Math.min(box.width, right + pad);
  bottom = Math.min(box.height, bottom + pad);
  return { x: round(left), y: round(top), width: round(right - left), height: round(bottom - top) };
}
