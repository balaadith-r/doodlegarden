import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { packStrokes, unpackStrokes } from "../app/_drawing/packed";
import { luckyRollFor, PITY_AT, rollFor } from "../app/_rarity/roll";

// The rules the server trusts (TODO 103). Math.random at 0 makes every plain roll an Abysmal.
const alwaysLowest = () => mock.method(Math, "random", () => 0);

test("the PITY_AT-th roll without Legendary or better gets one, the one before doesn't", (t) => {
  t.after(() => mock.restoreAll());
  alwaysLowest();
  const before = rollFor("a", { sincePity: PITY_AT - 2, abysmals: 0 });
  assert.equal(before.rarity, "abysmal");
  assert.equal(before.pity, false);
  assert.equal(before.counters.sincePity, PITY_AT - 1);

  const pity = rollFor("b", before.counters);
  assert.equal(pity.pity, true);
  assert.equal(pity.rarity, "legendary");
  assert.equal(pity.counters.sincePity, 0);
});

test("pity never adds Ultras: an Ultra rolled on the pity roll is kept, by its usual odds (105)", (t) => {
  t.after(() => mock.restoreAll());
  mock.method(Math, "random", () => 0.999); // the top of the range is Ultra Legendary
  const roll = rollFor("u", { sincePity: PITY_AT - 1, abysmals: 0 });
  assert.equal(roll.rarity, "ultra-legendary");
  assert.equal(roll.pity, false);
  assert.equal(roll.counters.sincePity, 0);
});

test("a lucky pick needs 3 Abysmals and spends them", (t) => {
  t.after(() => mock.restoreAll());
  alwaysLowest();
  assert.equal(luckyRollFor("p", { sincePity: 0, abysmals: 2 }), null);

  // Three Abysmals rolled: one comes back as a point.
  const pick = luckyRollFor("p", { sincePity: 0, abysmals: 4 });
  assert.ok(pick);
  assert.deepEqual(pick.luckyRolls, ["abysmal", "abysmal", "abysmal"]);
  assert.equal(pick.counters.abysmals, 4 - 3 + 1);
  assert.equal(pick.counters.sincePity, 1);
});

test("a lucky pick still gets pity: its best pointer becomes Legendary or better", (t) => {
  t.after(() => mock.restoreAll());
  alwaysLowest();
  const pick = luckyRollFor("p", { sincePity: PITY_AT - 1, abysmals: 3 });
  assert.ok(pick?.pity);
  assert.equal(pick.rarity, "legendary");
  assert.ok(pick.luckyRolls?.includes("legendary"));
  assert.equal(pick.counters.sincePity, 0);
});

test("packing then unpacking gives the same strokes", () => {
  const strokes = [
    { tool: "pen" as const, points: [10, 20, 10.5, 21.3, 12.1, 19.9, 300, 0] },
    { tool: "eraser" as const, points: [0, 0] },
    { tool: "pen" as const, points: [] },
  ];
  assert.deepEqual(unpackStrokes(packStrokes(strokes)), strokes);
});

test("junk unpacks to null", () => {
  const packed = packStrokes([{ tool: "pen", points: [1, 2, 3, 4] }]);
  for (const junk of ["", "1", "2" + packed.slice(1), packed.slice(0, -2), packed + "AA", "1!!!!", "<svg onload=alert(1)>"]) {
    assert.equal(unpackStrokes(junk), null, junk);
  }
});
