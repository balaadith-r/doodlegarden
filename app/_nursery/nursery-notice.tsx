"use client";

import { useEffect, type CSSProperties } from "react";
import { boxRim, burstConfetti, prefersReducedMotion } from "../_lib/confetti";
import { CELEBRATION } from "../_rarity/rarity-reveal";
import { DAILY_LIMITS } from "../_lib/daily-limits";
import type { NurseryNotice } from "./nursery";

// Half the pop-up's size in Figma pixels (288 by 196): the confetti starts on its edges.
const NOTICE_HALF = { width: 144, height: 98 };

/**
 * The same confetti as the rarity reveal, bursting from the pop-up's edges.
 * Made when the notice is (in the click that caused it), so it pops with the
 * pop-up. None with reduced motion, like the reveal.
 */
export function noticeConfetti() {
  if (prefersReducedMotion()) return null;
  return burstConfetti({
    pieces: CELEBRATION.confettiPieces,
    reach: CELEBRATION.confettiReach,
    unit: "1px",
    rim: boxRim(NOTICE_HALF.width, NOTICE_HALF.height),
  });
}

const MESSAGES: Record<NurseryNotice["kind"], string> = {
  added: "Added to your Inventory",
  donated: "Donated to the Nursery",
  failed: "Couldn't do that, try again",
  limit: `Daily Donate limit of ${DAILY_LIMITS.donations} reached`,
};

/**
 * The pop-up over the Nursery after adding or donating a plant. The page
 * behind stays visible but can't be tapped; only Okay (or Escape) closes it,
 * so a stray tap can't skip it.
 */
export function NurseryNoticePopup({ notice, onClose }: { notice: NurseryNotice; onClose: () => void }) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const timing = { "--confetti-ms": `${CELEBRATION.confettiMs}ms` } as CSSProperties;

  return (
    <div className="nursery-notice-layer" style={timing}>
      <div
        aria-describedby="nursery-notice-message"
        aria-labelledby={notice.name ? "nursery-notice-name" : "nursery-notice-message"}
        aria-modal="true"
        className={notice.kind === "limit" ? "nursery-notice is-limit" : "nursery-notice"}
        role="alertdialog"
      >
        {notice.name ? (
          <p className="nursery-notice-name" id="nursery-notice-name">
            “{notice.name}”
          </p>
        ) : null}
        <p className="nursery-notice-message" id="nursery-notice-message">
          {MESSAGES[notice.kind]}
        </p>
        <button autoFocus className="nursery-notice-okay" onClick={onClose} type="button">
          Okay
        </button>
        {notice.confetti ? (
          <span aria-hidden className="nursery-confetti">
            {notice.confetti.map((piece) => (
              <span className="confetti-piece" key={piece.id} style={piece.style} />
            ))}
          </span>
        ) : null}
      </div>
    </div>
  );
}
