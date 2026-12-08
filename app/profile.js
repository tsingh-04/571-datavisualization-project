/* County profile: views 3-5 of the dashboard (Deliverable 2).
   3. Monthly bars (T1, T5): average unhealthy days (AQI above 100) per year in each month, stacked by the
      pollutant that set the AQI. Click a month to show it in the calendar.
   4. Yearly trend (T3, T6): unhealthy days per year, stacked by pollutant, with a dashed baseline average.
      Years with under 75% of days reported are faded. Drag across years to set the year range.
   5. Month calendar (T4): one row per year, one square per day of the selected month, colored by EPA AQI category.
   Controls: county search, year range, pollutant, baseline period, count / % of reported days, data completeness.

   Data: ../data/processed/counties.csv and ../data/processed/calendar/{fips}.csv (one row per day for one county:
   date, aqi, pollutant). All three views are counted from the selected county's file.
   Linked to the comparison views (app.js) through window events:
     listens "aqi:select" {fips, date?}                 show that county; a date opens the calendar on that day, outlined
     sends   "aqi:select" {fips, year, date?, source: "profile"}   on search and on a calendar day click
     sends   "aqi:filters" {year0, year1, pollutant, source: "profile"}   when the year range or pollutant changes */
(function () {
"use strict";
const $ = id => document.getElementById(id);
const DATA = "../data/processed/";
const FADE_BELOW = 0.75;                                   // years with under 75% of days reported are faded
const KEYS = ["ozone", "pm25", "other"], KEY_LABEL = {ozone: "Ozone", pm25: "PM2.5", other: "Other"};
const OTHER = ["PM10", "NO2", "CO"];                       // pollutants stacked together as "other"
const CATS = [                                             // EPA AQI categories and colors
  {max: 50, name: "Good", color: "#00e400", health: "Air quality is satisfactory."},
  {max: 100, name: "Moderate", color: "#ffff00", health: "Acceptable; a few unusually sensitive people may be affected."},
  {max: 150, name: "Unhealthy for sensitive groups", color: "#ff7e00", health: "People with lung or heart disease, older adults and children may be affected."},
  {max: 200, name: "Unhealthy", color: "#ff0000", health: "Everyone may feel effects; sensitive groups may feel more serious effects."},
  {max: 300, name: "Very unhealthy", color: "#8f3f97", health: "Health alert: everyone is at higher risk."},
  {max: Infinity, name: "Hazardous", color: "#7e0023", health: "Emergency conditions: everyone is likely to be affected."}
];
const ABBR = {"01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL", "13": "GA",
  "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME", "24": "MD", "25": "MA", "26": "MI",
  "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH", "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND",
  "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI", "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA",
  "53": "WA", "54": "WV", "55": "WI", "56": "WY", "66": "GU", "72": "PR", "78": "VI", "80": "Mexico", "CC": "Canada"};

const fmt1 = d3.format(".1f"), int = d3.format(",");
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"}[c]));
const monthName = m => d3.timeFormat("%B")(new Date(2000, m - 1, 1));
const monthShort = m => d3.timeFormat("%b")(new Date(2000, m - 1, 1));
const daysInYear = y => (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 366 : 365;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y, m, d) => y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
const longDate = s => d3.utcFormat("%a, %b %-d, %Y")(new Date(s + "T00:00:00Z"));
const category = aqi => CATS.find(c => aqi <= c.max);
const span = (a, b) => a === b ? String(a) : a + "–" + b;

// Profile selection. Defaults follow the Deliverable 2 mockup: Fulton County, GA, 2005–2025, baseline 2005–2009, August.
const st = {fips: "13121", y0: 2005, y1: 2025, pol: "", b0: 2005, b1: 2009, unit: "count", month: 8, date: null};
let counties = new Map(), byPlace = new Map(), YEARS = [], C = null, loadToken = 0;
const cache = new Map();
const tip = $("tip") || document.body.appendChild(Object.assign(document.createElement("div"), {id: "tip", className: "tip"}));

/* ---------- names ---------- */
function label(fips) {                                     // "Fulton County", "Orleans Parish", "Baltimore City"
  const c = counties.get(fips); if (!c) return fips;
  const s = fips.slice(0, 2), n = c.county;
  if (s === "11") return "District of Columbia";
  if (s === "22") return n + " Parish";
  if (["02", "66", "72", "78", "80", "CC"].includes(s) || /city$/i.test(n)) return n;
  return n + " County";
}
const place = fips => fips.startsWith("11") ? "District of Columbia" : label(fips) + ", " + (ABBR[fips.slice(0, 2)] || "");
const short = fips => (counties.get(fips) || {}).county || fips;

/* ---------- tooltip ---------- */
function showTip(e, html) {
  tip.innerHTML = html; tip.style.display = "block";
  const r = tip.getBoundingClientRect();
  let x = e.clientX + 14, y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  tip.style.left = x + "px"; tip.style.top = y + "px";
}
const hideTip = () => { tip.style.display = "none"; };

/* ---------- data ---------- */
// Index one county's rows (date, aqi, pollutant): days by year-month, and day counts per year-month and per year.
// Each count is {rep: days reported, Ozone: unhealthy ozone days, "PM2.5": ..., PM10, NO2, CO}.
function index(rows) {
  const days = new Map(), ym = new Map(), yr = new Map();
  const blank = () => ({rep: 0, Ozone: 0, "PM2.5": 0, PM10: 0, NO2: 0, CO: 0});
  let first = Infinity, last = -Infinity;
  for (const r of rows) {
    const y = +r.date.slice(0, 4), m = +r.date.slice(5, 7), d = +r.date.slice(8, 10), k = y * 100 + m, a = +r.aqi, p = r.pollutant;
    if (!days.has(k)) days.set(k, []);
    days.get(k)[d - 1] = {aqi: a, p};
    if (!ym.has(k)) ym.set(k, blank());
    if (!yr.has(y)) yr.set(y, blank());
    const g = ym.get(k), h = yr.get(y);
    g.rep++; h.rep++;
    if (a > 100 && p in g) { g[p]++; h[p]++; }
    if (y < first) first = y;
    if (y > last) last = y;
  }
  return {days, ym, yr, first, last};
}

// Unhealthy days by pollutant group, under the pollutant filter.
function split(g) {
  const f = st.pol;
  if (!f) return {ozone: g.Ozone, pm25: g["PM2.5"], other: d3.sum(OTHER, k => g[k])};
  return {ozone: f === "Ozone" ? g.Ozone : 0, pm25: f === "PM2.5" ? g["PM2.5"] : 0, other: OTHER.includes(f) ? g[f] : 0};
}
// count: unhealthy days; pct: % of reported days
const toUnit = (n, rep) => st.unit === "count" ? n : (rep ? 100 * n / rep : 0);

function yearRow(y) {
  const g = C.yr.get(y), rep = g ? g.rep : 0, raw = g ? split(g) : {ozone: 0, pm25: 0, other: 0}, v = {};
  KEYS.forEach(k => { v[k] = toUnit(raw[k], rep); });
  return {year: y, rep, raw, v, total: d3.sum(KEYS, k => v[k]), comp: rep / daysInYear(y)};
}
function baseline() {                                      // mean yearly value over baseline years with data
  const rows = d3.range(st.b0, st.b1 + 1).map(yearRow).filter(d => d.rep);
  return rows.length ? {v: d3.mean(rows, d => d.total), n: rows.length} : null;
}
function completeness() {
  let rep = 0, days = 0;
  for (let y = st.y0; y <= st.y1; y++) { days += daysInYear(y); rep += C.yr.has(y) ? C.yr.get(y).rep : 0; }
  return {rep, days, pct: rep / days};
}
const polWords = () => st.pol ? " from " + st.pol : "";
const polOnly = () => st.pol ? " Only days set by " + st.pol + " count." : "";
const unitWord = v => st.unit === "count" ? fmt1(v) + " day" + (Math.abs(v - 1) < 0.05 ? "" : "s") : fmt1(v) + "%";

/* ---------- page ---------- */
const TEMPLATE = `
<div class="pf-top">
  <h2 id="profile-title">County profile</h2>
  <span class="pf-since" id="pf-since"></span>
</div>
<p class="pf-sub">Shown for the county picked here, on the map, or in the worst-days list. A day is unhealthy when its AQI is above 100.</p>
<div class="pf-ctl" role="group" aria-label="County profile controls">
  <label class="pf-search">County <input id="pf-q" list="pf-counties" placeholder="Search a county" autocomplete="off" spellcheck="false"></label>
  <datalist id="pf-counties"></datalist>
  <span class="pf-field">Years <select id="pf-y0" aria-label="First year"></select>–<select id="pf-y1" aria-label="Last year"></select></span>
  <label class="pf-field">Pollutant <select id="pf-pol"><option value="">All</option><option>Ozone</option><option>PM2.5</option><option>PM10</option><option>NO2</option><option>CO</option></select></label>
  <span class="pf-field">Baseline <select id="pf-b0" aria-label="Baseline first year"></select>–<select id="pf-b1" aria-label="Baseline last year"></select></span>
  <span class="pf-seg" role="group" aria-label="Show unhealthy days as"><button type="button" data-unit="count">Count</button><button type="button" data-unit="pct">% of reported days</button></span>
  <span class="pf-chip" id="pf-complete" tabindex="0"></span>
</div>
<p class="pf-msg" id="pf-msg" role="status"></p>
<div class="pf-grid">
  <div class="pf-card">
    <div class="pf-h"><h3>3. Monthly bars</h3><span class="pf-task">T1, T5</span></div>
    <p class="pf-note" id="pf-mnote"></p>
    <svg id="pf-months" role="group" aria-label="Unhealthy days by month"></svg>
    <div class="pf-key"><span><i class="sw" style="background:var(--pf-ozone)"></i>Ozone</span><span><i class="sw" style="background:var(--pf-pm25)"></i>PM2.5</span><span><i class="sw" style="background:var(--pf-other)"></i>Other (PM10, NO2, CO)</span></div>
    <p class="pf-hint">Click a month to show it in the calendar.</p>
  </div>
  <div class="pf-card">
    <div class="pf-h"><h3>4. Yearly trend</h3><span class="pf-task">T3, T6</span></div>
    <p class="pf-note" id="pf-tnote"></p>
    <svg id="pf-trend" role="img" aria-labelledby="pf-tnote"></svg>
    <div class="pf-key"><span><i class="ln"></i>Baseline average</span><span><i class="sw pf-fadesw"></i>Faded: under 75% of days reported</span><span><i class="sw pf-rangesw"></i>Year range</span></div>
    <p class="pf-hint">Drag across years to set the year range. Hover a year for its change from the baseline.</p>
  </div>
</div>
<div class="pf-card pf-calcard">
  <div class="pf-h"><h3 id="pf-caltitle">5. Month calendar</h3>
    <span class="pf-mnav"><button type="button" id="pf-prev" aria-label="Previous month">‹</button><button type="button" id="pf-next" aria-label="Next month">›</button><span class="pf-task">T4</span></span></div>
  <p class="pf-note" id="pf-calnote"></p>
  <svg id="pf-cal" role="img" aria-labelledby="pf-calnote"></svg>
  <div class="pf-key" id="pf-calkey"></div>
</div>`;

function mount() {
  const root = $("profile");
  root.innerHTML = TEMPLATE;
  
  // move shared dashboard controls to top of page
  const sharedControls = $("shared-controls");
  const controls = root.querySelector(".pf-ctl");

  if (sharedControls && controls) {
    sharedControls.appendChild(controls);
    controls.setAttribute("aria-label", "Shared dashboard controls");
  }

  const yearOpts = YEARS.map(y => "<option>" + y + "</option>").join("");
  ["pf-y0", "pf-y1", "pf-b0", "pf-b1"].forEach(id => { $(id).innerHTML = yearOpts; });
  $("pf-counties").innerHTML = Array.from(byPlace.keys()).map(p => "<option value=\"" + esc(p) + "\">").join("");
  $("pf-calkey").innerHTML = CATS.map(c => "<span><i class='sw' style='background:" + c.color + "'></i>" + c.name + "</span>").join("") +
    "<span><i class='sw pf-ndsw'></i>No data</span><span><i class='sw pf-selsw'></i>Selected day</span>";

  const q = $("pf-q");
  q.onfocus = () => q.select();
  q.onchange = () => search(q.value);
  q.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); search(q.value); } if (e.key === "Escape") { q.value = place(st.fips); q.blur(); } };
  $("pf-y0").onchange = $("pf-y1").onchange = e => {
    let a = +$("pf-y0").value, b = +$("pf-y1").value;
    if (a > b) { if (e.target.id === "pf-y0") b = a; else a = b; }
    setRange(a, b);
  };
  $("pf-b0").onchange = $("pf-b1").onchange = e => {
    let a = +$("pf-b0").value, b = +$("pf-b1").value;
    if (a > b) { if (e.target.id === "pf-b0") b = a; else a = b; }
    st.b0 = a; st.b1 = b; render();
  };
  $("pf-pol").onchange = e => { st.pol = e.target.value; render(); announceFilters(); };
  document.querySelectorAll(".pf-seg button").forEach(b => { b.onclick = () => { st.unit = b.dataset.unit; render(); }; });
  $("pf-prev").onclick = () => pickMonth(st.month === 1 ? 12 : st.month - 1);
  $("pf-next").onclick = () => pickMonth(st.month === 12 ? 1 : st.month + 1);
}

function search(text) {
  const t = text.trim().toLowerCase();
  if (!t) return;
  let fips = byPlace.get(Array.from(byPlace.keys()).find(p => p.toLowerCase() === t));
  if (!fips) {                                             // "fulton", "fulton ga", "king wa"
    const words = t.replace(/,/g, " ").split(/\s+/).filter(Boolean);
    const hits = Array.from(byPlace).filter(([p]) => words.every(w => p.toLowerCase().includes(w)));
    fips = ((hits.find(([p]) => p.toLowerCase().startsWith(words[0])) || hits[0]) || [])[1];
  }
  if (!fips) { msg("No county matches “" + esc(text.trim()) + "”. Try a county name, optionally with its state, e.g. “King WA”."); return; }
  $("pf-q").blur();
  st.date = null;
  setCounty(fips).then(() => announceCounty());
}

/* ---------- selection changes ---------- */
async function setCounty(fips) {
  st.fips = fips;
  const token = ++loadToken;
  let data = cache.get(fips);
  if (!data) {
    try { data = index(await d3.csv(DATA + "calendar/" + fips + ".csv")); cache.set(fips, data); }
    catch (err) {
      if (token !== loadToken) return;
      C = null; header();
      msg("No calendar data for " + esc(place(fips)) + ". These files aren't committed; build them once from the repo root with: <code>python3 prep/build_data.py --calendar-only</code>");
      ["pf-months", "pf-trend", "pf-cal"].forEach(id => d3.select("#" + id).selectAll("*").remove());
      return;
    }
  }
  if (token !== loadToken) return;                        // a newer selection won
  C = data; render();
}

function setRange(a, b) {
  if (a === st.y0 && b === st.y1) { render(); return; }
  st.y0 = a; st.y1 = b; render(); announceFilters();
}

function pickMonth(m) { st.month = m; months(); calendar(); }

function pickDay(d) {
  const date = iso(d.y, st.month, d.d);
  st.date = st.date === date ? null : date;
  calendar();
  if (st.date) window.dispatchEvent(new CustomEvent("aqi:select", {detail: {fips: st.fips, year: d.y, date, aqi: d.r.aqi,
    param: d.r.p, source: "profile"}}));
}

function lastYearWithData() {
  for (let y = st.y1; y >= st.y0; y--) if (C && C.yr.has(y)) return y;
  return C ? C.last : st.y1;
}
const announceCounty = () => window.dispatchEvent(new CustomEvent("aqi:select", {detail: {fips: st.fips, year: lastYearWithData(), source: "profile"}}));
const announceFilters = () => window.dispatchEvent(new CustomEvent("aqi:filters", {detail: {year0: st.y0, year1: st.y1, pollutant: st.pol, source: "profile"}}));

// synchronize county and date selections received from comparison views
window.addEventListener("aqi:select", e => {
  const d = e.detail || {};

  if (d.source === "profile" || !d.fips || !counties.size) return;

  const previousYear0 = st.y0;
  const previousYear1 = st.y1;

  st.date = d.date || null;

  // open calendar on selected date and include its year
  if (d.date) {
    const y = +d.date.slice(0, 4);

    st.month = +d.date.slice(5, 7);

    if (y < st.y0) st.y0 = y;
    if (y > st.y1) st.y1 = y;
  }

  setCounty(d.fips);

  // Notify comparison views if the selected year range changes.
  if (st.y0 !== previousYear0 || st.y1 !== previousYear1) {
    announceFilters();
  }
});

/* ---------- render ---------- */
function msg(html) { $("pf-msg").innerHTML = html || ""; }

function header() {
  const c = counties.get(st.fips);
  $("profile-title").textContent = "County profile: " + place(st.fips);
  $("pf-since").textContent = c ? "Monitor data " + span(c.first, c.last) : "";
  if (document.activeElement !== $("pf-q")) $("pf-q").value = place(st.fips);
  $("pf-y0").value = st.y0; $("pf-y1").value = st.y1; $("pf-b0").value = st.b0; $("pf-b1").value = st.b1; $("pf-pol").value = st.pol;
  document.querySelectorAll(".pf-seg button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.unit === st.unit)));
}

function render() {
  header();
  if (!C) return;
  const cp = completeness(), chip = $("pf-complete");
  chip.textContent = "Data completeness: " + Math.round(100 * cp.pct) + "%";
  chip.classList.toggle("warn", cp.pct < FADE_BELOW);
  chip.title = int(cp.rep) + " of " + int(cp.days) + " days reported, " + span(st.y0, st.y1) + (cp.pct < FADE_BELOW ? ". Under 75%: read changes with care." : ".");
  if (!cp.rep) {
    msg(esc(place(st.fips)) + " has no monitor data in " + span(st.y0, st.y1) + "; it reported " + span(C.first, C.last) + ". <button type='button' id='pf-fit'>Show " + span(C.first, C.last) + "</button>");
    $("pf-fit").onclick = () => setRange(C.first, C.last);
  } else msg("");
  months(); trend(); calendar();
}

/* ---------- 3. monthly bars ---------- */
function monthData() {
  return d3.range(1, 13).map(m => {
    let n = 0, rep = 0; const raw = {ozone: 0, pm25: 0, other: 0};
    for (let y = st.y0; y <= st.y1; y++) {
      const g = C.ym.get(y * 100 + m); if (!g) continue;
      n++; rep += g.rep; const s = split(g); KEYS.forEach(k => { raw[k] += s[k]; });
    }
    const v = {};                                          // count: average per year with data; pct: share of reported days
    KEYS.forEach(k => { v[k] = !n ? 0 : st.unit === "count" ? raw[k] / n : 100 * raw[k] / rep; });
    return {m, n, rep, raw, v, total: d3.sum(KEYS, k => v[k])};
  });
}

function months() {
  const svg = d3.select("#pf-months"), W = 520, H = 250, mg = {t: 14, r: 6, b: 24, l: 34};
  svg.attr("viewBox", "0 0 " + W + " " + H).selectAll("*").remove();
  const md = monthData();
  $("pf-mnote").textContent = (st.unit === "count" ? "Average unhealthy days (AQI above 100) per year" : "Share of reported days with AQI above 100") +
    ", by month, " + span(st.y0, st.y1) + "." + polOnly();
  if (!md.some(d => d.n)) { svg.append("text").attr("class", "pf-empty").attr("x", W / 2).attr("y", H / 2).text("No monitor data in " + span(st.y0, st.y1)); return; }
  const x = d3.scaleBand(d3.range(1, 13), [mg.l, W - mg.r]).padding(0.24);
  const y = d3.scaleLinear([0, Math.max(d3.max(md, d => d.total), st.unit === "count" ? 1 : 0.5)], [H - mg.b, mg.t]).nice();
  svg.append("g").attr("class", "pf-axis").attr("transform", "translate(" + mg.l + ",0)")
    .call(d3.axisLeft(y).ticks(5).tickSize(-(W - mg.l - mg.r)).tickFormat(st.unit === "pct" ? d => d + "%" : d3.format("~g")))
    .call(g => g.select(".domain").remove());
  svg.append("line").attr("class", "pf-base").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", H - mg.b).attr("y2", H - mg.b);

  const g = svg.selectAll("g.pf-m").data(md).join("g").attr("class", d => "pf-m" + (d.m === st.month ? " on" : ""))
    .attr("transform", d => "translate(" + x(d.m) + ",0)").attr("tabindex", 0).attr("role", "button")
    .attr("aria-pressed", d => String(d.m === st.month))
    .attr("aria-label", d => monthName(d.m) + ": " + (d.n ? unitWord(d.total) + (st.unit === "count" ? " per year" : " of reported days") : "no data"))
    .on("click", (e, d) => { hideTip(); pickMonth(d.m); })
    .on("keydown", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickMonth(d.m); } })
    .on("mousemove", (e, d) => showTip(e, monthTip(d))).on("mouseleave", hideTip);
  const pad = (x.step() - x.bandwidth()) / 2;
  g.append("rect").attr("class", "pf-hit").attr("x", -pad).attr("width", x.step()).attr("y", mg.t).attr("height", H - mg.t);
  g.each(function (d) {
    let acc = 0;
    KEYS.forEach(k => {
      const v = d.v[k]; if (!(v > 0)) return;
      d3.select(this).append("rect").attr("x", 0).attr("width", x.bandwidth()).attr("y", y(acc + v)).attr("height", y(acc) - y(acc + v)).attr("fill", "var(--pf-" + k + ")");
      acc += v;
    });
  });
  g.filter(d => d.m === st.month).append("rect").attr("class", "pf-out").attr("x", -3).attr("width", x.bandwidth() + 6)
    .attr("y", d => Math.min(y(d.total), H - mg.b - 8) - 4).attr("height", d => H - mg.b - Math.min(y(d.total), H - mg.b - 8) + 4).attr("rx", 3);
  g.filter(d => !d.n).append("text").attr("class", "pf-nd").attr("x", x.bandwidth() / 2).attr("y", H - mg.b - 5).text("n/a");
  g.append("text").attr("class", "pf-ml").attr("x", x.bandwidth() / 2).attr("y", H - 7).text(d => monthShort(d.m));
}

function monthTip(d) {
  const head = "<b>" + monthName(d.m) + "</b>, " + span(st.y0, st.y1);
  if (!d.n) return head + "<br>No monitor data";
  const parts = KEYS.filter(k => !st.pol || d.raw[k] || d.v[k]).map(k => KEY_LABEL[k] + " " + unitWord(d.v[k]).replace(/ days?$/, ""));
  return head + "<br>" + (st.unit === "count" ? unitWord(d.total) + " above AQI 100 per year" : unitWord(d.total) + " of reported days above AQI 100") + esc(polWords()) +
    "<br>" + parts.join(" · ") + "<br>" + int(d3.sum(KEYS, k => d.raw[k])) + " unhealthy of " + int(d.rep) + " reported days, " + d.n + " year" + (d.n > 1 ? "s" : "") + " with data" +
    (d.m === st.month ? "" : "<br><i>Click to show in the calendar</i>");
}

/* ---------- 4. yearly trend ---------- */
function trend() {
  const svg = d3.select("#pf-trend"), W = 560, H = 250, mg = {t: 20, r: 12, b: 24, l: 36};
  svg.attr("viewBox", "0 0 " + W + " " + H).selectAll("*").remove();
  const lo = C.first, hi = C.last, yd = d3.range(lo, hi + 1).map(yearRow), base = baseline();
  $("pf-tnote").textContent = (st.unit === "count" ? "Unhealthy days per year" : "Share of reported days with AQI above 100, per year") +
    ", by pollutant, " + span(lo, hi) + " (all years with data). The highlighted band is the year range." + polOnly();
  const x = d3.scaleLinear([lo - 0.5, hi + 0.5], [mg.l, W - mg.r]), step = x(lo + 1) - x(lo);
  const y = d3.scaleLinear([0, Math.max(d3.max(yd, d => d.total) || 0, base ? base.v : 0) || 1], [H - mg.b, mg.t]).nice();
  svg.append("g").attr("class", "pf-axis").attr("transform", "translate(" + mg.l + ",0)")
    .call(d3.axisLeft(y).ticks(5).tickSize(-(W - mg.l - mg.r)).tickFormat(st.unit === "pct" ? d => d + "%" : d3.format("~g")))
    .call(g => g.select(".domain").remove());
  const ticks = x.ticks(Math.min(8, hi - lo + 1)).filter(Number.isInteger);
  svg.append("g").attr("class", "pf-axis pf-xaxis").attr("transform", "translate(0," + (H - mg.b) + ")")
    .call(d3.axisBottom(x).tickValues(ticks).tickFormat(d3.format("d")).tickSizeOuter(0));

  // selected year range, behind the areas
  const a = Math.max(st.y0, lo), b = Math.min(st.y1, hi);
  if (a <= b) svg.append("rect").attr("class", "pf-range").attr("x", x(a - 0.5)).attr("width", x(b + 0.5) - x(a - 0.5)).attr("y", mg.t).attr("height", H - mg.b - mg.t);

  const series = d3.stack().keys(KEYS).value((d, k) => d.v[k])(yd);
  const area = d3.area().defined(d => d.data.rep > 0).x(d => x(d.data.year)).y0(d => y(d[0])).y1(d => y(d[1]));
  const ga = svg.append("g");
  ga.selectAll("path").data(series).join("path").attr("fill", s => "var(--pf-" + s.key + ")").attr("d", area);
  // a year with no data on either side has no area to draw: show it as a thin bar
  const lone = new Set(yd.filter((d, i) => d.rep && !(yd[i - 1] && yd[i - 1].rep) && !(yd[i + 1] && yd[i + 1].rep)).map(d => d.year));
  series.forEach(s => s.filter(p => lone.has(p.data.year)).forEach(p => ga.append("rect").attr("x", x(p.data.year) - step * 0.2).attr("width", step * 0.4)
    .attr("y", y(p[1])).attr("height", y(p[0]) - y(p[1])).attr("fill", "var(--pf-" + s.key + ")")));
  // years with under 75% of days reported are faded
  svg.append("g").selectAll("rect").data(yd.filter(d => d.rep && d.comp < FADE_BELOW)).join("rect").attr("class", "pf-fade")
    .attr("x", d => x(d.year - 0.5)).attr("width", step).attr("y", mg.t).attr("height", H - mg.b - mg.t);
  // no data at all
  svg.append("g").selectAll("text").data(yd.filter(d => !d.rep)).join("text").attr("class", "pf-gap").attr("x", d => x(d.year)).attr("y", H - mg.b - 4).text("·");

  // baseline
  if (base) {
    const by = y(base.v);
    svg.append("line").attr("class", "pf-bl").attr("x1", mg.l).attr("x2", W - mg.r).attr("y1", by).attr("y2", by);
    svg.append("text").attr("class", "pf-bltext").attr("x", W - mg.r - 2).attr("y", by - 5).attr("text-anchor", "end")
      .text("Baseline (" + span(st.b0, st.b1) + " avg): " + (st.unit === "count" ? Math.round(base.v) : fmt1(base.v) + "%"));
  } else {
    svg.append("text").attr("class", "pf-bltext").attr("x", W - mg.r - 2).attr("y", mg.t - 6).attr("text-anchor", "end").text("No data in baseline period " + span(st.b0, st.b1));
  }

  // hover marker
  const hov = svg.append("g").attr("class", "pf-hov").style("display", "none");
  const hl = hov.append("line").attr("y1", mg.t).attr("y2", H - mg.b), hd = hov.append("circle").attr("r", 3.5);
  const live = svg.append("text").attr("class", "pf-live").attr("x", mg.l + 4).attr("y", mg.t - 6);

  // brush: drag across years to set the year range
  const toYears = s => {
    let a2 = Math.round(x.invert(s[0]) + 0.5), b2 = Math.round(x.invert(s[1]) - 0.5);
    a2 = Math.max(lo, Math.min(hi, a2)); b2 = Math.max(lo, Math.min(hi, b2));
    return b2 < a2 ? [a2, a2] : [a2, b2];
  };
  const brush = d3.brushX().extent([[mg.l, mg.t], [W - mg.r, H - mg.b]])
    .on("brush", e => { if (e.sourceEvent && e.selection) { const [p, q] = toYears(e.selection); live.text("Year range: " + span(p, q)); } })
    .on("end", e => {
      live.text("");
      if (!e.sourceEvent) return;
      if (!e.selection) { placeBrush(); return; }
      const [p, q] = toYears(e.selection); setRange(p, q);
    });
  const bg = svg.append("g").attr("class", "pf-brush").call(brush);
  const placeBrush = () => bg.call(brush.move, a <= b ? [x(a - 0.5), x(b + 0.5)] : null);
  placeBrush();
  bg.on("mousemove.tip", e => {
    if (e.buttons) { hideTip(); hov.style("display", "none"); return; }
    const yr = Math.max(lo, Math.min(hi, Math.round(x.invert(d3.pointer(e, svg.node())[0])))), d = yd[yr - lo];
    hov.style("display", null); hl.attr("x1", x(yr)).attr("x2", x(yr)); hd.attr("cx", x(yr)).attr("cy", y(d.total)).style("display", d.rep ? null : "none");
    showTip(e, yearTip(d, base));
  }).on("mouseleave.tip", () => { hideTip(); hov.style("display", "none"); });
}

function yearTip(d, base) {
  if (!d.rep) return "<b>" + d.year + "</b><br>No monitor data";
  const count = st.unit === "count";
  let t = "<b>" + d.year + " · " + (count ? int(d.raw.ozone + d.raw.pm25 + d.raw.other) + " unhealthy day" + ((d.raw.ozone + d.raw.pm25 + d.raw.other) === 1 ? "" : "s") : fmt1(d.total) + "% of reported days unhealthy") + "</b>" + esc(polWords()) +
    "<br>" + KEYS.filter(k => !st.pol || d.raw[k]).map(k => KEY_LABEL[k] + " " + (count ? d.raw[k] : fmt1(d.v[k]) + "%")).join(" · ");
  if (base) {
    const diff = d.total - base.v, same = count ? Math.round(Math.abs(diff)) === 0 : Math.abs(diff) < 0.05;
    t += "<br>" + (same ? "Same as" : count ? Math.round(Math.abs(diff)) + (diff < 0 ? " fewer" : " more") + " than" : fmt1(Math.abs(diff)) + " points " + (diff < 0 ? "below" : "above")) +
      " the baseline (" + span(st.b0, st.b1) + " avg " + (count ? Math.round(base.v) : fmt1(base.v) + "%") + ")";
  }
  t += "<br>" + Math.round(100 * d.comp) + "% of days reported" + (d.comp < FADE_BELOW ? " (faded: under 75%)" : "");
  return t;
}

/* ---------- 5. month calendar ---------- */
function calendar() {
  const svg = d3.select("#pf-cal"), m = st.month, ys = d3.range(st.y0, st.y1 + 1), f = st.pol;
  $("pf-caltitle").textContent = "5. Month calendar: " + monthName(m) + ", " + span(st.y0, st.y1);
  const W = 900, L = 44, R = 70, T = 22, cw = (W - L - R) / 31, rh = Math.max(11, Math.min(22, 520 / ys.length)), H = T + ys.length * rh + 2;
  svg.attr("viewBox", "0 0 " + W + " " + H).selectAll("*").remove();

  const cells = [], rows = [];
  ys.forEach((y, i) => {
    const arr = C.days.get(y * 100 + m) || [], row = {y, i, have: 0, above: 0, mod: 0, good: 0, worst: null};
    for (let d = 1; d <= daysInMonth(y, m); d++) {
      const r = arr[d - 1] || null;
      cells.push({y, d, i, r});
      if (r) {
        row.have++;
        if (r.aqi > 100) row.above++; else if (r.aqi > 50) row.mod++; else row.good++;
        if (!row.worst || r.aqi > row.worst.aqi) row.worst = {aqi: r.aqi, d};
      }
    }
    rows.push(row);
  });

  [1, 5, 10, 15, 20, 25, 31].forEach(d => svg.append("text").attr("class", "pf-cday").attr("x", L + (d - 0.5) * cw).attr("y", T - 8).text(d));
  svg.append("text").attr("class", "pf-cday").attr("x", W - R / 2).attr("y", T - 8).text("Days >100");
  const fs = Math.min(12, rh - 1);
  svg.append("g").selectAll("text").data(rows).join("text").attr("class", "pf-cyear").attr("x", L - 8).attr("y", r => T + (r.i + 0.5) * rh)
    .attr("dy", "0.35em").style("font-size", fs + "px").text(r => r.y);
  svg.append("g").selectAll("text").data(rows).join("text").attr("class", r => "pf-ccount" + (r.above ? " on" : "")).attr("x", W - R / 2).attr("y", r => T + (r.i + 0.5) * rh)
    .attr("dy", "0.35em").style("font-size", fs + "px").text(r => r.have ? r.above : "–");

  const sel = d => st.date === iso(d.y, m, d.d);
  svg.append("g").selectAll("rect").data(cells).join("rect")
    .attr("class", d => "pf-day" + (d.r ? "" : " nd") + (sel(d) ? " sel" : ""))
    .attr("x", d => L + (d.d - 1) * cw + 1.5).attr("y", d => T + d.i * rh + 1.5).attr("width", cw - 3).attr("height", rh - 3).attr("rx", Math.min(3, rh / 5))
    .attr("fill", d => d.r ? category(d.r.aqi).color : "none")
    .attr("opacity", d => d.r && f && d.r.p !== f ? 0.2 : null)
    .on("mousemove", (e, d) => showTip(e, dayTip(d))).on("mouseleave", hideTip)
    .on("click", (e, d) => { if (d.r) pickDay(d); });
  svg.selectAll(".pf-day.sel").raise();

  const seen = rows.filter(r => r.have), worst = d3.greatest(seen, r => r.worst.aqi);
  const avg = k => fmt1(d3.mean(seen, r => r[k]));
  $("pf-calnote").textContent = !seen.length ? "No monitor data for " + monthName(m) + " in " + span(st.y0, st.y1) + "." :
    "In a typical " + monthName(m) + " (" + span(st.y0, st.y1) + ", " + seen.length + " year" + (seen.length > 1 ? "s" : "") + " with data): " +
    avg("above") + " days above AQI 100, " + avg("mod") + " Moderate, " + avg("good") + " Good. Worst day: AQI " + worst.worst.aqi + " on " +
    longDate(iso(worst.y, m, worst.worst.d)) + "." + (f ? " Days set by other pollutants are dimmed." : "") + " One row per year; click a day to select it.";
}

function dayTip(d) {
  const date = iso(d.y, st.month, d.d);
  if (!d.r) return "<b>" + longDate(date) + "</b><br>No data";
  const c = category(d.r.aqi);
  return "<b>" + longDate(date) + "</b><br><i class='sw' style='background:" + c.color + "'></i>AQI " + d.r.aqi + " · " + c.name +
    "<br>" + c.health + "<br>Pollutant: " + d.r.p;
}

/* ---------- startup ---------- */
function whenMapReady(fn) {                                // the comparison map loads on its own; sync the first county once it is drawn
  const m = $("map");
  if (!m) return;
  if (m.querySelector("path.county")) { fn(); return; }
  const ob = new MutationObserver(() => { if (m.querySelector("path.county")) { ob.disconnect(); fn(); } });
  ob.observe(m, {childList: true});
}

async function init() {
  if (!$("profile")) return;
  if (location.protocol === "file:") { $("profile").textContent = "Open this page through a web server to see the county profile."; return; }
  try {
    const cs = await d3.csv(DATA + "counties.csv");
    cs.forEach(c => counties.set(c.fips, {fips: c.fips, county: /^(80|CC)/.test(c.fips) ? c.county.trim().toLowerCase().replace(/\b\w/g, s => s.toUpperCase()) : c.county.trim().replace(/\s*\(City\)$/, " City"), first: +c.first_year, last: +c.last_year}));
  } catch (err) { $("profile").textContent = "Could not load counties.csv (" + err.message + ")."; return; }
  byPlace = new Map(Array.from(counties.keys()).map(f => [place(f), f]).sort((a, b) => a[0].localeCompare(b[0])));
  YEARS = d3.range(d3.min(counties.values(), c => c.first), d3.max(counties.values(), c => c.last) + 1);
  st.y1 = Math.min(st.y1, YEARS[YEARS.length - 1]);
  mount();
  await setCounty(st.fips);
  whenMapReady(announceCounty);
}
init();
})();
