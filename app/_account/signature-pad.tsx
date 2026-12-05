"use client";

import Image from "next/image";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { hasInk, INK, strokePath, strokesMarkup, type Stroke, type Tool } from "../_drawing/drawing";
import { useStrokeInput } from "../_drawing/stroke-input";
import { SIGN_BOX, SIGN_CANVAS } from "./signature";

/**
 * A signature being drawn: the strokes, the undo history and the tool, as on
 * Plant New. `initial` is the signature already saved, when editing it.
 */
export function useSignatureDraft(initial: Stroke[] = []) {
  const [strokes, setStrokes] = useState(initial);
  // Each entry is the signature as it was before one action, so undo also
  // brings back a cleared signature.
  const [history, setHistory] = useState<Stroke[][]>([]);
  const [tool, setTool] = useState<Tool>("pen");

  // Nothing to erase on an empty pad, so emptying it puts the pen back in hand.
  function show(next: Stroke[]) {
    setStrokes(next);
    if (!hasInk(next)) setTool("pen");
  }

  return {
    strokes,
    tool,
    canUndo: history.length > 0,
    commit(segments: Stroke[]) {
      setHistory((current) => [...current, strokes]);
      show([...strokes, ...segments]);
    },
    undo() {
      if (history.length === 0) return;
      show(history[history.length - 1]);
      setHistory(history.slice(0, -1));
    },
    clear() {
      if (strokes.length === 0) return;
      setHistory((current) => [...current, strokes]);
      show([]);
    },
    toggleEraser() {
      setTool(tool === "eraser" ? "pen" : "eraser");
    },
  };
}

export type SignatureDraft = ReturnType<typeof useSignatureDraft>;

/**
 * The box to sign in: the same shape as the Sign slot on a card (the red box
 * in the designs). The signature is drawn here as it will be saved; slots then
 * show it enlarged to fit. `locked` stops drawing (after Lock).
 */
export function SignaturePad({ draft, locked = false }: { draft: SignatureDraft; locked?: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const { live, handlers } = useStrokeInput(svgRef, SIGN_BOX, draft.tool, draft.commit, locked);
  const idPrefix = useId().replace(/[^a-zA-Z0-9]/g, "");
  const committed = useMemo(() => strokesMarkup(draft.strokes, `${idPrefix}c`, SIGN_CANVAS), [draft.strokes, idPrefix]);
  // A live eraser stroke masks what is under it, so it goes through the full markup.
  const erasingLive = live.length > 0 && live[0].tool === "eraser";
  const markup = erasingLive ? strokesMarkup([...draft.strokes, ...live], `${idPrefix}l`, SIGN_CANVAS) : committed;

  return (
    <svg
      aria-label="Signature"
      className={`signature-pad${draft.tool === "eraser" ? " is-erasing" : ""}${locked ? " is-locked" : ""}`}
      {...handlers}
      ref={svgRef}
      role="img"
      viewBox={`0 0 ${SIGN_BOX.width} ${SIGN_BOX.height}`}
    >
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
              strokeWidth={SIGN_CANVAS.pen}
            />
          ))}
    </svg>
  );
}

/** Undo, eraser and clear under the pad (Plant New's buttons), then anything extra (Lock). */
export function SignatureTools({ children, draft, locked = false }: { children?: ReactNode; draft: SignatureDraft; locked?: boolean }) {
  const inked = hasInk(draft.strokes);
  return (
    <div aria-label="Signature tools" className="creator-tools signature-tools" role="toolbar">
      <button aria-label="Undo" className="creator-button creator-icon-button" disabled={locked || !draft.canUndo} onClick={draft.undo} type="button">
        <Image alt="" height={15} src="/figma/plant-new/undo.svg" width={16} />
      </button>
      <button
        aria-label="Eraser"
        aria-pressed={draft.tool === "eraser"}
        className="creator-button creator-icon-button"
        disabled={locked || !inked}
        onClick={draft.toggleEraser}
        type="button"
      >
        <Image alt="" height={20} src="/figma/plant-new/eraser.svg" width={20} />
      </button>
      <button aria-label="Clear signature" className="creator-button creator-icon-button" disabled={locked || draft.strokes.length === 0} onClick={draft.clear} type="button">
        <Image alt="" height={17} src="/figma/plant-new/trash.svg" width={15.5} />
      </button>
      {children}
    </div>
  );
}
