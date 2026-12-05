import { strokesMarkup, type Canvas, type Stroke } from "../_drawing/drawing";
import { isSvg, packStrokes, unpackStrokes } from "../_drawing/packed";

/**
 * The signature box. Same shape as the Sign slot on a card (57.81 by 37.42
 * card units) and in the Me page's settings, so a signature always fits its
 * slot exactly. Its units are the slot's times 4.
 */
export const SIGN_BOX = { width: 57.81 * 4, height: 37.42 * 4 };

/**
 * The pen is thick for the box because a signature is shown small: on a card
 * its lines come out about as thick as the plant drawing's. Change `pen` to
 * make every signature thinner or bolder (on the pad and in every slot).
 */
export const SIGN_CANVAS: Canvas = { box: SIGN_BOX, pen: 5.5, eraser: 20 };

// A slot never shows less than this share of the box, so a dot or a tiny
// squiggle isn't blown up to fill it.
const SMALLEST_VIEW = 0.2;

/**
 * The signature as shown in a slot (cards, settings): enlarged, keeping its
 * shape, until it reaches the slot's edges, and centred. Its lines keep the
 * thickness they have on the pad, as a share of the slot, rather than
 * growing with it, so a small signature doesn't turn bold.
 */
export function signatureSvg(strokes: Stroke[]) {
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
  const { width, height } = SIGN_BOX;
  if (left === Infinity) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"/>`;

  // The view is slot-shaped and just big enough for the ink plus its line,
  // where the line is the same share of the view as the pen is of the box.
  const share = SIGN_CANVAS.pen / width;
  const aspect = width / height;
  const fitted = Math.max((right - left) / (1 - share), (bottom - top) / (1 / aspect - share), width * SMALLEST_VIEW);
  const viewWidth = Math.min(fitted, width);
  const viewHeight = viewWidth / aspect;
  const x = (left + right) / 2 - viewWidth / 2;
  const y = (top + bottom) / 2 - viewHeight / 2;
  const view = [x, y, viewWidth, viewHeight].map((value) => Math.round(value * 100) / 100).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}">${strokesMarkup(strokes, "s", SIGN_CANVAS, viewWidth / width)}</svg>`;
}

const urls = new WeakMap<Stroke[], string>();

/** A data URL of the fitted signature, made once per signature. */
export function signatureUrl(strokes: Stroke[]) {
  let url = urls.get(strokes);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(signatureSvg(strokes))}`;
    urls.set(strokes, url);
  }
  return url;
}

const storedUrls = new Map<string, string>();

/**
 * The image of a signature as carried by a plant or listing: packed strokes,
 * or an SVG saved before packing.
 */
export function storedSignatureUrl(signature: string) {
  let url = storedUrls.get(signature);
  if (!url) {
    url = isSvg(signature) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(signature)}` : signatureUrl(unpackStrokes(signature) ?? []);
    storedUrls.set(signature, url);
  }
  return url;
}

/** A signature's strokes as stored: packed, like plant drawings. */
export const storeStrokes = packStrokes;

/** Reads stored strokes (packed, or a list from before packing), dropping anything malformed. */
export function parseStrokes(stored: unknown): Stroke[] {
  if (typeof stored === "string") return unpackStrokes(stored) ?? [];
  if (!Array.isArray(stored)) return [];
  const strokes: Stroke[] = [];
  for (const entry of stored) {
    if (typeof entry !== "object" || entry === null) continue;
    const { tool, points } = entry as Stroke;
    if ((tool !== "pen" && tool !== "eraser") || !Array.isArray(points) || points.length % 2 !== 0) continue;
    if (!points.every((value) => typeof value === "number" && Number.isFinite(value))) continue;
    strokes.push({ tool, points });
  }
  return strokes;
}
