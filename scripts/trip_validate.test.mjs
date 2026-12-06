import test from "node:test";
import assert from "node:assert/strict";
import { run } from "./trip_validate.mjs";
import { lambert, propagate, planetPos, AU, MU_SUN, jdFromISO } from "../assets/trip-core.js";

const r = run();
test("matches all 40 NASA/TM-2010-216764 rows (C3 within 0.05, v-inf within 0.02)", () => {
  assert.equal(r.rows.length, 40);
  for (const x of r.rows) { assert.ok(Math.abs(x.c3 - x.nasaC3) < 0.05, `${x.w} ${x.type} C3`); assert.ok(Math.abs(x.vinf - x.nasaV) < 0.02, `${x.w} ${x.type} vinf`); }
});
test("own minimum C3 per window matches NASA Table 1 within 0.02", () => {
  for (const x of r.mins) assert.ok(Math.abs(x.c3 - x.nasaC3) < 0.02, `${x.window}: ${x.c3} vs ${x.nasaC3}`);
});
test("Mars 2020: C3 within 0.02 of 14.49, entry speed within 0.3 of the published planet-relative figure", () => {
  assert.ok(Math.abs(r.m2020.c3 - 14.49) < 0.02);
  assert.ok(Math.abs(r.m2020.entryInertial - r.m2020.entryRelativePublished) < 0.3);
});
test("Mars oppositions within 1.5 days of the almanac", () => { for (const o of r.oppositions) assert.ok(Math.abs(o.diffDays) < 1.5, o.almanac); });
test("Lambert round trip: propagating v1 for the flight time lands on r2", () => {
  const a = jdFromISO("2028-12-01"), b = a + 250, r1 = planetPos("earth", a), r2 = planetPos("mars", b);
  const s = lambert(r1, r2, 250 * 86400), p = propagate(r1, s.v1, 250 * 86400);
  assert.ok(Math.hypot(p.r[0] - r2[0], p.r[1] - r2[1], p.r[2] - r2[2]) < 50, "miss distance < 50 km");
});
test("Earth at J2000 is where JPL says (-0.177, 0.967, 0) AU", () => {
  const e = planetPos("earth", 2451545.0); assert.ok(Math.abs(e[0] / AU + 0.1771) < 0.001 && Math.abs(e[1] / AU - 0.9672) < 0.001);
});
