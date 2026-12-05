import { useRef, useState, type PointerEvent, type RefObject } from "react";
import { addPoint, clipToBox, isInsideBox, type Stroke, type Tool } from "./drawing";

type Gesture = {
  pointerId: number;
  toBox: DOMMatrix;
  segments: Stroke[];
  current: Stroke | null;
  /** The previous sample, in box units, whether or not it was inside. */
  last: { x: number; y: number } | null;
};

/**
 * Drawing with a finger, pen or mouse on an <svg> whose user units are the
 * drawing box's (Plant New's box, or the signature box). One finger draws;
 * others are ignored. Nothing is ever drawn outside the box. `live` holds the
 * stroke being drawn, for the svg to show on top; when the finger lifts, its
 * pieces go to `onCommit` as one action (one undo step). Spread `handlers`
 * onto the svg.
 */
export function useStrokeInput(
  svgRef: RefObject<SVGSVGElement | null>,
  box: { width: number; height: number },
  tool: Tool,
  onCommit: (segments: Stroke[]) => void,
  disabled = false,
) {
  const gestureRef = useRef<Gesture | null>(null);
  const frameRef = useRef(0);
  const [live, setLive] = useState<Stroke[]>([]);

  function scheduleRender() {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const gesture = gestureRef.current;
      setLive(gesture ? gesture.segments.map((segment) => ({ ...segment, points: [...segment.points] })) : []);
    });
  }

  function addClientPoint(gesture: Gesture, clientX: number, clientY: number) {
    const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(gesture.toBox);
    const last = gesture.last;
    gesture.last = { x, y };

    const startSegment = (startX: number, startY: number) => {
      gesture.current = { tool, points: [] };
      gesture.segments.push(gesture.current);
      addPoint(gesture.current.points, startX, startY);
    };

    if (!last) {
      if (isInsideBox(x, y, box)) startSegment(x, y);
      return;
    }

    // Leaving the box ends the line exactly at the edge; coming back starts a
    // new line at the edge it crossed.
    const clip = clipToBox(last.x, last.y, x, y, box);
    if (!clip) {
      gesture.current = null;
      return;
    }
    const [start, end] = clip;
    const at = (t: number) => [last.x + (x - last.x) * t, last.y + (y - last.y) * t] as const;
    if (!gesture.current || start > 0) startSegment(...at(start));
    addPoint(gesture.current!.points, ...at(end));
    if (end < 1) gesture.current = null;
  }

  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (disabled || gestureRef.current) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    const gesture: Gesture = { pointerId: event.pointerId, toBox: matrix.inverse(), segments: [], current: null, last: null };
    gestureRef.current = gesture;
    addClientPoint(gesture, event.clientX, event.clientY);
    scheduleRender();
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    // Coalesced events carry the in-between samples a fast stroke would
    // otherwise lose, so curves stay smooth.
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length > 0 ? samples : [event.nativeEvent]) {
      addClientPoint(gesture, sample.clientX, sample.clientY);
    }
    scheduleRender();
  }

  function finishGesture(event: PointerEvent<SVGSVGElement>) {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gestureRef.current = null;
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    setLive([]);
    const segments = gesture.segments.filter((segment) => segment.points.length > 0);
    if (segments.length > 0) onCommit(segments);
  }

  return { live, handlers: { onPointerDown, onPointerMove, onPointerUp: finishGesture, onPointerCancel: finishGesture } };
}
