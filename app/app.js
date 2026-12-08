/* Comparison views: (1) county map + comparison bars (T2), (2) worst-days list (T7).
   Reads ../data/processed/{counties,county_year,state_year,worst_days}.csv and ./counties-10m.json.
   Integration: this file dispatches a window "aqi:select" CustomEvent when a county or worst-day row is chosen,
   and listens for the same event from other views:
     window.dispatchEvent(new CustomEvent("aqi:select", {detail: {fips: "13121", year: 2020, date: "2020-09-12", source: "calendar"}}))
*/
(function () {
"use strict";
const $ = id => document.getElementById(id), tip = $("tip");
const DATA = "../data/processed/";
const SKIP_STATES = ["60", "66", "69", "78"];                 // territories the map projection cannot draw
const FADE_BELOW = 0.75;                                     // completeness under 75% of days -> faded
const FIXED_CAP = 30;
const MIN_AQI_SCALE = 500;

let CY = new Map(), SY = new Map(), names = {}, W = [], years = [];
let allF, allG, states, feats = [], nbIdx = [];
let year, stateId = "13", stateName = "Georgia", sel = null, on = null, sortBy = "aqi", cap = 20;
// shared dashboard filters, matching the county profile defaults
let sharedYear0 = 2005;
let sharedYear1 = 2025;
let sharedPollutant = "";
const map = d3.select("#map");

const fmt = d3.format(".1f");
const clean = s => (s || "").trim();
const label = (fips, f) => names[fips] ? names[fips].county + " County" : (f ? f.properties.name + " County" : fips);
const status = m => { $("status").textContent = m || ""; };
const col = p => d3.interpolateYlOrRd(0.08 + 0.87 * Math.min(p / cap, 1));

/* ---------- load ---------- */
async function load() {
  const num = d => +d;
  const [counties, cy, sy, wd, topo] = await Promise.all([
    d3.csv(DATA + "counties.csv"),
    // make additional CSV attributes accessible for integration
    d3.csv(DATA + "county_year.csv", r => ({
      fips: r.fips,
      year: +r.year,
      reported: +r.days_reported,
      unhealthy: +r.unhealthy_days,
      ozone: +r.unhealthy_ozone,
      pm25: +r.unhealthy_pm25,
      other: +r.unhealthy_other,
      pm10: +r.unhealthy_pm10,
      no2: +r.unhealthy_no2,
      co: +r.unhealthy_co,
      daysInYear: +r.days_in_year,
      completeness: +r.completeness,
      pct: +r.pct_unhealthy
    })),
    d3.csv(DATA + "state_year.csv", r => ({code: r.state_code, year: +r.year, avg: +r.state_avg_pct_unhealthy, n: +r.counties})),
    d3.csv(DATA + "worst_days.csv", r => ({fips: r.fips, state: clean(r.state), county: clean(r.county), date: r.date, year: +r.date.slice(0, 4), aqi: +(r.aqi_raw || r.aqi), capped: +r.aqi, param: r.param, smoke: r.smoke_likely === "True"})),
    d3.json("counties-10m.json")
  ]);
  counties.forEach(c => { names[c.fips] = {county: clean(c.county), state: clean(c.state)}; });
  cy.forEach(r => CY.set(r.fips + "|" + r.year, r));
  sy.forEach(r => SY.set(r.code + "|" + r.year, r));
  W = wd;
  years = Array.from(new Set(cy.map(r => r.year))).sort((a, b) => a - b);
  allF = topojson.feature(topo, topo.objects.counties).features; allG = topo.objects.counties.geometries;
  const hasData = new Set(cy.map(r => r.fips.slice(0, 2)));
  states = topojson.feature(topo, topo.objects.states).features.map(s => ({id: s.id, name: s.properties.name}))
    .filter(s => !SKIP_STATES.includes(s.id) && hasData.has(s.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------- shared filter aggregation ---------- */

function countyStats(fips) {
  let reported = 0;
  let unhealthy = 0;
  let totalDays = 0;

  for (let y = sharedYear0; y <= sharedYear1; y++) {
    const days = new Date(Date.UTC(y + 1, 0, 1)) -
                 new Date(Date.UTC(y, 0, 1));

    totalDays += days / 86400000;

    const r = CY.get(fips + "|" + y);

    if (!r) continue;

    // calculate unhealthy days based on selected pollutant
    reported += r.reported;

    // calculate unhealthy days for selected defining pollutant
    switch (sharedPollutant) {
      case "Ozone":
        unhealthy += r.ozone;
        break;

      case "PM2.5":
        unhealthy += r.pm25;
        break;

      case "PM10":
        unhealthy += r.pm10;
        break;

      case "NO2":
        unhealthy += r.no2;
        break;

      case "CO":
        unhealthy += r.co;
        break;

      default:
        unhealthy += r.unhealthy;
        break;
    }

  }

  if (!reported) return null;

  return {
    fips,
    reported,
    unhealthy,
    completeness: reported / totalDays,
    pct: 100 * unhealthy / reported
  };
}

/* ---------- map ---------- */
function loadState(id, keepFips) {
  stateId = id; stateName = states.find(s => s.id === id).name; $("state").value = id;
  const idx = []; allF.forEach((f, i) => { if (f.id.startsWith(id)) idx.push(i); });
  feats = idx.map((i, k) => Object.assign({}, allF[i], {k}));
  nbIdx = topojson.neighbors(idx.map(i => allG[i]));            // shared borders within the state
  const fc = {type: "FeatureCollection", features: feats}, [cx, cy] = d3.geoCentroid(fc);
  let proj = d3.geoConicConformal().rotate([-cx, 0]).center([0, cy]).parallels([cy - 2, cy + 2]).fitSize([520, 520], fc), path = d3.geoPath(proj), b = path.bounds(fc);
  if (!isFinite(b[0][0])) { proj = d3.geoAlbersUsa().fitSize([520, 520], fc); path = d3.geoPath(proj); b = path.bounds(fc); }
  map.attr("viewBox", [b[0][0] - 4, b[0][1] - 4, b[1][0] - b[0][0] + 8, b[1][1] - b[0][1] + 8].join(" ")).attr("aria-label", stateName + " counties");
  map.selectAll("path.county").remove();
  map.selectAll("path.county").data(feats).join("path").attr("class", "county").attr("d", path)
    .on("click", (e, f) => pick(f))
    .on("keydown", (e, f) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(f); } })
    .on("mousemove", (e, f) => {
      tip.style.display = "block"; tip.style.left = e.clientX + 12 + "px"; tip.style.top = e.clientY + 12 + "px";
    
      // display country statistics and monitoring voerage for selected year range
      const r = countyStats(f.id), nm = label(f.id, f);

      // Display county statistics for selected period and pollutant
      tip.textContent = !r
        ? nm + ": no statistics available for the selected filters"
        : nm + ": " + fmt(r.pct) +
          "% of reported days above AQI 100" +
          (sharedPollutant ? " from " + sharedPollutant : "") +
          " (" + r.unhealthy + " of " + r.reported +
          " days reported" +
          (r.completeness < FADE_BELOW
            ? "; only " + Math.round(100 * r.completeness) +
              "% of the selected period covered"
            : "") + ")";
    })
    .on("mouseleave", () => tip.style.display = "none");
  
  // determines ounty availability based on entire selected period
  const withData = feats.filter(f => countyStats(f.id));
  sel = keepFips ? feats.find(f => f.id === keepFips) : null;
  if (!sel) {
    sel = d3.greatest(withData, f => countyStats(f.id).pct) || null;
  }
  draw();
}

function pick(f) {
  if (!countyStats(f.id)) return;

  sel = f;
  on = null;
  draw();

  announce({
    fips: f.id,
    year: sharedYear1
  });
}

function draw() {
  $("yr1").textContent = sharedYear0 === sharedYear1
    ? sharedYear0
    : sharedYear0 + "–" + sharedYear1;

  // update map description to reflect selected pollutant
  $("map-pollutant").textContent = sharedPollutant
    ? "from " + sharedPollutant
    : "";

  const rec = feats.map(f => countyStats(f.id));
  const have = rec.filter(Boolean);

if (!have.length) {
    map.selectAll(".county").attr("fill", "url(#hatch)").attr("tabindex", null).attr("role", null).classed("partial", false).style("stroke", null);
    d3.select("#bars").selectAll("*").remove();
    $("cov").textContent = "0 of " + feats.length + " counties have monitors."; $("cmpnote").textContent = "No monitor data for " + stateName + " in " + year + ".";
    $("lg").style.background = ""; $("lgmax").textContent = ""; strip(); rows(); return;
  }
  cap = $("fixed").checked ? FIXED_CAP : Math.max(5, Math.ceil(d3.max(have, r => r.pct) / 5) * 5);
  $("lg").style.background = "linear-gradient(90deg," + col(0) + "," + col(cap) + ")"; $("lgmax").textContent = cap + "%+";
  const partial = have.filter(r => r.completeness < FADE_BELOW).length;
  // display monitoring coverage across counties for selected period
  $("cov").textContent =
    have.length + " of " + feats.length +
    " counties have monitor data" +
    (partial
      ? " (" + partial + " faded: under 75% of days reported)"
      : "") +
    "; the rest are hatched.";

  const nb = new Set(sel ? nbIdx[sel.k] : []);
  map.selectAll(".county").attr("fill", f => { const r = rec[f.k]; return r ? col(r.pct) : "url(#hatch)"; })
    .classed("partial", f => rec[f.k] && rec[f.k].completeness < FADE_BELOW).classed("nd", f => !rec[f.k])
    .attr("tabindex", f => rec[f.k] ? 0 : null).attr("role", f => rec[f.k] ? "button" : null)
    .attr("aria-label", f => label(f.id, f) + ", " + (rec[f.k] ? fmt(rec[f.k].pct) + "% unhealthy days" : "no data"))
    .style("stroke", f => f === sel || nb.has(f.k) ? "var(--ink)" : null).style("stroke-width", f => f === sel ? "3px" : nb.has(f.k) ? "2px" : null)
    .style("stroke-dasharray", f => nb.has(f.k) ? "4 2" : null);
  map.selectAll(".county").filter(f => nb.has(f.k)).raise(); map.selectAll(".county").filter(f => f === sel).raise();

  // condition when selected county has no data within particular year range
  if (!sel || !rec[sel.k]) {
    d3.select("#bars").selectAll("*").remove();

    $("cmpnote").textContent =
      "The selected county has no monitor data in this period.";

    strip();
    rows();
    return;
  }

  const s = rec[sel.k].pct;
  const nv = [...nb]
    .map(k => rec[k])
    .filter(Boolean)
    .map(r => r.pct);

  const na = nv.length ? d3.mean(nv) : null;
  const ga = d3.mean(have, r => r.pct);
  const data = [[label(sel.id), s, "var(--sel)"]];
  if (na !== null) data.push(["Neighbors avg", na, "var(--neutral)"]);
  data.push([stateName + " avg", ga, "var(--neutral)"]);
  const bcap = Math.max(5, Math.ceil(d3.max(data, d => d[1]) / 5) * 5);
  const X0 = 150, x = d3.scaleLinear([0, bcap], [X0, 440]), y = d3.scaleBand(d3.range(data.length), [4, 96]).padding(.3);
  const svg = d3.select("#bars"); svg.selectAll("*").remove();
  svg.append("g").attr("class", "axis").attr("transform", "translate(0,102)").call(d3.axisBottom(x).ticks(5).tickFormat(d => d + "%"));
  const g = svg.selectAll("g.b").data(data).join("g").attr("class", "b").attr("transform", (d, i) => "translate(0," + y(i) + ")");
  g.append("text").attr("class", "blabel").attr("x", X0 - 6).attr("y", y.bandwidth() / 2).attr("dy", "0.35em").attr("text-anchor", "end").text(d => d[0]);
  g.append("rect").attr("x", X0).attr("height", y.bandwidth()).attr("fill", d => d[2]).attr("width", d => Math.max(1, x(d[1]) - X0)).attr("rx", 2);
  g.append("text").attr("class", "bval").attr("x", d => x(d[1]) + 6).attr("y", y.bandwidth() / 2).attr("dy", "0.35em").text(d => fmt(d[1]) + "%");
  svg.append("line").attr("x1", X0).attr("x2", X0).attr("y1", 0).attr("y2", 100).attr("stroke", "var(--mute)");
  const cmp = (a, b) => fmt(Math.abs(a - b)) + " points " + (a >= b ? "above" : "below");
  const rs = rec[sel.k];
  $("cmpnote").textContent = label(sel.id) + " is " + cmp(s, ga) + " the state average" + (na !== null ? " and " + cmp(s, na) + " the average of its " + nv.length + " neighbors with data" : "; none of its neighbors have monitor data") +
    ". " + stateName + " average covers " + have.length + " counties." + (rs.completeness < FADE_BELOW ? " Caution: " + label(sel.id) + " reported only " + Math.round(100 * rs.completeness) + "% of days in the selected period, so its share may not be representative." : "") + " Bars start at 0%.";
  strip(); rows();
}

/* ---------- worst days list ---------- */
function rows() {
  const p = sharedPollutant;
  const k = $("smk").checked;
  const y0 = sharedYear0;
  const y1 = sharedYear1;
  const n = +$("topn").value;
  $("wrange").textContent = (y0 === years[0] && y1 === years[years.length - 1] ? "all years on record" : y0 + "–" + y1) + (p ? ", " + p : "") + (k ? ", smoke-likely" : "");
  
  // filter extreme events before ranking using consistent tie-breaking
  const list = W.filter(r =>
    (!p || r.param === p) &&
    (!k || r.smoke) &&
    r.year >= y0 &&
    r.year <= y1
  )
  .sort((a, b) =>
    b.aqi - a.aqi ||
    a.date.localeCompare(b.date) ||
    a.fips.localeCompare(b.fips)
  )
  .slice(0, n);
  
  if (sortBy === "date") list.sort((a, b) => b.date.localeCompare(a.date) || b.aqi - a.aqi);
  const tb = $("rows"); tb.innerHTML = list.length ? "" : "<tr><td colspan=5 style='color:var(--mute)'>No county-days match. Widen the years or clear a filter.</td></tr>";
  list.forEach(r => {
    const tr = document.createElement("tr"); tr.className = "row" + (on && on.fips === r.fips && on.date === r.date ? " on" : ""); tr.tabIndex = 0;
    tr.innerHTML = "<td>" + r.county + ", " + r.state + "</td><td>" + r.date + "</td><td class='num' title='" + (r.aqi > MIN_AQI_SCALE ? "Beyond the 0–500 index scale" : "") + "'>" + r.aqi.toLocaleString() + "</td><td>" + r.param + "</td><td>" + (r.smoke ? "<span class='flag'>Smoke-likely</span>" : "–") + "</td>";
    const go = () => openDay(r);
    tr.onclick = go; tr.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
    tb.appendChild(tr);
  });
}

function openDay(r) {                                           // click-through: that county, that date
  on = r; year = r.year;
  const id = r.fips.slice(0, 2);
  if (states.some(s => s.id === id)) loadState(id, r.fips); else draw();
  announce({fips: r.fips, year: r.year, date: r.date});
}

/* ---------- selection strip and cross-view events ---------- */
function strip() {
  const el = $("strip");
  if (on) el.innerHTML = "County profile opens on <strong>" + on.county + ", " + on.state + "</strong>, <strong>" + on.date + "</strong> (AQI " + on.aqi.toLocaleString() + ", " + on.param + (on.smoke ? ", smoke-likely" : "") + ").";
  // display selected county and shared year range
  else if (sel) {
    const period = sharedYear0 === sharedYear1
      ? String(sharedYear0)
      : sharedYear0 + "–" + sharedYear1;

    el.innerHTML =
      "Selected county: <strong>" +
      label(sel.id) + ", " + stateName +
      "</strong> | " + period +
      ". Click a worst-days row to explore a specific date.";
  }
  else el.textContent = "";
}
function announce(detail) { window.dispatchEvent(new CustomEvent("aqi:select", {detail: Object.assign({source: "comparison"}, detail)})); }
window.addEventListener("aqi:select", e => {                    // selection made in another view
  const d = e.detail || {}; if (d.source === "comparison" || !d.fips) return;
  if (d.year && years.includes(+d.year)) year = +d.year;
  on = d.date ? {fips: d.fips, county: clean((names[d.fips] || {}).county), state: clean((names[d.fips] || {}).state), date: d.date, aqi: d.aqi || 0, param: d.param || "", smoke: !!d.smoke} : null;
  const id = d.fips.slice(0, 2); if (states.some(s => s.id === id)) loadState(id, d.fips);
});

/* ---------- shared dashboard filters ---------- */

window.addEventListener("aqi:filters", e => {
  const d = e.detail || {};

  if (d.source !== "profile" || !years.length) return;

  sharedYear0 = +d.year0;
  sharedYear1 = +d.year1;
  sharedPollutant = d.pollutant || "";

  year = sharedYear1;

  // clear selected extreme event if outside filters
  if (on && (
    +on.date.slice(0, 4) < sharedYear0 ||
    +on.date.slice(0, 4) > sharedYear1 ||
    (sharedPollutant && on.param !== sharedPollutant)
  )) {
    on = null;
  }

  draw();
});

/* ---------- startup ---------- */
async function init() {
  if (location.protocol === "file:") { status("This page loads data files, so open it through a web server (from the repo root run: python3 -m http.server 8000, then visit http://localhost:8000/app/)."); return; }
  try { status("Loading data…"); await load(); } catch (err) { status("Could not load data (" + err.message + "). Run prep/build_data.py first and serve from the repo root."); return; }
  $("range").textContent = years[0] + "–" + years[years.length - 1];
  $("state").innerHTML = states.map(s => "<option value='" + s.id + "'>" + s.name + "</option>").join("");
  year = years[years.length - 1];
  $("state").onchange = e => { on = null; loadState(e.target.value); announce({fips: sel ? sel.id : null, year}); };
  $("fixed").onchange = draw;
  ["smk", "topn"].forEach(id => $(id).onchange = rows);  document.querySelectorAll("th button[data-s]").forEach(b => b.onclick = () => { sortBy = b.dataset.s; rows(); });
  status(""); loadState(stateId);
}
init();
})();
