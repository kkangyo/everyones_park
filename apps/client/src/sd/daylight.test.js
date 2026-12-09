import test from "node:test";
import assert from "node:assert/strict";
import { parkDaylight } from "./daylight.js";

const at = (time) => parkDaylight(Date.parse(`2026-12-09T${time}:00+09:00`));

test("KST day/night boundaries and midnight", () => {
  for (const time of ["00:00", "05:59", "06:00", "19:00", "23:59"]) assert.equal(at(time), 0, time);
  for (const time of ["07:00", "12:00", "18:00"]) assert.equal(at(time), 1, time);
  assert.equal(parkDaylight(Date.parse("2026-12-08T22:00:00Z")), 1);
  assert.equal(parkDaylight(Date.parse("2026-12-09T10:00:00Z")), 0);
});

test("dawn and dusk change smoothly and stay within range", () => {
  assert.equal(at("06:30"), 0.5);
  assert.equal(at("18:30"), 0.5);
  for (let minute = 0; minute < 60; minute++) {
    const mm = String(minute).padStart(2, "0");
    const next = String(minute + 1).padStart(2, "0");
    const dawn = at(`06:${mm}`), dusk = at(`18:${mm}`);
    assert.ok(dawn >= 0 && dawn <= 1 && dusk >= 0 && dusk <= 1);
    if (minute < 59) {
      assert.ok(dawn < at(`06:${next}`));
      assert.ok(dusk > at(`18:${next}`));
    }
  }
});
