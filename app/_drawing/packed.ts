import { drawingToSvg, type Stroke } from "./drawing";

/**
 * The saved form of a drawing (plants and signatures): its strokes, packed
 * into a short string. This is what gets stored, now in this browser and
 * later on the server, and sent to other players. The SVG is rebuilt from it
 * whenever the drawing is shown, so it comes out exactly as it was drawn,
 * about 8 to 10 times smaller than saving the SVG itself.
 *
 * Lossless: points are already rounded to 0.1 box units when drawn
 * (drawing.ts), so they're stored as whole tenths. Each point after a stroke's
 * first is stored as the step from the one before, which for a hand-drawn
 * line is tiny and fits in one or two bytes.
 *
 * Layout: the format version (one character), then base64url of
 *   stroke count, then per stroke: tool (0 pen, 1 eraser), point count,
 *   then x and y of every point as the step from the previous point.
 * Every number is a varint; steps are zigzag-encoded so small negatives stay
 * small too.
 *
 * A new format gets a new version character; unpack keeps reading the old ones.
 */
const VERSION = "1";

// No real drawing comes close to these; they stop a broken or hostile string
// from making the page build something enormous.
const MAX_STROKES = 5000;
const MAX_POINTS = 200_000;

export function packStrokes(strokes: Stroke[]): string {
  const bytes: number[] = [];
  const varint = (value: number) => {
    while (value >= 0x80) {
      bytes.push((value & 0x7f) | 0x80);
      value = Math.floor(value / 0x80);
    }
    bytes.push(value);
  };
  const step = (value: number) => varint(value < 0 ? -value * 2 - 1 : value * 2);

  varint(strokes.length);
  for (const stroke of strokes) {
    bytes.push(stroke.tool === "pen" ? 0 : 1);
    varint(stroke.points.length / 2);
    let lastX = 0;
    let lastY = 0;
    for (let i = 0; i < stroke.points.length; i += 2) {
      const x = Math.round(stroke.points[i] * 10);
      const y = Math.round(stroke.points[i + 1] * 10);
      step(x - lastX);
      step(y - lastY);
      lastX = x;
      lastY = y;
    }
  }
  return VERSION + toBase64Url(bytes);
}

/** The strokes back from a packed string, or null if it isn't one (or is broken). */
export function unpackStrokes(packed: string): Stroke[] | null {
  if (packed[0] !== VERSION) return null;
  const bytes = fromBase64Url(packed.slice(1));
  if (!bytes) return null;

  let at = 0;
  const varint = () => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (at >= bytes.length || scale > 2 ** 35) throw new Error("broken");
      const byte = bytes[at++];
      value += (byte & 0x7f) * scale;
      if (!(byte & 0x80)) return value;
      scale *= 0x80;
    }
  };
  const step = () => {
    const value = varint();
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };

  try {
    const count = varint();
    if (count > MAX_STROKES) return null;
    const strokes: Stroke[] = [];
    let total = 0;
    for (let s = 0; s < count; s++) {
      const tool = bytes[at++];
      if (tool !== 0 && tool !== 1) return null;
      const length = varint();
      total += length;
      if (total > MAX_POINTS) return null;
      const points: number[] = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < length; i++) {
        x += step();
        y += step();
        points.push(x / 10, y / 10);
      }
      strokes.push({ tool: tool === 0 ? "pen" : "eraser", points });
    }
    return at === bytes.length ? strokes : null;
  } catch {
    return null;
  }
}

/**
 * The plant's SVG from its saved drawing. Plants saved before packing that
 * couldn't be converted exactly (see upgradeSvgDrawing) keep their SVG, and
 * it's used as is.
 */
export function drawingSvg(drawing: string): string {
  if (isSvg(drawing)) return drawing;
  return drawingToSvg(unpackStrokes(drawing) ?? []);
}

export function isSvg(drawing: string) {
  return drawing.startsWith("<svg");
}

/**
 * Turns a plant saved as SVG (before packing) into packed strokes, but only
 * if rebuilding the SVG from them gives back exactly the same drawing.
 * Otherwise the SVG is kept as it is, so no plant ever changes.
 */
export function upgradeSvgDrawing(svg: string): string {
  const strokes = strokesFromSvg(svg);
  if (!strokes || sameDrawing(drawingToSvg(strokes), svg) === false) return svg;
  return packStrokes(strokes);
}

/**
 * Reads the strokes back out of an SVG made by drawingToSvg. Pen paths and
 * erasers come back in the order they were drawn: each eraser's mask wraps
 * everything drawn before it.
 */
function strokesFromSvg(svg: string): Stroke[] | null {
  const erasers = new Map<string, string>();
  for (const match of svg.matchAll(/<mask id="([^"]+)"[^>]*>(?:(?!<\/mask>)[\s\S])*?<path d="([^"]+)"/g)) erasers.set(match[1], match[2]);
  const body = svg.replace(/<defs>[\s\S]*<\/defs>/, "");
  const tokens = body.match(/<g mask="url\(#[^)]+\)">|<\/g>|<path d="[^"]+"\/>/g) ?? [];

  const strokes: Stroke[] = [];
  const open: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("<path")) {
      const points = pathPoints(token.slice('<path d="'.length, -'"/>'.length));
      if (!points) return null;
      strokes.push({ tool: "pen", points });
    } else if (token.startsWith("<g")) {
      open.push(token.slice('<g mask="url(#'.length, -'">'.length - 1));
    } else if (open.length > 0) {
      // Closing an eraser's group: that eraser came right after what's inside it.
      const d = erasers.get(open.pop()!);
      const points = d ? pathPoints(d) : null;
      if (!points) return null;
      strokes.push({ tool: "eraser", points });
    }
  }
  return strokes;
}

/** The points a path from strokePath was drawn through. */
function pathPoints(d: string): number[] | null {
  const numbers = d.match(/-?\d*\.?\d+(?:e-?\d+)?/g)?.map(Number);
  if (!numbers || numbers.length < 2) return null;
  if (/^M[^A-Za-z]+l0\.01 0$/.test(d)) return numbers.slice(0, 2); // a dot
  if (/^M[^A-Za-z]+L[^A-Za-z]+$/.test(d)) return numbers; // two points
  // M, then Q (point, midpoint to the next) for each middle point, then L.
  if (!/^M[^A-Za-z]+(Q[^A-Za-z]+)+L[^A-Za-z]+$/.test(d) || (numbers.length - 4) % 4 !== 0) return null;
  const points = numbers.slice(0, 2);
  for (let i = 2; i < numbers.length - 2; i += 4) points.push(numbers[i], numbers[i + 1]);
  points.push(numbers[numbers.length - 2], numbers[numbers.length - 1]);
  return points;
}

/**
 * Whether two SVGs draw the same thing. Mask ids only link an eraser to its
 * group, so they're renumbered in order before comparing (an eraser that had
 * nothing to erase left a gap in the old numbering).
 */
function sameDrawing(a: string, b: string) {
  const ids = (svg: string) => {
    const seen = new Map<string, number>();
    return svg.replace(/(id="|url\(#)([^")]+)/g, (_, prefix: string, id: string) => {
      if (!seen.has(id)) seen.set(id, seen.size);
      return `${prefix}m${seen.get(id)}`;
    });
  };
  return ids(a) === ids(b);
}

function toBase64Url(bytes: number[]) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}
