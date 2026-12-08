# app/

Dashboard code: views 1 and 2 (comparison views) and views 3–5 (county profile: monthly bars, yearly trend, month calendar).

## Run

From the **repo root** (not from `app/`):

```bash
python3 -m http.server 8000
# open http://localhost:8000/app/
```

The page reads `../data/processed/*.csv` (committed) and `../data/processed/calendar/*.csv` (not committed: 1,542 files, one per county). Build the calendar files once before running the county profile:

```bash
python3 prep/build_data.py --calendar-only
```

It downloads the EPA zips into `data/raw/` the first time (about 60 MB) and only writes `calendar/`, so the committed CSVs stay as they are. D3 and topojson load from cdnjs, so you need an internet connection.

## Files

| File | What it is |
|---|---|
| `index.html` | page structure |
| `styles.css` | layout and light/dark theme tokens |
| `app.js` | views 1 and 2, all D3/SVG |
| `profile.js` | views 3–5 (county profile) and their controls, all D3/SVG |
| `profile.css` | county profile styles (uses the theme tokens in `styles.css`) |
| `counties-10m.json` | county polygons (us-atlas, from Census boundaries), keyed by 5-digit FIPS |

## Views in this folder

| View | Reads |
|---|---|
| 1. County map + comparison bar (T2) | `county_year.csv`, `state_year.csv`, `counties.csv`, `counties-10m.json` |
| 2. Worst-days list (T7) | `worst_days.csv` |
| 3–5. County profile (T1, T3–T6) | `counties.csv`, `calendar/{fips}.csv` |

- **Map:** counties shaded by `pct_unhealthy` for the chosen year. Counties with no monitor are hatched. Counties with `completeness` under 0.75 are faded (the D1 completeness caveat). Neighbors come from `topojson.neighbors` and are same-state only. The color scale fits the state and year by default; the checkbox fixes it at 0–30% so years can be compared.
- **Bars:** selected county vs. the mean of its neighbors with data vs. the state average (`state_avg_pct_unhealthy`). Bars start at 0.
- **Worst days:** filter by pollutant, smoke-likely and year range, then rank. Shows the uncapped AQI (`aqi_raw`), because capped values tie at 500.

## Connecting the other views

Selecting a county or a worst-days row fires a window event, and this file listens for the same event from other views:

```js
// another view announces a selection
window.dispatchEvent(new CustomEvent("aqi:select", {
  detail: {fips: "13121", year: 2020, date: "2020-09-12", source: "calendar"}
}));

// another view listens
window.addEventListener("aqi:select", e => {
  const {fips, year, date, source} = e.detail;   // source === "comparison" for events from this file
});
```
Use a `source` other than `"comparison"` in your own events. `profile.css` hides the old selection strip, since the county profile now sits below the comparison views.

## County profile (views 3–5)

`profile.js` fills `<section id="profile">`. All three views show the selected county; they compute everything from that county's calendar file (`calendar/{fips}.csv`, one row per day: `date,aqi,pollutant`), loaded when the county is picked. Its yearly totals match `county_year.csv` exactly.

- **Controls:** county search, year range, pollutant, baseline period, count / % of reported days, and data completeness (days reported ÷ days in the year range; amber under 75%). Defaults follow the Deliverable 2 mockup: Fulton County, GA, 2005–2025, baseline 2005–2009, August.
- **3. Monthly bars (T1, T5):** one bar per month. Count: average unhealthy days (AQI > 100) per year, over the years with data in that month. %: unhealthy ÷ reported days. Stacked by defining pollutant: blue ozone, dark gray PM2.5, light gray other (PM10, NO2, CO). Click a month (or use ‹ › on the calendar) to show it in the calendar.
- **4. Yearly trend (T3, T6):** stacked area, one point per year, over every year the county has data; the highlighted band is the year range. Dashed line: mean yearly value over the baseline period. Years with under 75% of days reported are faded; years with no data are gaps. Drag across years to set the year range. The tooltip gives each year's pollutant split and change from the baseline.
- **5. Month calendar (T4):** one row per year in the range, one square per day of the selected month, in EPA AQI category colors; blank dashed squares have no data. The right column counts days above AQI 100. The note gives a typical month (average days above 100, Moderate, Good) and the worst day. With a pollutant chosen, days set by other pollutants are dimmed. Click a day to select (outline) it.

**Links to the comparison views:**

| Action | Effect |
|---|---|
| Click a county on the map, change the state, or click a worst-days row | profile shows that county (`aqi:select` from `app.js`); a row's date opens the calendar on that month with the day outlined, widening the year range if needed |
| Search a county in the profile | sends `aqi:select {fips, year, source: "profile"}`, so the map selects it (year = latest year in range with data) |
| Click a calendar day | sends `aqi:select {fips, year, date, aqi, param, source: "profile"}` |
| Change the profile's year range or pollutant | sends `aqi:filters {year0, year1, pollutant, source: "profile"}` (nothing listens yet; the comparison views could use it to share the year range) |

On load, the profile waits for the map to draw, then sends its county so both halves start on Fulton County.
