import { ADMIN_TOOLS } from "../_admin/admin";
import { createStoredJson } from "../_lib/stores";

/**
 * Every number that tunes the garden's ambiance (TODO 11), in one place.
 *
 * DEFAULTS is what players get. While admin tools are on, the admin panel on
 * the home page changes these live and keeps the changes in this browser
 * ("admin:ambiance"); its "Copy values" button gives JSON to paste back over
 * DEFAULTS once a setup looks right.
 */
export type WindFrom = "left" | "right" | "random";

export type AmbianceSettings = {
  /** Admin only: freezes the garden as if it were in edit mode. */
  paused: boolean;

  /** Each plant's own gentle back-and-forth, in degrees either side. */
  swayAmount: number;
  /** Sway cycles per second. Each plant varies around this by ±swayVariety. */
  swaySpeed: number;
  /** How much the speed and size of each plant's sway differ, 0 to 1. */
  swayVariety: number;
  /** 0: every plant sways the same. 1: a plant using half the drawing box's height sways half as much as one using all of it. */
  tallSways: number;

  /** Breathing: how far a plant stretches up and back, in % of its height. */
  breatheAmount: number;
  /** Breaths per second. */
  breatheSpeed: number;

  /** How far a plant leans at the peak of a gust, in degrees. */
  gustLean: number;
  /** Average seconds between gusts (each one is randomly 50% to 150% of this). 0 turns gusts off. */
  gustEvery: number;
  /** How fast a gust travels across the garden, in garden pixels a second (a tile is 130 wide). */
  gustSpeed: number;
  /** How wide a gust's rise and fall are, in garden pixels. */
  gustWidth: number;
  /**
   * Seconds each plant stays blown over at full lean before the gust passes
   * and lets it go. 0 is a quick puff. Plants flutter a little while held.
   */
  gustHold: number;
  /** Which side gusts come from. */
  windFrom: WindFrom;
  /** A constant, slowly changing breeze between gusts, in degrees of lean. */
  breeze: number;

  /** How quickly plants respond to the wind, in springs a second: lower is floppier. */
  stiffness: number;
  /** How much a plant overshoots and wobbles back: 0 wobbles for a long time, 1 settles with no wobble. */
  settle: number;
  /** How hard a tapped plant wiggles, in degrees. 0 turns it off. */
  wiggle: number;

  /** New leaves a minute, coming off random plants. 0 turns them off (gusts still shake some loose). */
  leafRate: number;
  /** Most leaves around at once (gust bursts may go a little over). */
  leafMax: number;
  /** Extra leaves each gust shakes off the plants. */
  leafGustBurst: number;
  /** Leaf size: 1 matches the reference (their lines as thick as the plant pen). */
  leafSize: number;
  /** How fast a leaf sinks, in garden pixels a second. */
  leafFall: number;
  /** How fast the breeze carries a leaf sideways, in garden pixels a second. */
  leafDrift: number;
  /** How much harder a gust carries a leaf than the breeze does, in the gust's direction (it also blows landed ones on). */
  leafGustCarry: number;
  /** How fast a leaf spins while falling, in degrees a second. */
  leafSpin: number;
  /** How far a leaf swings side to side as it falls, in garden pixels. */
  leafFlutter: number;
  /** Seconds a leaf lies on the ground before it fades away. */
  leafRest: number;

  /** The most bees about at once. 0 turns them off. */
  beeCount: number;
  /** Fewer plants, fewer bees: one bee below this many plants, two from it. */
  beeTwoFrom: number;
  /** Three bees, and the butterflies, from this many plants (never more bees than beeCount). */
  beeThreeFrom: number;
  /** Bee size: 1 draws the art with lines as thick as the plant pen. */
  beeSize: number;
  /** Top flying speed, in garden pixels a second. */
  beeSpeed: number;
  /** How jittery the flight is. */
  beeBuzz: number;
  /** How wide a bee circles a plant, in garden pixels. */
  beeCircle: number;
  /** Seconds a bee stays circling one plant. */
  beeStay: number;
  /** How many plants a bee visits before it flies off (it varies ±40%). */
  beeVisits: number;
  /** How hard a gust pushes bees off course, in garden pixels a second. */
  beeGustPush: number;

  /** How many butterflies are about at once. 0 turns them off. */
  butterflyCount: number;
  /** Butterfly size: 1 draws the art with lines as thick as the plant pen. */
  butterflySize: number;
  /** Flying speed, in garden pixels a second. */
  butterflySpeed: number;
  /** Wing beats a second while flying. */
  butterflyFlap: number;
  /** How far a butterfly bobs up and down as it flies, in garden pixels. */
  butterflyBob: number;
  /** Seconds a butterfly sits on a plant before flying on (it varies ±40%). */
  butterflyRest: number;
  /** How many plants a butterfly lands on before it flies off (it varies ±40%). */
  butterflyVisits: number;
  /** How hard a gust pushes butterflies, in garden pixels a second. A strong gust also blows sitting ones off. */
  butterflyGustPush: number;
  /** How much faster a flying butterfly beats its wings in a full gust, to hold steady: 1 doubles the beat. 0 turns it off. */
  butterflyGustFlap: number;

  /** How near a tapped plant bees and butterflies get startled, in garden pixels. 0 turns it off. */
  scareReach: number;
  /** How hard startled insects dart away, in garden pixels a second. */
  scarePush: number;
  /** Seconds startled insects fly free before they settle back down. */
  scareTime: number;
  /** 0..1: the share of bees that go and circle the selected plant (after the scare). 0 turns it off. */
  beeAttract: number;
};

export const DEFAULTS: AmbianceSettings = {
  paused: false,
  swayAmount: 0.5,
  swaySpeed: 0.54,
  swayVariety: 0.3,
  tallSways: 0.5,
  breatheAmount: 0.4,
  breatheSpeed: 0.16,
  gustLean: 5.5,
  gustEvery: 40,
  gustSpeed: 290,
  gustWidth: 480,
  gustHold: 2,
  windFrom: "random",
  breeze: 0.8,
  stiffness: 4,
  settle: 0.9,
  wiggle: 4.5,
  leafRate: 8,
  leafMax: 6,
  leafGustBurst: 4,
  leafSize: 1.45,
  leafFall: 21,
  leafDrift: 22,
  leafGustCarry: 4,
  leafSpin: 30,
  leafFlutter: 7,
  leafRest: 3,
  beeCount: 3,
  beeTwoFrom: 3,
  beeThreeFrom: 15,
  beeSize: 1.3,
  beeSpeed: 55,
  beeBuzz: 1.5,
  beeCircle: 16,
  beeStay: 3,
  beeVisits: 4,
  beeGustPush: 80,
  butterflyCount: 1,
  butterflySize: 1.3,
  butterflySpeed: 45,
  butterflyFlap: 3.5,
  butterflyBob: 4,
  butterflyRest: 6,
  butterflyVisits: 3,
  butterflyGustPush: 45,
  butterflyGustFlap: 1.1,
  scareReach: 70,
  scarePush: 110,
  scareTime: 1.2,
  beeAttract: 0.6,
};

export type NumberSetting = Exclude<keyof AmbianceSettings, "paused" | "windFrom">;

/** The sliders on the admin panel, in order, grouped by heading. */
export const NUMBER_SETTINGS: { group: string; key: NumberSetting; label: string; min: number; max: number; step: number }[] = [
  { group: "Sway", key: "swayAmount", label: "Amount (°)", min: 0, max: 8, step: 0.1 },
  { group: "Sway", key: "swaySpeed", label: "Speed (/s)", min: 0.02, max: 1.5, step: 0.01 },
  { group: "Sway", key: "swayVariety", label: "Variety", min: 0, max: 1, step: 0.05 },
  { group: "Sway", key: "tallSways", label: "Taller sways more", min: 0, max: 1, step: 0.05 },
  { group: "Breathing", key: "breatheAmount", label: "Amount (%)", min: 0, max: 5, step: 0.1 },
  { group: "Breathing", key: "breatheSpeed", label: "Speed (/s)", min: 0.02, max: 1, step: 0.01 },
  { group: "Wind", key: "gustLean", label: "Gust lean (°)", min: 0, max: 20, step: 0.5 },
  { group: "Wind", key: "gustEvery", label: "Gust every (s)", min: 0, max: 120, step: 0.5 },
  { group: "Wind", key: "gustSpeed", label: "Gust speed", min: 40, max: 1000, step: 10 },
  { group: "Wind", key: "gustWidth", label: "Gust width", min: 40, max: 800, step: 10 },
  { group: "Wind", key: "gustHold", label: "Gust hold (s)", min: 0, max: 10, step: 0.25 },
  { group: "Wind", key: "breeze", label: "Breeze (°)", min: 0, max: 5, step: 0.1 },
  { group: "Spring", key: "stiffness", label: "Stiffness", min: 0.3, max: 4, step: 0.05 },
  { group: "Spring", key: "settle", label: "Settle", min: 0.05, max: 1, step: 0.05 },
  { group: "Spring", key: "wiggle", label: "Tap wiggle (°)", min: 0, max: 25, step: 0.5 },
  { group: "Leaves", key: "leafRate", label: "Per minute", min: 0, max: 60, step: 1 },
  { group: "Leaves", key: "leafMax", label: "Most at once", min: 0, max: 30, step: 1 },
  { group: "Leaves", key: "leafGustBurst", label: "Per gust", min: 0, max: 15, step: 1 },
  { group: "Leaves", key: "leafSize", label: "Size", min: 0.4, max: 3, step: 0.05 },
  { group: "Leaves", key: "leafFall", label: "Fall speed", min: 2, max: 80, step: 1 },
  { group: "Leaves", key: "leafDrift", label: "Drift speed", min: 0, max: 150, step: 1 },
  { group: "Leaves", key: "leafGustCarry", label: "Gust carry", min: 0, max: 12, step: 0.25 },
  { group: "Leaves", key: "leafSpin", label: "Spin (°/s)", min: 0, max: 540, step: 5 },
  { group: "Leaves", key: "leafFlutter", label: "Flutter", min: 0, max: 25, step: 0.5 },
  { group: "Leaves", key: "leafRest", label: "Rest (s)", min: 0, max: 30, step: 0.5 },
  { group: "Bees", key: "beeCount", label: "Most at once", min: 0, max: 3, step: 1 },
  { group: "Bees", key: "beeTwoFrom", label: "2 bees from (plants)", min: 1, max: 40, step: 1 },
  { group: "Bees", key: "beeThreeFrom", label: "3 bees + butterflies from", min: 1, max: 60, step: 1 },
  { group: "Bees", key: "beeSize", label: "Size", min: 0.4, max: 3, step: 0.05 },
  { group: "Bees", key: "beeSpeed", label: "Speed", min: 10, max: 200, step: 1 },
  { group: "Bees", key: "beeBuzz", label: "Buzz", min: 0, max: 5, step: 0.1 },
  { group: "Bees", key: "beeCircle", label: "Circle size", min: 4, max: 60, step: 1 },
  { group: "Bees", key: "beeStay", label: "Stay (s)", min: 0.5, max: 20, step: 0.5 },
  { group: "Bees", key: "beeVisits", label: "Plants a trip", min: 1, max: 12, step: 1 },
  { group: "Bees", key: "beeGustPush", label: "Gust push", min: 0, max: 300, step: 5 },
  { group: "Butterflies", key: "butterflyCount", label: "How many", min: 0, max: 8, step: 1 },
  { group: "Butterflies", key: "butterflySize", label: "Size", min: 0.4, max: 3, step: 0.05 },
  { group: "Butterflies", key: "butterflySpeed", label: "Speed", min: 5, max: 150, step: 1 },
  { group: "Butterflies", key: "butterflyFlap", label: "Flaps (/s)", min: 1, max: 15, step: 0.5 },
  { group: "Butterflies", key: "butterflyBob", label: "Bob", min: 0, max: 15, step: 0.5 },
  { group: "Butterflies", key: "butterflyRest", label: "Sit (s)", min: 1, max: 30, step: 0.5 },
  { group: "Butterflies", key: "butterflyVisits", label: "Plants a trip", min: 1, max: 10, step: 1 },
  { group: "Butterflies", key: "butterflyGustPush", label: "Gust push", min: 0, max: 300, step: 5 },
  { group: "Butterflies", key: "butterflyGustFlap", label: "Gust flapping", min: 0, max: 4, step: 0.1 },
  { group: "Selecting a plant", key: "scareReach", label: "Scare reach", min: 0, max: 250, step: 5 },
  { group: "Selecting a plant", key: "scarePush", label: "Scare push", min: 0, max: 300, step: 5 },
  { group: "Selecting a plant", key: "scareTime", label: "Scared for (s)", min: 0.2, max: 4, step: 0.1 },
  { group: "Selecting a plant", key: "beeAttract", label: "Bees drawn to it", min: 0, max: 1, step: 0.05 },
];

const WIND_FROM: WindFrom[] = ["left", "right", "random"];

/** Fills in anything missing or broken from DEFAULTS, so old saved settings keep working. */
function parseSettings(stored: unknown): AmbianceSettings {
  const settings = { ...DEFAULTS };
  if (typeof stored !== "object" || stored === null) return settings;
  const raw = stored as Record<string, unknown>;
  for (const { key, min, max } of NUMBER_SETTINGS) {
    const value = raw[key];
    if (typeof value === "number" && Number.isFinite(value)) settings[key] = Math.min(max, Math.max(min, value));
  }
  if (typeof raw.paused === "boolean") settings.paused = raw.paused;
  if (WIND_FROM.includes(raw.windFrom as WindFrom)) settings.windFrom = raw.windFrom as WindFrom;
  return settings;
}

const stored = createStoredJson<AmbianceSettings>("admin:ambiance", DEFAULTS, parseSettings);

/** Players always get DEFAULTS; only admin tools read the tuned copy in this browser. */
export const ambianceSettings = ADMIN_TOOLS
  ? stored
  : { get: () => DEFAULTS, set: () => {}, update: () => {}, useValue: () => DEFAULTS };

/**
 * Admin commands for the motion loop ("Gust now", "Leaves now", "Bee now", "Butterfly now"). Listeners
 * rather than state, since they are one-off events, not settings.
 */
export type AmbianceCommand = "gust" | "leaves" | "bee" | "butterfly";
const commandListeners = new Set<(command: AmbianceCommand) => void>();

export function sendAmbianceCommand(command: AmbianceCommand) {
  commandListeners.forEach((listener) => listener(command));
}

export function onAmbianceCommand(listener: (command: AmbianceCommand) => void) {
  commandListeners.add(listener);
  return () => {
    commandListeners.delete(listener);
  };
}
