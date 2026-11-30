"use client";

import { useState } from "react";
import { ambianceSettings, DEFAULTS, NUMBER_SETTINGS, sendAmbianceCommand, type WindFrom } from "../_garden/ambiance-settings";

/** Keeps the garden's pan, pinch and taps away from the panel. */
function stopPropagation(event: React.SyntheticEvent) {
  event.stopPropagation();
}

/**
 * Admin tools on the home page (only rendered when ADMIN_TOOLS is on): live
 * sliders for the garden's ambiance. Changes apply at once and are kept in
 * this browser. "Copy values" puts them on the clipboard as JSON, to paste
 * over DEFAULTS in app/_garden/ambiance-settings.ts once they look right.
 */
export function AmbianceAdminPanel() {
  const settings = ambianceSettings.useValue();
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const groups = [...new Set(NUMBER_SETTINGS.map((setting) => setting.group))];

  async function copyValues() {
    const { paused: _paused, ...values } = settings;
    void _paused;
    const text = JSON.stringify(values, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("done");
    } catch {
      // Clipboard blocked: at least leave them somewhere to copy from.
      console.info("Ambiance settings:\n" + text);
      setCopied("failed");
    }
    window.setTimeout(() => setCopied("idle"), 1600);
  }

  return (
    <details
      className="admin-bar admin-panel"
      data-no-camera
      onPointerDown={stopPropagation}
      onPointerMove={stopPropagation}
      onPointerUp={stopPropagation}
    >
      <summary className="admin-bar-title">Admin · Ambiance</summary>
      <div className="admin-panel-body">
        <div className="admin-panel-buttons">
          <label className="admin-bar-row">
            <input checked={settings.paused} onChange={(event) => ambianceSettings.update((current) => ({ ...current, paused: event.target.checked }))} type="checkbox" />
            Pause
          </label>
          <button className="admin-bar-button" onClick={() => sendAmbianceCommand("gust")} type="button">
            Gust now
          </button>
          <button className="admin-bar-button" onClick={() => sendAmbianceCommand("leaves")} type="button">
            Leaves now
          </button>
          <button className="admin-bar-button" onClick={() => sendAmbianceCommand("bee")} type="button">
            Bee now
          </button>
          <button className="admin-bar-button" onClick={() => sendAmbianceCommand("butterfly")} type="button">
            Butterfly now
          </button>
        </div>
        {groups.map((group) => (
          <fieldset className="admin-panel-group" key={group}>
            <legend>{group}</legend>
            {group === "Wind" ? (
              <label className="admin-panel-slider">
                <span>From</span>
                <select
                  onChange={(event) => ambianceSettings.update((current) => ({ ...current, windFrom: event.target.value as WindFrom }))}
                  value={settings.windFrom}
                >
                  <option value="random">Random</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
              </label>
            ) : null}
            {NUMBER_SETTINGS.filter((setting) => setting.group === group).map(({ key, label, max, min, step }) => (
              <label className={settings[key] === DEFAULTS[key] ? "admin-panel-slider" : "admin-panel-slider is-changed"} key={key}>
                <span>{label}</span>
                <input
                  max={max}
                  min={min}
                  onChange={(event) => ambianceSettings.update((current) => ({ ...current, [key]: Number(event.target.value) }))}
                  step={step}
                  type="range"
                  value={settings[key]}
                />
                <output>{settings[key]}</output>
              </label>
            ))}
          </fieldset>
        ))}
        <div className="admin-panel-buttons">
          <button className="admin-bar-button" onClick={copyValues} type="button">
            {copied === "done" ? "Copied" : copied === "failed" ? "In console" : "Copy values"}
          </button>
          <button className="admin-bar-button admin-bar-button-plain" onClick={() => ambianceSettings.set(DEFAULTS)} type="button">
            Reset
          </button>
        </div>
      </div>
    </details>
  );
}
