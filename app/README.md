# app/

Dashboard code. Views 1 and 2 (comparison views) are here; the other views (monthly bars, yearly trend, calendar) plug in alongside them.

## Run

From the **repo root** (not from `app/`):

```bash
python3 -m http.server 8000
# open http://localhost:8000/app/
```

The page reads `../data/processed/*.csv`, so the processed files must exist (`python3 prep/build_data.py --skip-download`, or use the committed ones). D3 and topojson load from cdnjs, so you need an internet connection.

## Files

| File | What it is |
|---|---|
| `index.html` | page structure |
| `styles.css` | layout and light/dark theme tokens |
| `app.js` | views 1 and 2, all D3/SVG |
| `counties-10m.json` | county polygons (us-atlas, from Census boundaries), keyed by 5-digit FIPS |

## Views in this folder

| View | Reads |
|---|---|
| 1. County map + comparison bar (T2) | `county_year.csv`, `state_year.csv`, `counties.csv`, `counties-10m.json` |
| 2. Worst-days list (T7) | `worst_days.csv` |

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
Use a `source` other than `"comparison"` in your own events. The selection strip at the bottom of the page is a placeholder for the real county profile.
