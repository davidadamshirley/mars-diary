// Validate assets/trip-core.js against published numbers. Run: node scripts/trip_validate.mjs [--json]
// Sources: NASA/TM-2010-216764 (Burke, Falck & McGuire 2010, Tables 2-11), ULA Mars 2020 launch booklet (C3 14.49),
// Way et al. 2021 / Karlgaard et al. 2021 (Mars 2020 entry speed), Mars oppositions from the standard almanac dates.
import { evalTrip, minimiseC3, jdFromISO, isoFromJd, planetPos, NASA_TM_ROWS, NASA_TM_DATE_SHIFT, WINDOWS } from "../assets/trip-core.js";

const parse = (s) => { const [m, d, y] = s.split("/").map(Number); return jdFromISO(`${2000 + y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`); };

export function run() {
  const rows = NASA_TM_ROWS.map(([w, type, dep, arr, c3, v]) => {
    const sh = NASA_TM_DATE_SHIFT[w] || 0, t = evalTrip(parse(dep) + sh, parse(arr) + sh);
    return { w, type, dep, arr, shift: sh, nasaC3: c3, c3: t.c3, nasaV: v, vinf: t.vInfArr };
  });
  const asPrinted = NASA_TM_ROWS.filter(([w]) => NASA_TM_DATE_SHIFT[w]).map(([w, type, dep, arr, c3]) => ({ w, type, c3: evalTrip(parse(dep), parse(arr))?.c3, nasaC3: c3 }));
  const mins = [];
  for (const w of WINDOWS.filter((x) => x.tm)) {
    const c = jdFromISO(w.centre), b = minimiseC3(c - 60, c + 60, 100, 440, { steps: 6 });
    mins.push({ window: w.id, nasaC3: w.tm, c3: b.c3, dep: isoFromJd(b.depJd), tof: Math.round(b.tof), type: b.typeI ? "I" : "II" });
  }
  const launch = jdFromISO("2020-07-30T11:50:00Z"), entry = jdFromISO("2021-02-18T20:36:50Z"), landing = jdFromISO("2021-02-18T20:43:49Z");
  const p = evalTrip(launch, entry), p2 = evalTrip(launch, landing);
  const m2020 = { tofDays: p.tof, c3: p.c3, publishedC3: 14.49, vinf: p.vInfArr, entryInertial: p.vEntry, entryRelativePublished: 5.3247, landingC3: p2.c3 };
  // Mars opposition dates computed from the ephemeris vs almanac
  const lon = (jd) => { const e = planetPos("earth", jd), r = planetPos("mars", jd); const d = Math.atan2(r[1] - e[1], r[0] - e[0]) - Math.atan2(-e[1], -e[0]) - Math.PI; return Math.atan2(Math.sin(d), Math.cos(d)); };
  const oppositions = ["2020-10-13", "2022-12-08", "2025-01-16", "2027-02-19", "2029-03-25", "2031-05-04", "2035-09-15"].map((day) => {
    let lo = jdFromISO(day) - 5, hi = jdFromISO(day) + 5;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (lon(mid) > 0) lo = mid; else hi = mid; }
    return { almanac: day, ours: isoFromJd(lo), diffDays: +(lo - jdFromISO(day)).toFixed(1) };
  });
  return { rows, asPrinted, mins, m2020, oppositions };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = run();
  if (process.argv.includes("--json")) console.log(JSON.stringify(r, null, 1));
  else {
    console.log("NASA/TM-2010-216764 rows (dates shifted where marked)");
    for (const x of r.rows) console.log(`${x.w}${x.shift ? "+" + x.shift + "d" : ""} T${x.type}  ${x.dep}->${x.arr}  C3 ${x.nasaC3} / ${x.c3.toFixed(3)}  vinf ${x.nasaV} / ${x.vinf.toFixed(3)}`);
    console.log("\nAs printed (no shift), 2035/37/39:", r.asPrinted.map((x) => `${x.w}T${x.type} ${x.nasaC3}->${x.c3?.toFixed(1)}`).join(", "));
    console.log("\nOwn C3 minimum per window vs NASA Table 1"); for (const x of r.mins) console.log(x);
    console.log("\nMars 2020", r.m2020, "\nOppositions", r.oppositions);
  }
}
